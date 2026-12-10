const admin = require("firebase-admin");

// FCM error codes that mean the token will never work again (app uninstalled, token rotated).
const DEAD_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token"
]);

// "1.0.9" vs "1.0.12" → -1 (numeric, part by part)
function compareVersions(a, b) {
  const pa = String(a).split(".").map(n => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * Calculates matching recipients for a given audience filter.
 *
 * @param {{
 *   audience: 'all' | 'premium' | 'free' | 'specific' | 'version',
 *   targetUserId?: string,
 *   versionFilter?: string
 * }} filter
 * @returns {Promise<Array<{ uid: string, fcmToken?: string, email?: string, isPremium?: boolean }>>}
 */
async function getMatchingUsers(filter) {
  const db = admin.firestore();
  const usersRef = db.collection("users");

  if (filter.audience === "specific") {
    const target = (filter.targetUserId || "").trim();
    if (!target) return [];
    const doc = await usersRef.doc(target).get();
    if (doc.exists) {
      return [{ uid: doc.id, ...doc.data() }];
    }
    const byEmail = await usersRef.where("email", "==", target.toLowerCase()).limit(1).get();
    if (!byEmail.empty) {
      return [{ uid: byEmail.docs[0].id, ...byEmail.docs[0].data() }];
    }
    return [];
  }

  if (filter.audience === "premium") {
    const snap = await usersRef.where("isPremium", "==", true).get();
    return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
  }

  // "free" must include accounts that never had an isPremium field (all new sign-ups),
  // so filter in code instead of querying isPremium == false.
  const snapshot = await usersRef.get();
  let users = snapshot.docs.map(d => ({ uid: d.id, ...d.data() }));

  if (filter.audience === "free") {
    users = users.filter(u => u.isPremium !== true);
  } else if (filter.audience === "version" && filter.versionFilter) {
    users = users.filter(u => u.appVersion === filter.versionFilter);
  } else if (filter.audience === "outdated" && filter.versionFilter) {
    // App users (Android/iOS) whose installed version is older than the given latest version
    users = users.filter(u => u.platform && u.platform !== "web" && u.appVersion && compareVersions(u.appVersion, filter.versionFilter) < 0);
  }

  return users;
}

/**
 * Estimates recipient counts for confirmation modal ("Send to N users?")
 */
async function estimateNotificationRecipients(filter) {
  const users = await getMatchingUsers(filter);
  const withFcm = users.filter(u => !!u.fcmToken).length;
  return {
    totalRecipients: users.length,
    nativePushRecipients: withFcm,
    inAppRecipients: users.length
  };
}

/**
 * Delivers one notification now: FCM push + in-app alert, and removes dead push tokens.
 * Returns delivery figures to store on the history record.
 */
async function deliverNotification({ title, body, imageUrl, deepLink, audience, targetUserId, versionFilter }) {
  const db = admin.firestore();
  const users = await getMatchingUsers({ audience, targetUserId, versionFilter });
  const recipients = users.filter(u => !!u.fcmToken);

  let deliveredPushCount = 0;
  const pushErrors = [];
  const deadTokenUids = [];

  if (recipients.length > 0) {
    const messaging = admin.messaging();
    const BATCH_SIZE = 500;
    for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
      const batchUsers = recipients.slice(i, i + BATCH_SIZE);
      const message = {
        tokens: batchUsers.map(u => u.fcmToken),
        notification: {
          title,
          body,
          ...(imageUrl ? { imageUrl } : {})
        },
        data: {
          screen: deepLink || ""
        },
        android: {
          priority: "high",
          notification: {
            channelId: "planner_announcements",
            sound: "default"
          }
        }
      };

      try {
        const response = await messaging.sendEachForMulticast(message);
        deliveredPushCount += response.successCount;
        response.responses.forEach((resp, idx) => {
          if (resp.success) return;
          const code = resp.error?.code || "";
          if (DEAD_TOKEN_CODES.has(code)) {
            deadTokenUids.push(batchUsers[idx].uid);
          } else {
            pushErrors.push(resp.error?.message || "Unknown FCM error");
          }
        });
      } catch (fcmErr) {
        console.error("FCM batch send error:", fcmErr);
        pushErrors.push(fcmErr.message);
      }
    }
  }

  // Remove tokens that can never receive pushes again so future sends stay clean.
  if (deadTokenUids.length > 0) {
    try {
      for (let i = 0; i < deadTokenUids.length; i += 400) {
        const batch = db.batch();
        deadTokenUids.slice(i, i + 400).forEach(uid => {
          batch.update(db.collection("users").doc(uid), {
            fcmToken: admin.firestore.FieldValue.delete(),
            fcmTokenInvalidatedAt: new Date().toISOString()
          });
        });
        await batch.commit();
      }
    } catch (cleanupErr) {
      console.warn("Could not clean up dead FCM tokens:", cleanupErr.message);
    }
  }

  // In-app alert for every recipient (also covers users without push).
  const inAppAlert = {
    id: "admin-alert-" + Date.now(),
    text: `📢 ${title}: ${body}`,
    // Short display time kept for app versions that show this field as-is (<= 1.0.8);
    // newer versions format sentAt in the device time zone instead.
    timestamp: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }),
    deepLink: deepLink || "",
    sentAt: new Date().toISOString()
  };

  let inAppDelivered = 0;
  try {
    for (let i = 0; i < users.length; i += 400) {
      const slice = users.slice(i, i + 400);
      const batch = db.batch();
      slice.forEach(u => {
        batch.update(db.collection("users").doc(u.uid), {
          systemAlertLogs: admin.firestore.FieldValue.arrayUnion(inAppAlert)
        });
      });
      await batch.commit();
      inAppDelivered += slice.length;
    }
  } catch (alertErr) {
    console.warn("Could not write inAppAlert to user documents:", alertErr.message);
    pushErrors.push("In-app alert write failed: " + alertErr.message);
  }

  return {
    totalTargeted: users.length,
    fcmTokensCount: recipients.length,
    deliveredCount: deliveredPushCount,
    inAppDelivered,
    deadTokensRemoved: deadTokenUids.length,
    errorSummary: pushErrors.length > 0 ? [...new Set(pushErrors)].slice(0, 3).join("; ") : null
  };
}

/**
 * Sends a notification now, or stores it to be sent later when scheduledFor is in the future.
 */
async function sendAdminNotification({
  title,
  body,
  imageUrl,
  deepLink,
  audience,
  targetUserId,
  versionFilter,
  scheduledFor,
  adminUserEmail
}) {
  const db = admin.firestore();

  // Basic rate limiting: at least 30 seconds between notifications
  const lastHistorySnap = await db.collection("notifications_history")
    .orderBy("createdAt", "desc")
    .limit(1)
    .get();

  if (!lastHistorySnap.empty) {
    const lastCreatedAt = new Date(lastHistorySnap.docs[0].data().createdAt).getTime();
    const diffSeconds = (Date.now() - lastCreatedAt) / 1000;
    if (diffSeconds < 30) {
      const waitTime = Math.ceil(30 - diffSeconds);
      const rateError = new Error(`Rate limit: Please wait ${waitTime} seconds before sending another notification.`);
      rateError.statusCode = 429;
      throw rateError;
    }
  }

  let scheduledDate = null;
  if (scheduledFor) {
    scheduledDate = new Date(scheduledFor);
    if (isNaN(scheduledDate.getTime())) {
      const err = new Error("Invalid scheduled time.");
      err.statusCode = 400;
      throw err;
    }
  }
  const isFuture = scheduledDate && scheduledDate.getTime() > Date.now() + 60 * 1000;

  const nowIso = new Date().toISOString();
  const historyRef = db.collection("notifications_history").doc();
  const baseRecord = {
    id: historyRef.id,
    title,
    body,
    imageUrl: imageUrl || null,
    deepLink: deepLink || null,
    audience,
    targetUserId: targetUserId || null,
    versionFilter: versionFilter || null,
    scheduledFor: isFuture ? scheduledDate.toISOString() : null,
    createdAt: nowIso,
    sentBy: adminUserEmail || "Admin",
    openedCount: 0
  };

  if (isFuture) {
    const record = { ...baseRecord, status: "scheduled", sentAt: null };
    await historyRef.set(record);
    return record;
  }

  const delivery = await deliverNotification(baseRecord);
  const record = { ...baseRecord, ...delivery, status: "delivered", sentAt: new Date().toISOString() };
  await historyRef.set(record);
  return record;
}

/**
 * Sends scheduled notifications whose time has come. Called by a scheduled Cloud Function.
 * Each record is claimed in a transaction first, so overlapping runs never send twice.
 */
async function processScheduledNotifications() {
  const db = admin.firestore();
  const snap = await db.collection("notifications_history").where("status", "==", "scheduled").get();
  const now = Date.now();
  let sent = 0;

  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    if (!data.scheduledFor || new Date(data.scheduledFor).getTime() > now) continue;

    const claimed = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(docSnap.ref);
      if (!fresh.exists || fresh.data().status !== "scheduled") return false;
      tx.update(docSnap.ref, { status: "sending", sendingStartedAt: new Date().toISOString() });
      return true;
    });
    if (!claimed) continue;

    try {
      const delivery = await deliverNotification(data);
      await docSnap.ref.update({ ...delivery, status: "delivered", sentAt: new Date().toISOString() });
      sent++;
    } catch (err) {
      console.error(`Scheduled notification ${docSnap.id} failed:`, err);
      await docSnap.ref.update({ status: "failed", errorSummary: err.message });
    }
  }
  return { sent };
}

module.exports = {
  getMatchingUsers,
  estimateNotificationRecipients,
  sendAdminNotification,
  processScheduledNotifications
};
