const admin = require("firebase-admin");

/**
 * Phone alerts for admins: error spikes and payment errors, low Play reviews, new and
 * cancelling subscribers. Sent as a push to the admin's Android app (the fcmToken on their
 * user profile). Each admin turns kinds on or off in the dashboard (Alerts page); settings
 * live in admin_config/alerts, which only the server reads or writes.
 */

const KINDS = {
  errors: "Error spikes and payment errors",
  reviews: "1–2★ reviews on Google Play",
  subscribers: "New and cancelling subscribers",
  money: "Money: spending limit passed, and last month's profit on the 1st",
};
const SPIKE_COUNT = 5;          // reports in the last hour that count as a spike
const SPIKE_QUIET_MS = 2 * 3600e3;
const PAYMENT_QUIET_MS = 30 * 60e3;

const db = () => admin.firestore();
const settingsRef = () => db().collection("admin_config").doc("alerts");

async function getSettings() {
  const snap = await settingsRef().get();
  const d = snap.exists ? snap.data() : {};
  return { recipients: d.recipients || {}, lastSent: d.lastSent || {} };
}

/** Admin's own settings + whether their profile has a phone to push to */
async function getMySettings(uid) {
  const [{ recipients }, userSnap] = await Promise.all([getSettings(), db().collection("users").doc(uid).get()]);
  const mine = recipients[uid] || {};
  return {
    kinds: Object.entries(KINDS).map(([id, label]) => ({ id, label, on: mine[id] === true })),
    hasPhone: !!(userSnap.exists && userSnap.data().fcmToken),
  };
}

async function saveMySettings(uid, kinds) {
  const clean = {};
  Object.keys(KINDS).forEach((k) => { clean[k] = kinds?.[k] === true; });
  await settingsRef().set({ recipients: { [uid]: clean } }, { merge: true });
  return getMySettings(uid);
}

/** Sends to every admin who has `kind` on. `key` + `quietMs` stop repeats. Returns sent count. */
async function sendAlert(kind, { title, body, key, quietMs = 0, onlyUid = null }) {
  const { recipients, lastSent } = await getSettings();
  if (key && quietMs && lastSent[key] && Date.now() - new Date(lastSent[key]).getTime() < quietMs) return 0;
  const uids = onlyUid ? [onlyUid] : Object.entries(recipients).filter(([, k]) => k?.[kind]).map(([uid]) => uid);
  if (!uids.length) return 0;
  const users = await Promise.all(uids.map((uid) => db().collection("users").doc(uid).get()));
  const tokens = users.map((s) => s.exists && s.data().fcmToken).filter(Boolean);
  if (!tokens.length) return 0;
  const res = await admin.messaging().sendEachForMulticast({
    tokens,
    notification: { title: title.slice(0, 80), body: body.slice(0, 220) },
    data: { screen: "admin" },
    android: { priority: "high", notification: { channelId: "planner_announcements", sound: "default", tag: key || kind } },
  });
  if (key) await settingsRef().set({ lastSent: { [key]: new Date().toISOString() } }, { merge: true });
  return res.successCount;
}

// ── Triggers ─────────────────────────────────────────────────────────

async function onCrashCreated(crash) {
  if (!crash || String(crash.url || "").startsWith("http://localhost")) return;
  const msg = String(crash.message || "Unknown error").slice(0, 140);
  if (crash.type === "billing_error") {
    await sendAlert("errors", {
      title: "Payment error",
      body: `${msg} (${crash.platform || "?"} ${crash.appVersion || ""})`.trim(),
      key: "payment", quietMs: PAYMENT_QUIET_MS,
    });
    return;
  }
  const since = new Date(Date.now() - 3600e3).toISOString();
  const recent = await db().collection("app_crashes").where("timestamp", ">=", since).count().get();
  const n = recent.data().count;
  if (n >= SPIKE_COUNT) {
    await sendAlert("errors", {
      title: `Error spike: ${n} reports in the last hour`,
      body: `Latest: ${msg}`,
      key: "spike", quietMs: SPIKE_QUIET_MS,
    });
  }
}

async function onReviewCreated(review) {
  if (!review || !(review.rating <= 2)) return;
  await sendAlert("reviews", {
    title: `New ${review.rating}★ review on Google Play`,
    body: `${review.authorName || "Someone"}: ${review.text || "(rating only)"}`,
  });
}

const PLAN = (u) => (u.premiumPlanTier === "lifetime" ? "Lifetime" : u.premiumPlanTier === "yearly" ? "Yearly" : u.premiumPlanTier === "monthly" ? "Monthly" : "Premium");
const VIA = { google_play: "Google Play", razorpay: "Razorpay" };

async function onUserUpdated(before, after) {
  if (!before || !after) return;
  const provider = after.paymentProvider || (after.playPurchaseToken ? "google_play" : after.razorpaySubscriptionId ? "razorpay" : "");
  if (!VIA[provider]) return; // complimentary Premium is given by an admin, no alert needed
  const name = String(after.username || after.displayName || "A user").split(/\s+/)[0];
  if (before.premiumPlanTier !== "lifetime" && after.premiumPlanTier === "lifetime" && after.isPremium === true) {
    const price = after.lifetime && after.lifetime.priceInr ? ` for ₹${after.lifetime.priceInr}` : "";
    const up = before.isPremium === true ? ` (upgraded from ${PLAN(before)})` : "";
    await sendAlert("subscribers", { title: "Lifetime sale 🎉", body: `${name} bought Lifetime${price} via ${VIA[provider]}${up}.` });
  } else if (before.isPremium !== true && after.isPremium === true) {
    await sendAlert("subscribers", { title: "New subscriber 🎉", body: `${name} started ${PLAN(after)} via ${VIA[provider]}.` });
  } else if (before.cancelAtCycleEnd !== true && after.cancelAtCycleEnd === true && after.isPremium === true) {
    await sendAlert("subscribers", { title: "Subscription cancelling", body: `${name} cancelled ${PLAN(after)}. Premium stays until the period ends.` });
  }
}

module.exports = { KINDS, getMySettings, saveMySettings, sendAlert, onCrashCreated, onReviewCreated, onUserUpdated };
