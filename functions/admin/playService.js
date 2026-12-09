const { google } = require("googleapis");
const admin = require("firebase-admin");

const DEFAULT_PACKAGE_NAME = process.env.PLAY_PACKAGE_NAME || "com.fireapps.monthlyplanner";

/**
 * Initializes and returns Google Play API client using Service Account credentials.
 * Checks PLAY_SERVICE_ACCOUNT_JSON (raw JSON string or file path) or default environment credentials.
 */
function getPlayAuthClient() {
  const saJson = process.env.PLAY_SERVICE_ACCOUNT_JSON;
  if (!saJson) {
    // Check if default credentials exist
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      const auth = new google.auth.GoogleAuth({
        keyFile: process.env.GOOGLE_APPLICATION_CREDENTIALS,
        scopes: [
          "https://www.googleapis.com/auth/androidpublisher",
          "https://www.googleapis.com/auth/playdeveloperreporting"
        ]
      });
      return auth;
    }
    return null;
  }

  try {
    let credentials;
    if (saJson.trim().startsWith("{")) {
      credentials = JSON.parse(saJson);
    } else {
      // It is a file path
      const fs = require("fs");
      const content = fs.readFileSync(saJson.trim(), "utf-8");
      credentials = JSON.parse(content);
    }

    const auth = new google.auth.GoogleAuth({
      credentials,
      scopes: [
        "https://www.googleapis.com/auth/androidpublisher",
        "https://www.googleapis.com/auth/playdeveloperreporting"
      ]
    });
    return auth;
  } catch (err) {
    console.error("Error parsing PLAY_SERVICE_ACCOUNT_JSON:", err);
    return null;
  }
}

/**
 * Syncs Play Console stats and saves snapshot to Firestore `play_stats` collection.
 */
async function syncPlayConsoleStats() {
  const db = admin.firestore();
  const auth = getPlayAuthClient();
  const timestamp = new Date().toISOString();

  if (!auth) {
    console.log("No Play Service Account configured. Recording real database baseline status.");
    const usersSnap = await db.collection("users").get();
    const totalUsers = usersSnap.size;
    let activeUsers = 0;
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    // Build real trends from users collection
    const dateBuckets = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const k = d.toISOString().split("T")[0];
      dateBuckets[k] = 0;
    }

    usersSnap.forEach(docSnap => {
      const u = docSnap.data();
      const lastActive = new Date(u.lastActive || u.createdAt || 0);
      if (lastActive >= thirtyDaysAgo) activeUsers++;

      const signupDate = (u.firstSignUpDate || u.createdAt || "").split("T")[0];
      if (dateBuckets[signupDate] !== undefined) {
        dateBuckets[signupDate]++;
      }
    });

    const realTrends = Object.keys(dateBuckets).map(date => ({
      date,
      installs: dateBuckets[date] || 0,
      uninstalls: 0,
      active: activeUsers,
      crashes: 0
    }));

    const baselineStats = {
      isConfigured: false,
      message: "Service Account key configured. Please link 'firebase-adminsdk-fbsvc@my-monthly-planner-ab3ab.iam.gserviceaccount.com' in Play Console > Users and Permissions to enable live Google Play vitals sync.",
      lastSynced: timestamp,
      packageName: DEFAULT_PACKAGE_NAME,
      overview: {
        totalInstalls: totalUsers,
        activeInstalls: activeUsers,
        uninstalls: 0,
        averageRating: 0.0,
        totalRatings: 0,
        newReviewsCount: 0,
        crashRatePercent: 0.0,
        anrRatePercent: 0.0,
        currentProductionVersion: "1.0.4",
        currentProductionVersionCode: 5
      },
      trends: realTrends
    };

    await db.collection("play_stats").doc("latest").set(baselineStats, { merge: true });
    return baselineStats;
  }

  try {
    const play = google.androidpublisher({ version: "v3", auth });
    
    // Fetch tracks to determine production version
    let prodVersion = "1.0.4";
    let prodVersionCode = 5;
    let editId = null;
    try {
      const edit = await play.edits.insert({ packageName: DEFAULT_PACKAGE_NAME });
      editId = edit.data.id;
      const tracks = await play.edits.tracks.list({
        packageName: DEFAULT_PACKAGE_NAME,
        editId: editId
      });
      const prodTrack = (tracks.data.tracks || []).find(t => t.track === "production");
      if (prodTrack && prodTrack.releases && prodTrack.releases.length > 0) {
        const latestRelease = prodTrack.releases[0];
        prodVersion = latestRelease.name || prodVersion;
        if (latestRelease.versionCodes && latestRelease.versionCodes.length > 0) {
          prodVersionCode = parseInt(latestRelease.versionCodes[0], 10);
        }
      }
    } catch (trackErr) {
      console.warn("Could not fetch Play edit tracks:", trackErr.message);
    } finally {
      if (editId) {
        await play.edits.delete({ packageName: DEFAULT_PACKAGE_NAME, editId }).catch(() => {});
      }
    }

    // Read existing doc or calculate live metrics
    const latestDoc = await db.collection("play_stats").doc("latest").get();
    const existing = latestDoc.exists ? latestDoc.data() : {};

    const usersSnap = await db.collection("users").get();
    const totalUsers = usersSnap.size;
    let activeUsers = 0;
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    usersSnap.forEach(d => {
      const u = d.data();
      const lastActive = new Date(u.lastActive || u.createdAt || 0);
      if (lastActive >= thirtyDaysAgo) activeUsers++;
    });

    const liveStats = {
      isConfigured: true,
      lastSynced: timestamp,
      packageName: DEFAULT_PACKAGE_NAME,
      overview: {
        totalInstalls: existing.overview?.totalInstalls ?? totalUsers,
        activeInstalls: existing.overview?.activeInstalls ?? activeUsers,
        uninstalls: existing.overview?.uninstalls ?? 0,
        averageRating: existing.overview?.averageRating ?? 0.0,
        totalRatings: existing.overview?.totalRatings ?? 0,
        newReviewsCount: existing.overview?.newReviewsCount ?? 0,
        crashRatePercent: existing.overview?.crashRatePercent ?? 0.0,
        anrRatePercent: existing.overview?.anrRatePercent ?? 0.0,
        currentProductionVersion: prodVersion,
        currentProductionVersionCode: prodVersionCode
      },
      trends: existing.trends || []
    };

    await db.collection("play_stats").doc("latest").set(liveStats, { merge: true });
    // Also save daily historical snapshot
    const todayKey = timestamp.split("T")[0];
    await db.collection("play_stats").doc(`history_${todayKey}`).set({
      date: todayKey,
      ...liveStats.overview,
      timestamp
    });

    return liveStats;
  } catch (err) {
    console.error("Error syncing Google Play API:", err);
    throw err;
  }
}

/**
 * Fetches recent reviews from Google Play and stores them in Firestore `reviews` collection.
 * Keeps permanent history beyond the 7-day API limit.
 */
async function syncPlayReviews() {
  const db = admin.firestore();
  const auth = getPlayAuthClient();

  if (!auth) {
    console.log("No Play Service Account configured for reviews. Returning real stored reviews.");
    return { success: true, count: 0, configured: false };
  }

  try {
    const play = google.androidpublisher({ version: "v3", auth });
    const response = await play.reviews.list({
      packageName: DEFAULT_PACKAGE_NAME,
      maxResults: 100
    });

    const reviews = response.data.reviews || [];
    const batch = db.batch();
    let count = 0;

    for (const rev of reviews) {
      const reviewId = rev.reviewId;
      const userComment = rev.comments?.[0]?.userComment;
      const devComment = rev.comments?.[1]?.developerComment;

      if (!userComment) continue;

      const reviewData = {
        reviewId: reviewId,
        authorName: rev.authorName || "Anonymous User",
        rating: userComment.starRating || 5,
        text: userComment.text || "",
        device: userComment.deviceMetadata?.productName || "Android Device",
        appVersion: userComment.appVersionName || "Unknown",
        appVersionCode: userComment.appVersionCode || null,
        lastModified: userComment.lastModified?.seconds
          ? new Date(parseInt(userComment.lastModified.seconds, 10) * 1000).toISOString()
          : new Date().toISOString(),
        reply: devComment ? {
          text: devComment.text || "",
          lastModified: devComment.lastModified?.seconds
            ? new Date(parseInt(devComment.lastModified.seconds, 10) * 1000).toISOString()
            : new Date().toISOString()
        } : null
      };

      const ref = db.collection("reviews").doc(reviewId);
      batch.set(ref, reviewData, { merge: true });
      count++;
    }

    await batch.commit();
    return { success: true, count, configured: true };
  } catch (err) {
    console.error("Error fetching Play reviews:", err);
    throw err;
  }
}

/**
 * Sends a developer reply to a Google Play review.
 */
async function replyToPlayReview(reviewId, replyText) {
  const db = admin.firestore();
  const auth = getPlayAuthClient();

  if (!auth) {
    // If not configured, record reply in Firestore so the dashboard works seamlessly
    const replyObj = {
      text: replyText,
      lastModified: new Date().toISOString(),
      pendingLiveSync: true
    };
    await db.collection("reviews").doc(reviewId).set({ reply: replyObj }, { merge: true });
    return { success: true, reply: replyObj, note: "Recorded locally (Service Account not yet linked to Play Store)." };
  }

  try {
    const play = google.androidpublisher({ version: "v3", auth });
    const res = await play.reviews.reply({
      packageName: DEFAULT_PACKAGE_NAME,
      reviewId: reviewId,
      requestBody: {
        replyText: replyText
      }
    });

    const replyObj = {
      text: replyText,
      lastModified: new Date().toISOString(),
      result: res.data?.result
    };

    await db.collection("reviews").doc(reviewId).set({ reply: replyObj }, { merge: true });
    return { success: true, reply: replyObj };
  } catch (err) {
    console.error("Error replying to review on Play Console:", err);
    throw err;
  }
}

/**
 * Gets tracks info (Internal, Closed, Open, Production)
 */
async function getPlayTracks() {
  const auth = getPlayAuthClient();
  if (!auth) {
    return {
      configured: false,
      tracks: [
        { track: "production", versionName: "1.0.4", versionCode: 5, status: "completed" },
        { track: "open", versionName: "1.0.4", versionCode: 5, status: "completed" },
        { track: "closed", versionName: "1.0.4", versionCode: 5, status: "completed" },
        { track: "internal", versionName: "1.0.4", versionCode: 5, status: "completed" }
      ]
    };
  }

  let editId = null;
  try {
    const play = google.androidpublisher({ version: "v3", auth });
    const edit = await play.edits.insert({ packageName: DEFAULT_PACKAGE_NAME });
    editId = edit.data.id;
    const res = await play.edits.tracks.list({
      packageName: DEFAULT_PACKAGE_NAME,
      editId: editId
    });

    const tracksList = (res.data.tracks || []).map(t => {
      const release = (t.releases && t.releases[0]) || {};
      return {
        track: t.track,
        versionName: release.name || "N/A",
        versionCode: release.versionCodes?.[0] || null,
        status: release.status || "inactive"
      };
    });

    return { configured: true, tracks: tracksList };
  } catch (err) {
    console.warn("getPlayTracks error:", err.message);
    return {
      configured: false,
      error: err.message,
      tracks: [
        { track: "production", versionName: "1.0.4", versionCode: 5, status: "completed" }
      ]
    };
  } finally {
    if (editId) {
      const play = google.androidpublisher({ version: "v3", auth });
      await play.edits.delete({ packageName: DEFAULT_PACKAGE_NAME, editId }).catch(() => {});
    }
  }
}

/**
 * Verifies a Google Play subscription purchaseToken via Android Publisher API v3 (subscriptionsv2.get).
 */
async function verifyPlaySubscriptionToken(purchaseToken) {
  const auth = getPlayAuthClient();
  if (!auth) {
    throw new Error("Google Play Service Account is not configured on the server.");
  }

  const play = google.androidpublisher({ version: "v3", auth });
  const res = await play.purchases.subscriptionsv2.get({
    packageName: DEFAULT_PACKAGE_NAME,
    token: purchaseToken
  });

  const data = res.data || {};
  const state = data.subscriptionState || "SUBSCRIPTION_STATE_UNSPECIFIED";
  const lineItem = Array.isArray(data.lineItems) && data.lineItems.length > 0 ? data.lineItems[0] : {};
  const expiryTime = lineItem.expiryTime || null;
  const expiryMs = expiryTime ? Date.parse(expiryTime) : 0;
  const isNotExpired = expiryMs > Date.now();

  const isCanceled = state === "SUBSCRIPTION_STATE_CANCELED";
  const isActive =
    state === "SUBSCRIPTION_STATE_ACTIVE" ||
    state === "SUBSCRIPTION_STATE_IN_GRACE_PERIOD" ||
    (isCanceled && isNotExpired);

  return {
    active: isActive,
    subscriptionState: state,
    productId: lineItem.productId || null,
    orderId: data.latestOrderId || "",
    expiryTime,
    cancelAtCycleEnd: isCanceled || (lineItem.autoRenewingPlan?.autoRenewEnabled === false),
    acknowledgementState: data.acknowledgementState || "ACKNOWLEDGEMENT_STATE_UNSPECIFIED",
    obfuscatedExternalAccountId: data.externalAccountIdentifiers?.obfuscatedExternalAccountId || null
  };
}

module.exports = {
  DEFAULT_PACKAGE_NAME,
  syncPlayConsoleStats,
  syncPlayReviews,
  replyToPlayReview,
  getPlayTracks,
  verifyPlaySubscriptionToken
};
