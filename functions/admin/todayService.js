const admin = require("firebase-admin");
const { getPlayTracks } = require("./playService");

/**
 * Data for the dashboard's Today page: what needs attention, four key numbers compared
 * with a week ago, and a feed of recent activity.
 *
 * Active-user history doesn't exist yet (each profile only keeps lastActive), so every call
 * saves today's numbers in admin_daily/{YYYY-MM-DD}; week-on-week comparisons for active
 * users and premium appear once a snapshot from 7 days earlier exists. Phase 2 replaces this
 * with a nightly summary.
 */

const DAY = 24 * 60 * 60 * 1000;

const toDate = (v) => {
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate();
  if (typeof v === "object" && typeof v._seconds === "number") return new Date(v._seconds * 1000);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};

const cmpVersion = (a, b) => {
  const pa = String(a).split(".").map(n => parseInt(n, 10) || 0);
  const pb = String(b).split(".").map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
};

/** A short label for a person in the feed: their name, never their email. */
const who = (u) => {
  const name = String(u.username || u.displayName || "").trim();
  if (name) return name.length > 24 ? name.slice(0, 23) + "…" : name;
  return "A user";
};

const PAYMENT_PROBLEM = new Set(["halted", "on_hold", "past_due", "pending", "paused", "in_grace_period", "payment_failed"]);

async function getTodayData() {
  const db = admin.firestore();
  const now = new Date();
  const nowMs = now.getTime();
  const todayKey = now.toISOString().slice(0, 10);
  const weekAgoKey = new Date(nowMs - 7 * DAY).toISOString().slice(0, 10);
  const sevenDaysIso = new Date(nowMs - 7 * DAY).toISOString();
  const feedSince = nowMs - 14 * DAY;

  const [usersSnap, crashSnap, reviewsSnap, contactsSnap, weekAgoSnap, tracksInfo] = await Promise.all([
    db.collection("users").get(),
    db.collection("app_crashes").where("timestamp", ">=", sevenDaysIso).get(),
    db.collection("reviews").get(),
    db.collection("promo_contacts").get(),
    db.collection("admin_daily").doc(weekAgoKey).get(),
    getPlayTracks().catch(() => ({ tracks: [] })),
  ]);

  // ── Users: key numbers, problems, feed events ──
  const k = { totalUsers: 0, newUsers7d: 0, newUsersPrev7d: 0, active24h: 0, active7d: 0, activePremium: 0, newPremium7d: 0, newPremiumPrev7d: 0, activeTrials: 0 };
  const feed = [];
  const paymentProblems = [];
  let expiredButPremium = 0;
  let cancellingAtPeriodEnd = 0;
  const androidActive = [];

  usersSnap.forEach((doc) => {
    const u = doc.data();
    k.totalUsers++;
    const signup = toDate(u.firstSignUpDate || u.createdAt);
    if (signup) {
      const age = nowMs - signup.getTime();
      if (age < 7 * DAY) k.newUsers7d++;
      else if (age < 14 * DAY) k.newUsersPrev7d++;
      if (signup.getTime() >= feedSince) {
        feed.push({ type: "signup", at: signup.toISOString(), text: `${who(u)} signed up`, meta: u.platform === "android" ? "Android app" : (u.platform ? "Website" : "") });
      }
    }
    const last = toDate(u.lastActive);
    if (last) {
      const idle = nowMs - last.getTime();
      if (idle < DAY) k.active24h++;
      if (idle < 7 * DAY) {
        k.active7d++;
        if (u.platform === "android" && u.appVersion) androidActive.push(u.appVersion);
      }
    }
    if (u.isPremium === true) {
      k.activePremium++;
      if (u.cancelAtCycleEnd === true) cancellingAtPeriodEnd++;
      if (PAYMENT_PROBLEM.has(String(u.subscriptionStatus || "").toLowerCase())) paymentProblems.push(who(u));
      const exp = toDate(u.playExpiryTime);
      if (exp && exp.getTime() < nowMs - DAY) expiredButPremium++;
    } else {
      const trial = toDate(u.trialActivationDate);
      if (trial && nowMs - trial.getTime() < 3 * DAY && nowMs - trial.getTime() > -5 * 60 * 1000) k.activeTrials++;
    }
    const activated = toDate(u.premiumActivationDate);
    if (activated) {
      const age = nowMs - activated.getTime();
      if (age < 7 * DAY) k.newPremium7d++;
      else if (age < 14 * DAY) k.newPremiumPrev7d++;
      if (activated.getTime() >= feedSince) {
        const via = u.paymentProvider === "google_play" || u.playPurchaseToken ? "Google Play" : (u.paymentProvider === "manual" ? "complimentary" : "Razorpay");
        feed.push({ type: "premium", at: activated.toISOString(), text: `${who(u)} started Premium`, meta: [u.premiumPlanTier, via].filter(Boolean).join(" · ") });
      }
    }
    const cancelled = toDate(u.premiumCancelledDate);
    if (cancelled && cancelled.getTime() >= feedSince) {
      feed.push({ type: "cancel", at: cancelled.toISOString(), text: `${who(u)} ended Premium`, meta: u.subscriptionStatus || "" });
    }
    const ref = u.referral;
    const refAt = toDate(ref?.capturedAt);
    if (ref?.code && refAt && refAt.getTime() >= feedSince) {
      feed.push({ type: "invite", at: refAt.toISOString(), text: `${who(u)} joined from an invite`, meta: `Code ${ref.code}` });
    }
  });

  // ── Crashes (last 7 days) ──
  let unresolved = 0;
  let billingErrors = 0;
  const groups = new Map();
  crashSnap.forEach((doc) => {
    const c = doc.data();
    if (c.type === "billing_error") billingErrors++;
    if (c.status === "resolved") return;
    unresolved++;
    const key = String(c.message || "Unknown error").slice(0, 90);
    const g = groups.get(key) || { message: key, count: 0, last: c.timestamp };
    g.count++;
    if (c.timestamp > g.last) g.last = c.timestamp;
    groups.set(key, g);
  });
  const topCrash = [...groups.values()].sort((a, b) => b.count - a.count)[0] || null;
  [...groups.values()].forEach((g) => {
    feed.push({ type: "crash", at: g.last, text: g.count > 1 ? `Error ×${g.count}: ${g.message}` : `Error: ${g.message}`, meta: "" });
  });

  // ── Reviews ──
  let lowUnanswered = 0;
  let otherUnanswered = 0;
  reviewsSnap.forEach((doc) => {
    const r = doc.data();
    const answered = !!(r.reply && r.reply.text);
    const rating = Number(r.rating) || 0;
    if (!answered) { if (rating <= 2) lowUnanswered++; else otherUnanswered++; }
    const at = toDate(r.lastModified);
    if (at && at.getTime() >= feedSince) {
      feed.push({ type: "review", at: at.toISOString(), text: `${"★".repeat(rating)}${"☆".repeat(Math.max(0, 5 - rating))} review from ${String(r.authorName || "a user").slice(0, 24)}`, meta: answered ? "Replied" : "Not replied" });
    }
  });

  // ── Invites ──
  let notInvited = 0;
  let waiting = 0;
  let installedNoSignIn = 0;
  contactsSnap.forEach((doc) => {
    const c = doc.data();
    if (c.status === "new") notInvited++;
    const installed = toDate(c.installedAt);
    if (c.status === "installed" && installed && nowMs - installed.getTime() > 2 * DAY) installedNoSignIn++;
    const invited = toDate(c.lastInvitedAt || c.invitedAt);
    if (c.status === "invited" && invited && nowMs - invited.getTime() > 3 * DAY) waiting++;
  });

  // ── Outdated app versions among active Android users ──
  // Compare with the production version on Google Play (testers may run newer builds)
  const production = (tracksInfo.tracks || []).find((t) => t.track === "production")?.versionName;
  const latest = production || androidActive.reduce((m, v) => (cmpVersion(v, m) > 0 ? v : m), "0");
  const outdated = androidActive.filter((v) => cmpVersion(v, latest) < 0).length;

  // ── Needs attention ──
  const attention = [];
  if (lowUnanswered) attention.push({ id: "reviews-low", severity: "critical", title: `${lowUnanswered} low-star review${lowUnanswered > 1 ? "s" : ""} without a reply`, detail: "Replying quickly can turn a 1★ into a better rating.", section: "quality", tab: "reviews" });
  if (paymentProblems.length) attention.push({ id: "payments", severity: "critical", title: `${paymentProblems.length} subscription${paymentProblems.length > 1 ? "s" : ""} with a payment problem`, detail: paymentProblems.slice(0, 3).join(", "), section: "users" });
  if (unresolved) attention.push({ id: "crashes", severity: unresolved >= 5 ? "critical" : "warning", title: `${unresolved} unresolved error${unresolved > 1 ? "s" : ""} this week`, detail: topCrash ? `Most common: ${topCrash.message}${topCrash.count > 1 ? ` (×${topCrash.count})` : ""}` : "", section: "quality", tab: "crashes" });
  if (billingErrors) attention.push({ id: "billing", severity: "warning", title: `${billingErrors} billing error${billingErrors > 1 ? "s" : ""} this week`, detail: "Purchases that failed in the app.", section: "quality", tab: "crashes" });
  if (expiredButPremium) attention.push({ id: "expired", severity: "warning", title: `${expiredButPremium} Play subscription${expiredButPremium > 1 ? "s" : ""} past expiry but still Premium`, detail: "Run a Play sync, or check them in Users.", section: "users" });
  if (outdated) attention.push({ id: "outdated", severity: "info", title: `${outdated} active Android user${outdated > 1 ? "s" : ""} on an older version`, detail: `${production ? "On Google Play now" : "Latest seen"}: ${latest}. Send an "App update" notice.`, section: "engage", tab: "notifications" });
  if (otherUnanswered) attention.push({ id: "reviews", severity: "info", title: `${otherUnanswered} review${otherUnanswered > 1 ? "s" : ""} waiting for a reply`, detail: "", section: "quality", tab: "reviews" });
  if (waiting) attention.push({ id: "invites-waiting", severity: "info", title: `${waiting} invite${waiting > 1 ? "s" : ""} sent over 3 days ago, not joined`, detail: "A friendly reminder on WhatsApp often helps.", section: "engage", tab: "promotion" });
  if (installedNoSignIn) attention.push({ id: "invites-installed", severity: "info", title: `${installedNoSignIn} friend${installedNoSignIn > 1 ? "s" : ""} installed the app but didn't sign in`, detail: "Installed over 2 days ago. A quick message on how to start can help.", section: "engage", tab: "promotion" });
  if (notInvited) attention.push({ id: "invites-new", severity: "info", title: `${notInvited} contact${notInvited > 1 ? "s" : ""} not invited yet`, detail: "", section: "engage", tab: "promotion" });
  if (cancellingAtPeriodEnd) attention.push({ id: "cancelling", severity: "info", title: `${cancellingAtPeriodEnd} Premium user${cancellingAtPeriodEnd > 1 ? "s" : ""} cancelling at period end`, detail: "", section: "users" });

  // ── Save today's snapshot; compare with a week ago when we have one ──
  const snapshot = { active24h: k.active24h, active7d: k.active7d, activePremium: k.activePremium, totalUsers: k.totalUsers, savedAt: now.toISOString() };
  try { await db.collection("admin_daily").doc(todayKey).set(snapshot, { merge: true }); } catch (e) { console.warn("admin_daily save failed:", e.message); }
  const prev = weekAgoSnap.exists ? weekAgoSnap.data() : null;

  feed.sort((a, b) => String(b.at).localeCompare(String(a.at)));

  return {
    generatedAt: now.toISOString(),
    kpis: [
      { id: "newUsers", label: "New users", sub: "last 7 days", value: k.newUsers7d, previous: k.newUsersPrev7d },
      { id: "active", label: "Active users", sub: "last 24 hours", value: k.active24h, previous: prev ? prev.active24h : null },
      { id: "weekly", label: "Weekly active", sub: "last 7 days", value: k.active7d, previous: prev ? prev.active7d : null, ratio: k.totalUsers ? Math.round((k.active7d / k.totalUsers) * 100) : 0 },
      { id: "premium", label: "Active Premium", sub: `${k.newPremium7d} new this week`, value: k.activePremium, previous: prev ? prev.activePremium : null },
    ],
    totals: { users: k.totalUsers, activeTrials: k.activeTrials },
    attention,
    feed: feed.slice(0, 30),
  };
}

module.exports = { getTodayData };
