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
 * Reads the service account credentials object (same sources as getPlayAuthClient).
 */
function getPlayCredentials() {
  const saJson = process.env.PLAY_SERVICE_ACCOUNT_JSON;
  try {
    if (saJson) {
      return saJson.trim().startsWith("{")
        ? JSON.parse(saJson)
        : JSON.parse(require("fs").readFileSync(saJson.trim(), "utf-8"));
    }
    if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      return JSON.parse(require("fs").readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, "utf-8"));
    }
  } catch (err) {
    console.error("Could not read Play service account credentials:", err.message);
  }
  return null;
}

/**
 * Builds rating and reply-backlog figures from the permanent `reviews` archive.
 * (The Play API only returns the last week of reviews, so the archive is the source of truth.)
 */
async function getReviewStats(db) {
  const snap = await db.collection("reviews").get();
  let ratingSum = 0;
  let unanswered = 0;
  snap.forEach(d => {
    const r = d.data();
    ratingSum += Number(r.rating) || 0;
    if (!r.reply || !r.reply.text) unanswered++;
  });
  return {
    totalRatings: snap.size,
    averageRating: snap.size > 0 ? Number((ratingSum / snap.size).toFixed(2)) : null,
    unansweredReviews: unanswered
  };
}

/**
 * Syncs real Play Console data and saves a snapshot to `play_stats/latest`:
 * track versions, review rating/backlog, and Android vitals (crash & ANR rate).
 * Figures Google does not expose through the API (installs/uninstalls) are left null
 * rather than filled with placeholder numbers.
 */
async function syncPlayConsoleStats() {
  const db = admin.firestore();
  const auth = getPlayAuthClient();
  const credentials = getPlayCredentials();
  const timestamp = new Date().toISOString();

  const reviewStats = await getReviewStats(db);

  if (!auth || !credentials) {
    const stats = {
      isConfigured: false,
      message: "Play service account is not configured on the server.",
      lastSynced: timestamp,
      packageName: DEFAULT_PACKAGE_NAME,
      overview: {
        averageRating: reviewStats.averageRating,
        totalRatings: reviewStats.totalRatings,
        unansweredReviews: reviewStats.unansweredReviews,
        newReviewsCount: reviewStats.unansweredReviews,
        crashRatePercent: null,
        anrRatePercent: null,
        currentProductionVersion: null,
        currentProductionVersionCode: null
      },
      vitals: { available: false, daily: [] }
    };
    await db.collection("play_stats").doc("latest").set(stats);
    return stats;
  }

  const tracksInfo = await getPlayTracks();
  const prodTrack = (tracksInfo.tracks || []).find(t => t.track === "production" && t.versionCode);

  const { getVitals } = require("./vitalsService");
  const vitals = await getVitals(credentials, DEFAULT_PACKAGE_NAME);

  const liveStats = {
    isConfigured: true,
    lastSynced: timestamp,
    packageName: DEFAULT_PACKAGE_NAME,
    overview: {
      averageRating: reviewStats.averageRating,
      totalRatings: reviewStats.totalRatings,
      unansweredReviews: reviewStats.unansweredReviews,
      newReviewsCount: reviewStats.unansweredReviews,
      crashRatePercent: vitals.available ? vitals.crashRatePercent : null,
      anrRatePercent: vitals.available ? vitals.anrRatePercent : null,
      currentProductionVersion: prodTrack ? prodTrack.versionName : null,
      currentProductionVersionCode: prodTrack ? Number(prodTrack.versionCode) : null
    },
    vitals: {
      available: vitals.available,
      error: vitals.error || null,
      daily: vitals.daily || []
    }
  };

  // set() without merge so stale placeholder fields from older versions are dropped
  await db.collection("play_stats").doc("latest").set(liveStats);
  const todayKey = timestamp.split("T")[0];
  await db.collection("play_stats").doc(`history_${todayKey}`).set({
    date: todayKey,
    ...liveStats.overview,
    timestamp
  });

  return liveStats;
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
    // Don't pretend: a reply that never reaches Google Play must not look sent.
    const err = new Error("Google Play is not connected on the server, so the reply was not sent.");
    err.statusCode = 503;
    throw err;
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
    return { configured: false, tracks: [] };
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

    // Play's API ids: "beta" is open testing, "alpha" is closed testing; any other
    // non-standard id is a custom closed-testing track.
    const TRACK_INFO = {
      production: { label: "Production", audience: "Everyone on Google Play", order: 0 },
      beta: { label: "Open testing", audience: "Anyone who joins the open test", order: 1 },
      alpha: { label: "Closed testing", audience: "Testers on your closed-testing lists", order: 2 },
      internal: { label: "Internal testing", audience: "Up to 100 internal testers", order: 3 }
    };
    // Prefer the release users actually get: in progress (staged rollout) or completed.
    const STATUS_RANK = { inProgress: 0, completed: 1, halted: 2, draft: 3 };

    const tracksList = (res.data.tracks || []).map(t => {
      const release = [...(t.releases || [])]
        .sort((a, b) => (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9))[0] || {};
      const info = TRACK_INFO[t.track] || { label: `Closed testing (${t.track})`, audience: "Testers on this custom track", order: 2.5 };
      const codes = (release.versionCodes || []).map(Number).filter(Boolean);
      // Release names vary ("6(1.0.5)", "1.0.8 (9)"); pull out the x.y.z version.
      const semver = release.name && release.name.match(/\d+\.\d+(?:\.\d+)?/);
      return {
        track: t.track,
        label: info.label,
        audience: info.audience,
        order: info.order,
        versionName: semver ? semver[0] : (release.name || null),
        versionCode: codes.length ? Math.max(...codes) : null,
        releaseName: release.name || null,
        status: release.status || "inactive",
        userFraction: release.userFraction || null
      };
    }).sort((a, b) => a.order - b.order);

    return { configured: true, tracks: tracksList };
  } catch (err) {
    console.warn("getPlayTracks error:", err.message);
    return { configured: false, error: err.message, tracks: [] };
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

/**
 * Checks a one-time (Lifetime) purchase. purchaseState: 0 purchased, 1 cancelled/refunded, 2 pending.
 * Play rejects a token that does not belong to productId, so the product is verified too.
 */
async function verifyPlayProductToken(productId, purchaseToken) {
  const auth = getPlayAuthClient();
  if (!auth) throw new Error("Google Play Service Account is not configured on the server.");
  const play = google.androidpublisher({ version: "v3", auth });
  const res = await play.purchases.products.get({ packageName: DEFAULT_PACKAGE_NAME, productId, token: purchaseToken });
  const d = res.data || {};
  const state = Number(d.purchaseState);
  if (Number(d.acknowledgementState) === 0 && state === 0) {
    // The app acknowledges too; this is a safety net so Play never auto-refunds a paid purchase.
    play.purchases.products.acknowledge({ packageName: DEFAULT_PACKAGE_NAME, productId, token: purchaseToken, requestBody: {} })
      .catch((err) => console.warn("Play acknowledge (server):", err.message));
  }
  return {
    purchased: state === 0,
    pending: state === 2,
    cancelled: state === 1,
    orderId: d.orderId || "",
    purchaseTimeMillis: d.purchaseTimeMillis || null,
    regionCode: d.regionCode || "",
    obfuscatedExternalAccountId: d.obfuscatedExternalAccountId || null,
  };
}

/** Stops a Play subscription renewing (the buyer keeps it until it would have ended). */
async function cancelPlaySubscription(subscriptionId, purchaseToken) {
  const auth = getPlayAuthClient();
  if (!auth) throw new Error("Google Play Service Account is not configured on the server.");
  const play = google.androidpublisher({ version: "v3", auth });
  await play.purchases.subscriptions.cancel({ packageName: DEFAULT_PACKAGE_NAME, subscriptionId, token: purchaseToken });
}

module.exports = {
  DEFAULT_PACKAGE_NAME,
  getPlayCredentials,
  syncPlayConsoleStats,
  syncPlayReviews,
  replyToPlayReview,
  getPlayTracks,
  verifyPlaySubscriptionToken,
  verifyPlayProductToken,
  cancelPlaySubscription
};
