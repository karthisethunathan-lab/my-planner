const admin = require("firebase-admin");

/**
 * Computes dashboard traffic charts and aggregate metrics from Firestore.
 * 
 * @param {number} daysRange e.g. 7, 30, 90
 */
async function getDashboardAnalytics(daysRange = 30) {
  const db = admin.firestore();
  const now = new Date();
  const pastCutoff = new Date(now.getTime() - daysRange * 24 * 60 * 60 * 1000);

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
      if (u.premiumActivationDate) {
        const convDate = u.premiumActivationDate.split("T")[0];
        if (conversionsByDate[convDate] !== undefined) {
          conversionsByDate[convDate]++;
        }
      }
    } else {
      freeUsers++;
    }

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
    if (playDoc.exists && playDoc.data().trends) {
      playTrends = playDoc.data().trends;
    }
  } catch (err) {
    console.warn("Could not load play_stats trends:", err.message);
  }

  return {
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
