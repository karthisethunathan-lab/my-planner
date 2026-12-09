const admin = require("firebase-admin");

/**
 * Computes dashboard traffic charts and aggregate metrics from Firestore.
 * 
 * @param {number} daysRange e.g. 7, 30, 90
 */
async function getDashboardAnalytics(daysRange = 30) {
  const db = admin.firestore();
  const now = new Date();

  // Fetch all users to compute real-time metrics
  const snapshot = await db.collection("users").get();
  const users = snapshot.docs.map(doc => ({ uid: doc.id, ...doc.data() }));

  const totalUsers = users.length;
  let premiumUsers = 0;
  let freeUsers = 0;
  let signupsToday = 0;
  let signups7Days = 0;
  let signups30Days = 0;

  let googleAuthCount = 0;
  let emailPasswordCount = 0;

  const versionCounts = {};
  const platformCounts = { android: 0, web: 0, ios: 0, other: 0 };

  const todayStr = now.toISOString().split("T")[0];
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const sevenDaysActiveCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysActiveCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  let dau = 0;
  let wau = 0;
  let mau = 0;

  // Subscription breakdown
  const TRIAL_MS = 3 * 24 * 60 * 60 * 1000;
  const subscriptions = {
    byPlan: { monthly: 0, yearly: 0, other: 0 },
    byProvider: { google_play: 0, razorpay: 0, manual: 0, other: 0 },
    activeTrials: 0,
    cancelledInRange: 0,
    newPremiumInRange: 0,
    cancelAtPeriodEnd: 0
  };
  const rangeStart = new Date(now.getTime() - daysRange * 24 * 60 * 60 * 1000);
  const toDate = (v) => {
    if (!v) return null;
    if (typeof v.toDate === "function") return v.toDate();
    if (typeof v === "object" && typeof v._seconds === "number") return new Date(v._seconds * 1000);
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  };

  // Buckets for time-series charts
  const signupsByDate = {};
  const conversionsByDate = {};

  // Initialize date buckets for the selected range
  for (let i = daysRange - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const dateKey = d.toISOString().split("T")[0];
    signupsByDate[dateKey] = 0;
    conversionsByDate[dateKey] = 0;
  }

  users.forEach(u => {
    // 1. Premium status
    if (u.isPremium === true) {
      premiumUsers++;
      const plan = (u.premiumPlanTier || "").toLowerCase();
      if (plan === "monthly" || plan === "yearly") subscriptions.byPlan[plan]++;
      else subscriptions.byPlan.other++;
      const provider = u.paymentProvider || (u.playPurchaseToken ? "google_play" : (u.razorpaySubscriptionId ? "razorpay" : "other"));
      if (subscriptions.byProvider[provider] !== undefined) subscriptions.byProvider[provider]++;
      else subscriptions.byProvider.other++;
      if (u.cancelAtCycleEnd === true) subscriptions.cancelAtPeriodEnd++;
      const activated = toDate(u.premiumActivationDate);
      if (activated && activated >= rangeStart) subscriptions.newPremiumInRange++;
      if (u.premiumActivationDate) {
        const convDate = u.premiumActivationDate.split("T")[0];
        if (conversionsByDate[convDate] !== undefined) {
          conversionsByDate[convDate]++;
        }
      }
    } else {
      freeUsers++;
      const trialStart = toDate(u.trialActivationDate);
      const elapsed = trialStart ? now.getTime() - trialStart.getTime() : null;
      if (elapsed !== null && elapsed > -5 * 60 * 1000 && elapsed < TRIAL_MS) subscriptions.activeTrials++;
    }
    const cancelled = toDate(u.premiumCancelledDate);
    if (cancelled && cancelled >= rangeStart) subscriptions.cancelledInRange++;

    // 2. Signups by date
    const signupTimeStr = u.firstSignUpDate || u.createdAt;
    if (signupTimeStr) {
      const signupDate = new Date(signupTimeStr);
      const dateKey = signupTimeStr.split("T")[0];

      if (dateKey === todayStr) signupsToday++;
      if (signupDate >= sevenDaysAgo) signups7Days++;
      if (signupDate >= thirtyDaysAgo) signups30Days++;

      if (signupsByDate[dateKey] !== undefined) {
        signupsByDate[dateKey]++;
      }
    }

    // 3. Signup method
    const method = (u.signUpMethod || "").toLowerCase();
    if (method.includes("google")) {
      googleAuthCount++;
    } else {
      emailPasswordCount++;
    }

    // 4. Versions
    const ver = u.appVersion || "1.0.4";
    versionCounts[ver] = (versionCounts[ver] || 0) + 1;

    // 5. Platform
    const plat = (u.platform || "web").toLowerCase();
    if (plat === "android") platformCounts.android++;
    else if (plat === "ios") platformCounts.ios++;
    else if (plat === "web") platformCounts.web++;
    else platformCounts.other++;

    // 6. Active users (DAU / WAU / MAU)
    const lastActiveStr = u.lastActive || u.createdAt;
    if (lastActiveStr) {
      const activeDate = new Date(lastActiveStr);
      if (activeDate >= oneDayAgo) dau++;
      if (activeDate >= sevenDaysActiveCutoff) wau++;
      if (activeDate >= thirtyDaysActiveCutoff) mau++;
    }
  });

  const conversionRate = totalUsers > 0 ? ((premiumUsers / totalUsers) * 100).toFixed(1) : "0.0";

  // Build chart-ready series
  const signupTrend = Object.keys(signupsByDate).map(date => ({
    date,
    signups: signupsByDate[date],
    conversions: conversionsByDate[date] || 0
  }));

  const versionDistribution = Object.keys(versionCounts).map(v => ({
    version: v,
    count: versionCounts[v]
  }));

  const signupMethodSplit = [
    { name: "Google OAuth", value: googleAuthCount },
    { name: "Email/Password", value: emailPasswordCount }
  ];

  // Fetch Play Console stats trend if available
  let playTrends = [];
  try {
    const playDoc = await db.collection("play_stats").doc("latest").get();
    if (playDoc.exists) {
      playTrends = playDoc.data().vitals?.daily || [];
    }
  } catch (err) {
    console.warn("Could not load play_stats trends:", err.message);
  }

  // "Needs attention" counters
  const attention = { unansweredReviews: 0, errorsLast7Days: 0, unresolvedErrors: 0, billingErrorsLast7Days: 0 };
  try {
    const sevenDaysIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const recentCrashes = await db.collection("app_crashes").where("timestamp", ">=", sevenDaysIso).get();
    recentCrashes.forEach(d => {
      const c = d.data();
      attention.errorsLast7Days++;
      if (c.status !== "resolved") attention.unresolvedErrors++;
      if (c.type === "billing_error") attention.billingErrorsLast7Days++;
    });
    const reviewsSnap = await db.collection("reviews").get();
    reviewsSnap.forEach(d => { const r = d.data(); if (!r.reply || !r.reply.text) attention.unansweredReviews++; });
  } catch (err) {
    console.warn("Could not compute attention counters:", err.message);
  }

  return {
    attention,
    subscriptions,
    summary: {
      totalUsers,
      premiumUsers,
      freeUsers,
      conversionRate: `${conversionRate}%`,
      signupsToday,
      signups7Days,
      signups30Days,
      dau,
      wau,
      mau,
      googleAuthCount,
      emailPasswordCount
    },
    charts: {
      signupTrend,
      versionDistribution,
      signupMethodSplit,
      platformCounts,
      playTrends
    }
  };
}

module.exports = {
  getDashboardAnalytics
};
