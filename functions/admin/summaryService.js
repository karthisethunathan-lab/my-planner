const admin = require("firebase-admin");

/**
 * Growth and revenue summary for the admin dashboard, saved in admin_summary/latest.
 * Built nightly (and on demand from the dashboard) so the Growth and Revenue pages read one
 * document instead of every profile.
 *
 * Inputs: every user profile, plus the daily activity entries (activity/{date}_{uid}, written
 * by the app) for the last LOOKBACK_DAYS. Activity history starts when tracking was released,
 * so active-user charts and retention begin then; sign-ups and Premium history go back further
 * because they come from profile dates.
 */

const DAY = 24 * 60 * 60 * 1000;
const LOOKBACK_DAYS = 100;
const SERIES_DAYS = 90;
const TZ_OFFSET_MS = 5.5 * 60 * 60 * 1000; // India time for day boundaries (most users)
const PRICE_INR = { monthly: 19, yearly: 129 };

const CHANNELS = {
  whatsapp_status: "WhatsApp status", instagram: "Instagram", facebook: "Facebook", linkedin: "LinkedIn",
  youtube: "YouTube", telegram: "Telegram", reddit: "Reddit", email: "Email signature", whatsapp: "WhatsApp",
  fireapps: "fireapps.in",
};

const toDate = (v) => {
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate();
  if (typeof v === "object" && typeof v._seconds === "number") return new Date(v._seconds * 1000);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};
/** YYYY-MM-DD in India time */
const dayKey = (d) => new Date(d.getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10);
const addDays = (key, n) => new Date(Date.parse(key + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);
const pct = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

function sourceOf(u) {
  const r = u.referral || {};
  const src = String(r.source || "").toLowerCase();
  const med = String(r.medium || "").toLowerCase();
  if (med === "invite" || r.code) return "Friends & family invites";
  if (CHANNELS[src]) return `Share link: ${CHANNELS[src]}`;
  if (src === "google-play" || med === "organic") return "Google Play (search & browse)";
  if (u.platform === "android") return "Google Play (other)";
  if (u.platform === "web") return "Website";
  return "Before source tracking";
}

/** Monday-start week key for a day key */
const weekOf = (key) => {
  const d = new Date(key + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return addDays(key, -dow);
};

async function computeSummary() {
  const db = admin.firestore();
  const now = new Date();
  const today = dayKey(now);
  const since = addDays(today, -LOOKBACK_DAYS);

  const [usersSnap, activitySnap] = await Promise.all([
    db.collection("users").get(),
    db.collection("activity").where("date", ">=", since).get(),
  ]);

  // ── Activity: day → set of uids, uid → set of days ──
  const activeByDay = new Map();
  const daysByUser = new Map();
  const platformByDay = new Map();
  let trackingStart = null;
  activitySnap.forEach((doc) => {
    const a = doc.data();
    if (!a.uid || !a.date || a.date > today) return;
    if (!activeByDay.has(a.date)) { activeByDay.set(a.date, new Set()); platformByDay.set(a.date, { android: 0, web: 0, ios: 0 }); }
    if (!activeByDay.get(a.date).has(a.uid)) {
      activeByDay.get(a.date).add(a.uid);
      const p = platformByDay.get(a.date);
      p[a.platform] = (p[a.platform] || 0) + 1;
    }
    if (!daysByUser.has(a.uid)) daysByUser.set(a.uid, new Set());
    daysByUser.get(a.uid).add(a.date);
    if (!trackingStart || a.date < trackingStart) trackingStart = a.date;
  });

  const unionCount = (endKey, span) => {
    const s = new Set();
    for (let i = 0; i < span; i++) (activeByDay.get(addDays(endKey, -i)) || []).forEach((u) => s.add(u));
    return s.size;
  };

  // ── Users ──
  const users = [];
  usersSnap.forEach((doc) => users.push({ uid: doc.id, ...doc.data() }));

  const signupsByDay = {};
  const premiumByDay = {};
  const cancelByDay = {};
  const monthly = {}; // YYYY-MM → { newPremium, cancelled, refunds, signups }
  const bumpMonth = (key, field) => {
    const m = key.slice(0, 7);
    monthly[m] = monthly[m] || { newPremium: 0, cancelled: 0, refunds: 0, signups: 0 };
    monthly[m][field]++;
  };

  const sources = new Map();
  const funnel = { signedUp: 0, setUpHabits: 0, cameBack: 0, premium: 0 };
  const funnelSince = addDays(today, -30);
  const cohorts = new Map(); // week → [{ signup, uid }]
  const rev = { activePremium: 0, byPlan: { monthly: 0, yearly: 0, lifetime: 0, other: 0 }, byProvider: { google_play: 0, razorpay: 0, manual: 0, other: 0 }, cancelAtPeriodEnd: 0 };
  const trials = { started90d: 0, converted90d: 0, active: 0 };
  let cancelled30d = 0;
  let refunds30d = 0;
  let refundsAll = 0;

  for (const u of users) {
    const signup = toDate(u.firstSignUpDate || u.createdAt);
    const signupKey = signup ? dayKey(signup) : null;
    const last = toDate(u.lastActive);
    const isPremium = u.isPremium === true;
    const activated = toDate(u.premiumActivationDate);
    const cancelled = toDate(u.premiumCancelledDate);
    const refunded = toDate(u.refundProcessedDate);
    const trial = toDate(u.trialActivationDate);

    if (signupKey) { signupsByDay[signupKey] = (signupsByDay[signupKey] || 0) + 1; bumpMonth(signupKey, "signups"); }
    if (activated) { const k = dayKey(activated); premiumByDay[k] = (premiumByDay[k] || 0) + 1; bumpMonth(k, "newPremium"); }
    if (cancelled) { const k = dayKey(cancelled); cancelByDay[k] = (cancelByDay[k] || 0) + 1; bumpMonth(k, "cancelled"); if (now - cancelled < 30 * DAY) cancelled30d++; }
    if (refunded) { refundsAll++; bumpMonth(dayKey(refunded), "refunds"); if (now - refunded < 30 * DAY) refunds30d++; }

    // Sources (all users), with how many are active this week and Premium
    const src = sourceOf(u);
    const s = sources.get(src) || { source: src, users: 0, active7d: 0, premium: 0 };
    s.users++;
    if (last && now - last < 7 * DAY) s.active7d++;
    if (isPremium) s.premium++;
    sources.set(src, s);

    // Funnel: people who signed up in the last 30 days
    if (signupKey && signupKey >= funnelSince) {
      funnel.signedUp++;
      const hasHabits = (Array.isArray(u.masterGoals) && u.masterGoals.length > 0) || !!u.lastConfiguredGoals || (u.xp || 0) > 0;
      if (hasHabits) funnel.setUpHabits++;
      const days = daysByUser.get(u.uid);
      const cameBack = (days && [...days].some((d) => d > signupKey)) || (last && dayKey(last) > signupKey);
      if (cameBack) funnel.cameBack++;
      if (isPremium || activated) funnel.premium++;
    }

    // Weekly sign-up cohorts for retention
    if (signupKey && daysBetween(signupKey, today) <= 8 * 7 + 6) {
      const w = weekOf(signupKey);
      if (!cohorts.has(w)) cohorts.set(w, []);
      cohorts.get(w).push({ uid: u.uid, signup: signupKey });
    }

    // Revenue
    if (isPremium) {
      rev.activePremium++;
      const plan = String(u.premiumPlanTier || "").toLowerCase();
      rev.byPlan[plan === "monthly" || plan === "yearly" || plan === "lifetime" ? plan : "other"]++;
      const provider = u.paymentProvider || (u.playPurchaseToken ? "google_play" : (u.razorpaySubscriptionId ? "razorpay" : "other"));
      rev.byProvider[rev.byProvider[provider] !== undefined ? provider : "other"]++;
      if (u.cancelAtCycleEnd === true) rev.cancelAtPeriodEnd++;
    }
    if (trial && now - trial < 90 * DAY) {
      trials.started90d++;
      if (activated && activated >= trial && activated - trial < 30 * DAY) trials.converted90d++;
      if (!isPremium && now - trial < 3 * DAY) trials.active++;
    }
  }

  // Estimated monthly revenue in INR from paid plans (complimentary excluded; Play prices vary by country)
  const paid = users.filter((u) => u.isPremium === true && u.paymentProvider !== "manual");
  const paidMonthly = paid.filter((u) => String(u.premiumPlanTier).toLowerCase() === "monthly").length;
  const paidYearly = paid.filter((u) => String(u.premiumPlanTier).toLowerCase() === "yearly").length;
  rev.estimatedMonthlyInr = Math.round(paidMonthly * PRICE_INR.monthly + paidYearly * (PRICE_INR.yearly / 12));
  rev.churn30d = pct(cancelled30d, rev.activePremium + cancelled30d);
  rev.cancelled30d = cancelled30d;
  rev.refunds30d = refunds30d;
  rev.refundsAll = refundsAll;
  rev.trials = { ...trials, conversionRate: pct(trials.converted90d, trials.started90d) };

  // ── Daily series (last SERIES_DAYS) ──
  const series = [];
  for (let i = SERIES_DAYS - 1; i >= 0; i--) {
    const k = addDays(today, -i);
    const tracked = trackingStart && k >= trackingStart;
    series.push({
      date: k,
      signups: signupsByDay[k] || 0,
      newPremium: premiumByDay[k] || 0,
      cancelled: cancelByDay[k] || 0,
      dau: tracked ? (activeByDay.get(k)?.size || 0) : null,
      wau: tracked && daysBetween(trackingStart, k) >= 6 ? unionCount(k, 7) : null,
      mau: tracked && daysBetween(trackingStart, k) >= 29 ? unionCount(k, 30) : null,
      android: tracked ? (platformByDay.get(k)?.android || 0) : null,
      web: tracked ? (platformByDay.get(k)?.web || 0) : null,
    });
  }

  // Headline active numbers: yesterday is the last complete day
  const yesterday = addDays(today, -1);
  const active = trackingStart ? {
    dau: activeByDay.get(yesterday)?.size || 0,
    wau: unionCount(yesterday, 7),
    mau: unionCount(yesterday, 30),
    daysTracked: daysBetween(trackingStart, today),
  } : null;
  if (active) active.stickiness = pct(active.dau, active.mau);

  // ── Retention: % of each weekly cohort active in week 1..4 after signing up ──
  const retention = [...cohorts.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 8).map(([week, members]) => {
    const weeks = [1, 2, 3, 4].map((n) => {
      const latestStart = addDays(members.reduce((m, x) => (x.signup > m ? x.signup : m), members[0].signup), 7 * (n - 1) + 1);
      const earliestStart = addDays(members.reduce((m, x) => (x.signup < m ? x.signup : m), members[0].signup), 7 * (n - 1) + 1);
      if (!trackingStart || earliestStart < trackingStart) return { state: "untracked" };
      if (latestStart > yesterday) return { state: "pending" };
      let kept = 0;
      for (const m of members) {
        const from = addDays(m.signup, 7 * (n - 1) + 1);
        const to = addDays(m.signup, 7 * n);
        const days = daysByUser.get(m.uid);
        if (days && [...days].some((d) => d >= from && d <= to)) kept++;
      }
      const complete = addDays(members.reduce((m, x) => (x.signup > m ? x.signup : m), members[0].signup), 7 * n) <= yesterday;
      return { state: complete ? "done" : "partial", value: pct(kept, members.length) };
    });
    return { week, size: members.length, weeks };
  });

  // Last 6 calendar months, including months with nothing in them
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - i, 1));
    const m = d.toISOString().slice(0, 7);
    months.push({ month: m, ...(monthly[m] || { newPremium: 0, cancelled: 0, refunds: 0, signups: 0 }) });
  }

  const summary = {
    generatedAt: now.toISOString(),
    today,
    trackingStart,
    totalUsers: users.length,
    active,
    series,
    funnel: { ...funnel, window: "Signed up in the last 30 days" },
    sources: [...sources.values()].sort((a, b) => b.users - a.users),
    retention,
    revenue: { ...rev, months },
  };

  await db.collection("admin_summary").doc("latest").set(summary);
  return summary;
}

async function getSummary({ maxAgeHours = 26 } = {}) {
  const snap = await admin.firestore().collection("admin_summary").doc("latest").get();
  if (snap.exists) {
    const s = snap.data();
    if (Date.now() - Date.parse(s.generatedAt || 0) < maxAgeHours * 3600 * 1000) return s;
  }
  return computeSummary();
}

module.exports = { computeSummary, getSummary };
