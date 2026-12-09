const admin = require("firebase-admin");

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

  if (filter.audience === "specific" && filter.targetUserId) {
    const doc = await usersRef.doc(filter.targetUserId).get();
    if (doc.exists) {
      return [{ uid: doc.id, ...doc.data() }];
    }
    // Try finding by email
    const byEmail = await usersRef.where("email", "==", filter.targetUserId).limit(1).get();
    if (!byEmail.empty) {
      return [{ uid: byEmail.docs[0].id, ...byEmail.docs[0].data() }];
    }
    return [];
  }

  let query = usersRef;
  if (filter.audience === "premium") {
    query = query.where("isPremium", "==", true);
  } else if (filter.audience === "free") {
    query = query.where("isPremium", "==", false);
  }

  const snapshot = await query.get();
  let users = snapshot.docs.map(d => ({ uid: d.id, ...d.data() }));

  if (filter.audience === "version" && filter.versionFilter) {
    users = users.filter(u => u.appVersion === filter.versionFilter);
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
 * Sends notifications via FCM multicast and appends to in-app systemAlertLogs.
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

  // Basic rate limiting: ensure at least 30 seconds since last notification broadcast
  const lastHistorySnap = await db.collection("notifications_history")
    .orderBy("sentAt", "desc")
    .limit(1)
    .get();

  if (!lastHistorySnap.empty) {
    const lastSentAt = new Date(lastHistorySnap.docs[0].data().sentAt).getTime();
    const diffSeconds = (Date.now() - lastSentAt) / 1000;
    if (diffSeconds < 30) {
      const waitTime = Math.ceil(30 - diffSeconds);
      const rateError = new Error(`Rate limit: Please wait ${waitTime} seconds before sending another notification.`);
      rateError.statusCode = 429;
      throw rateError;
    }
  }

  const users = await getMatchingUsers({ audience, targetUserId, versionFilter });
  const fcmTokens = users.map(u => u.fcmToken).filter(Boolean);

  let deliveredPushCount = 0;
  let pushErrors = [];

  // 1. Send native push notification via Firebase Cloud Messaging if any tokens exist
  if (fcmTokens.length > 0) {
    const messaging = admin.messaging();
    // Multicast sends up to 500 tokens per batch
    const BATCH_SIZE = 500;
    for (let i = 0; i < fcmTokens.length; i += BATCH_SIZE) {
      const tokenBatch = fcmTokens.slice(i, i + BATCH_SIZE);
      const message = {
        tokens: tokenBatch,
        notification: {
          title: title,
          body: body,
          ...(imageUrl ? { imageUrl } : {})
        },
        data: {
          screen: deepLink || "",
          click_action: "FLUTTER_NOTIFICATION_CLICK"
        },
        android: {
          priority: "high",
          notification: {
            channelId: "planner_announcements",
            sound: "default",
            clickAction: deepLink || "OPEN_APP"
          }
        }
      };

      try {
        const response = await messaging.sendEachForMulticast(message);
        deliveredPushCount += response.successCount;
        if (response.failureCount > 0) {
          response.responses.forEach((resp, idx) => {
            if (!resp.success) {
              pushErrors.push(resp.error?.message || "Unknown FCM error");
            }
          });
        }
      } catch (fcmErr) {
        console.error("FCM batch send error:", fcmErr);
        pushErrors.push(fcmErr.message);
      }
    }
  }

  // 2. Also append in-app systemAlertLogs to each recipient's user document
  const inAppAlert = {
    id: "admin-alert-" + Date.now(),
    text: `📢 ${title}: ${body}`,
    timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    deepLink: deepLink || "",
    sentAt: new Date().toISOString()
  };

  try {
    const batchSize = 400;
    for (let i = 0; i < users.length; i += batchSize) {
      const slice = users.slice(i, i + batchSize);
      const batch = db.batch();
      slice.forEach(u => {
        const ref = db.collection("users").doc(u.uid);
        batch.update(ref, {
          systemAlertLogs: admin.firestore.FieldValue.arrayUnion(inAppAlert)
        });
      });
      await batch.commit();
    }
  } catch (alertErr) {
    console.warn("Could not write inAppAlert to user documents:", alertErr.message);
  }

  // 3. Record history in `notifications_history` collection
  const historyRef = db.collection("notifications_history").doc();
  const historyRecord = {
    id: historyRef.id,
    title,
    body,
    imageUrl: imageUrl || null,
    deepLink: deepLink || null,
    audience,
    targetUserId: targetUserId || null,
    versionFilter: versionFilter || null,
    scheduledFor: scheduledFor || null,
    sentAt: new Date().toISOString(),
    sentBy: adminUserEmail || "Admin",
    totalTargeted: users.length,
    fcmTokensCount: fcmTokens.length,
    deliveredCount: deliveredPushCount,
    openedCount: 0,
    status: scheduledFor ? "scheduled" : "delivered",
    errorSummary: pushErrors.length > 0 ? pushErrors.slice(0, 3).join("; ") : null
  };

  await historyRef.set(historyRecord);

  return historyRecord;
}

module.exports = {
  getMatchingUsers,
  estimateNotificationRecipients,
  sendAdminNotification
};
