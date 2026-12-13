const admin = require("firebase-admin");
const { getPlayTracks } = require("./playService");

/**
 * Admin operations that used to run straight from the browser (error reports, invite contacts,
 * the invite message) plus the user detail panel and the versions page. Everything that changes
 * data is called from the admin API, which checks the admin and writes the audit log.
 */

const DAY = 24 * 60 * 60 * 1000;
const db = () => admin.firestore();

const toDate = (v) => {
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate();
  if (typeof v === "object" && typeof v._seconds === "number") return new Date(v._seconds * 1000);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};
const iso = (v) => { const d = toDate(v); return d ? d.toISOString() : null; };

function httpError(statusCode, message) {
  const e = new Error(message);
  e.statusCode = statusCode;
  return e;
}

// ── Users ─────────────────────────────────────────────────────────────

/** One user's details for the side panel. No habit content, only account facts. */
async function getUserDetail(uid) {
  if (!uid || typeof uid !== "string") throw httpError(400, "uid is required.");
  const snap = await db().collection("users").doc(uid).get();
  if (!snap.exists) throw httpError(404, "User not found.");
  const u = snap.data();
  const since = new Date(Date.now() - 30 * DAY).toISOString().slice(0, 10);
  const [activitySnap, crashSnap] = await Promise.all([
    db().collection("activity").where("uid", "==", uid).get(),
    db().collection("app_crashes").where("userId", "==", uid).limit(20).get(),
  ]);
  const activeDays = activitySnap.docs.map((d) => d.data().date).filter((d) => d >= since);
  const errors = crashSnap.docs.map((d) => d.data())
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp))).slice(0, 5)
    .map((c) => ({ type: c.type || "other", message: String(c.message || "").slice(0, 160), at: c.timestamp, version: c.appVersion || "", status: c.status || "unresolved" }));
  const setUpHabits = (Array.isArray(u.masterGoals) && u.masterGoals.length > 0) || !!u.lastConfiguredGoals || (u.xp || 0) > 0;
  return {
    uid,
    name: u.username || u.displayName || "",
    email: u.email || "",
    signUpMethod: u.signUpMethod || "",
    signedUp: iso(u.firstSignUpDate || u.createdAt),
    lastActive: iso(u.lastActive),
    platform: u.platform || "",
    appVersion: u.appVersion || "",
    hasPush: !!u.fcmToken,
    xp: u.xp || 0,
    setUpHabits,
    friends: Array.isArray(u.friends) ? u.friends.length : 0,
    activeDays30: activeDays.length,
    referral: u.referral ? { source: u.referral.source || null, medium: u.referral.medium || null, code: u.referral.code || null, at: iso(u.referral.capturedAt) } : null,
    premium: {
      isPremium: u.isPremium === true,
      plan: u.premiumPlanTier || "",
      provider: u.paymentProvider || (u.playPurchaseToken ? "google_play" : (u.razorpaySubscriptionId ? "razorpay" : "")),
      status: u.subscriptionStatus || "",
      since: iso(u.premiumActivationDate),
      cancelled: iso(u.premiumCancelledDate),
      cancelAtPeriodEnd: u.cancelAtCycleEnd === true,
      expires: iso(u.playExpiryTime),
      trialStarted: iso(u.trialActivationDate),
    },
    errors,
  };
}

// ── Error reports ─────────────────────────────────────────────────────

async function listErrors() {
  const snap = await db().collection("app_crashes").orderBy("timestamp", "desc").limit(500).get();
  return snap.docs.map((d) => {
    const c = d.data();
    return {
      id: d.id, type: c.type || "other", message: String(c.message || "").slice(0, 600), stack: String(c.stack || "").slice(0, 1500),
      source: c.source || "", url: c.url || "", platform: c.platform || "", appVersion: c.appVersion || "",
      userId: c.userId || "", timestamp: c.timestamp, status: c.status || "unresolved", resolvedAt: c.resolvedAt || null,
    };
  });
}

/** action: "resolve" | "reopen" | "delete" on up to 500 report ids */
async function updateErrors(ids, action) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every((x) => typeof x === "string")) throw httpError(400, "ids must be a list of 1–500 report ids.");
  if (!["resolve", "reopen", "delete"].includes(action)) throw httpError(400, "Unknown action.");
  const col = db().collection("app_crashes");
  const now = new Date().toISOString();
  for (let i = 0; i < ids.length; i += 450) {
    const batch = db().batch();
    ids.slice(i, i + 450).forEach((id) => {
      const ref = col.doc(id);
      if (action === "delete") batch.delete(ref);
      else batch.update(ref, { status: action === "resolve" ? "resolved" : "unresolved", resolvedAt: action === "resolve" ? now : null });
    });
    await batch.commit();
  }
  return { updated: ids.length };
}

// ── Versions ──────────────────────────────────────────────────────────

async function getVersionsData() {
  const [tracksInfo, usersSnap, buildsSnap] = await Promise.all([
    getPlayTracks().catch((e) => ({ configured: false, error: e.message, tracks: [] })),
    db().collection("users").get(),
    db().collection("builds").orderBy("timestamp", "desc").limit(10).get(),
  ]);
  const cutoff = Date.now() - 30 * DAY;
  const counts = {};
  let active = 0;
  usersSnap.forEach((d) => {
    const u = d.data();
    const last = toDate(u.lastActive);
    if (u.platform !== "android" || !last || last.getTime() < cutoff) return;
    active++;
    const v = u.appVersion || "unknown";
    counts[v] = (counts[v] || 0) + 1;
  });
  const cmp = (a, b) => {
    const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0), pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 4; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0);
    return 0;
  };
  const versions = Object.entries(counts).map(([version, users]) => ({ version, users, share: active ? Math.round((users / active) * 1000) / 10 : 0 })).sort((a, b) => cmp(a.version, b.version));
  return {
    tracks: tracksInfo.tracks || [],
    playConfigured: tracksInfo.configured !== false,
    androidActive30d: active,
    versions,
    builds: buildsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
  };
}

// ── Promotion: invite contacts ────────────────────────────────────────

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const GROUPS = ["Family", "Friend", "Colleague", "Other"];
const STATUSES = ["new", "invited", "installed", "joined", "web", "declined"];
const randomCode = () => Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");

function normalizePhone(raw, countryCode) {
  let digits = String(raw || "").replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits.slice(1).replace(/\D/g, "");
  digits = digits.replace(/\D/g, "");
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length <= 10) return `${countryCode}${digits}`;
  return digits;
}

/**
 * Marks contacts whose invite code is on a user profile. Android sign-in → "joined" (installed
 * app); otherwise "web". An account older than the invite is flagged existingUser. Statuses set
 * by hand are left alone, except "new", "invited" and "installed".
 */
async function syncJoined(list) {
  const checkable = list.filter((c) => c.statusSource === "auto" || c.status === "new" || c.status === "invited" || c.status === "installed");
  const found = {};
  const codes = checkable.map((c) => c.code);
  for (let i = 0; i < codes.length; i += 30) {
    const chunk = codes.slice(i, i + 30);
    const snap = await db().collection("users").where("referral.code", "in", chunk).get();
    snap.forEach((u) => {
      const d = u.data();
      found[d.referral.code] = { uid: u.id, platform: d.referral.platform || d.platform || "web", at: iso(d.referral.capturedAt) || new Date().toISOString(), accountCreated: iso(d.firstSignUpDate || d.createdAt) };
    });
  }
  let newlyJoined = 0;
  const writes = [];
  const next = list.map((c) => {
    const hit = found[c.code];
    if (!hit || !checkable.includes(c)) return c;
    const status = hit.platform === "android" ? "joined" : "web";
    const since = c.invitedAt || c.createdAt;
    const existingUser = !!(hit.accountCreated && since && hit.accountCreated < since);
    const patch = { status, statusSource: "auto", joinedAt: hit.at, joinedUserId: hit.uid, joinedPlatform: hit.platform, existingUser };
    if (!Object.keys(patch).some((k) => c[k] !== patch[k])) return c;
    if (c.status !== status) newlyJoined++;
    writes.push(db().collection("promo_contacts").doc(c.code).set(patch, { merge: true }));
    return { ...c, ...patch };
  });
  await Promise.all(writes);
  return { contacts: next, newlyJoined };
}

/**
 * Called by the Android app on its first start when it was installed from an invite link
 * (no sign-in yet). Records the install once; a contact still at "new" or "invited" moves to
 * "installed". Sign-in later moves it on to "joined" via syncJoined. Unknown codes are ignored.
 */
async function markInstalled(rawCode) {
  const code = String(rawCode || "").toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return false;
  const ref = db().collection("promo_contacts").doc(code);
  return db().runTransaction(async (t) => {
    const snap = await t.get(ref);
    if (!snap.exists) return false;
    const c = snap.data();
    if (c.installedAt) return false;
    const patch = { installedAt: new Date().toISOString() };
    if (c.status === "new" || c.status === "invited") Object.assign(patch, { status: "installed", statusSource: "auto" });
    t.update(ref, patch);
    return true;
  });
}

async function listPromo({ sync = true } = {}) {
  const [snap, cfg] = await Promise.all([
    db().collection("promo_contacts").get(),
    db().collection("admin_config").doc("promotion").get(),
  ]);
  let contacts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  let newlyJoined = 0;
  if (sync && contacts.length) ({ contacts, newlyJoined } = await syncJoined(contacts));
  const c = cfg.exists ? cfg.data() : {};
  return { contacts, newlyJoined, config: { inviteTemplate: c.inviteTemplate || null, countryCode: c.countryCode || "91" } };
}

async function addContacts(entries, countryCode = "91") {
  if (!Array.isArray(entries) || !entries.length || entries.length > 200) throw httpError(400, "Add 1–200 people at a time.");
  const cc = String(countryCode || "91").replace(/\D/g, "").slice(0, 4) || "91";
  const existing = (await db().collection("promo_contacts").get()).docs.map((d) => d.data());
  const phones = new Set(existing.map((c) => c.phone));
  const codes = new Set(existing.map((c) => c.code));
  const added = [];
  const failed = [];
  for (const e of entries) {
    const name = String(e?.name || "").trim().slice(0, 60);
    const phone = normalizePhone(e?.phone, cc);
    if (!name) { failed.push({ entry: e, reason: "Missing name" }); continue; }
    if (phone.length < 8 || phone.length > 15) { failed.push({ entry: e, reason: "Not a WhatsApp number" }); continue; }
    if (phones.has(phone)) { failed.push({ entry: e, reason: "Already in the list" }); continue; }
    let code = randomCode();
    for (let i = 0; i < 10 && codes.has(code); i++) code = randomCode();
    if (codes.has(code)) { failed.push({ entry: e, reason: "Could not create a code" }); continue; }
    const record = { code, name, phone, group: GROUPS.includes(e.group) ? e.group : "Friend", note: String(e.note || "").trim().slice(0, 120), status: "new", statusSource: "manual", invitesSent: 0, createdAt: new Date().toISOString() };
    await db().collection("promo_contacts").doc(code).create(record);
    phones.add(phone); codes.add(code);
    added.push({ id: code, ...record });
  }
  return { added, failed };
}

/** Allowed changes: status (by hand), note, group, or "invite sent" */
async function updateContact(code, change) {
  if (!code || typeof code !== "string") throw httpError(400, "code is required.");
  const ref = db().collection("promo_contacts").doc(code);
  const snap = await ref.get();
  if (!snap.exists) throw httpError(404, "Contact not found.");
  const c = snap.data();
  const patch = {};
  if (change.inviteSent) {
    const now = new Date().toISOString();
    patch.invitesSent = (c.invitesSent || 0) + 1;
    patch.lastInvitedAt = now;
    if (c.status === "new") { patch.status = "invited"; patch.statusSource = "manual"; patch.invitedAt = now; }
  }
  if (change.status !== undefined) {
    if (!STATUSES.includes(change.status)) throw httpError(400, "Unknown status.");
    patch.status = change.status;
    patch.statusSource = "manual";
    if (change.status === "invited" && !c.invitedAt) patch.invitedAt = new Date().toISOString();
  }
  if (change.note !== undefined) patch.note = String(change.note).trim().slice(0, 120);
  if (change.group !== undefined && GROUPS.includes(change.group)) patch.group = change.group;
  if (!Object.keys(patch).length) throw httpError(400, "Nothing to change.");
  await ref.update(patch);
  return { id: code, ...c, ...patch };
}

async function deleteContact(code) {
  if (!code || typeof code !== "string") throw httpError(400, "code is required.");
  await db().collection("promo_contacts").doc(code).delete();
  return { deleted: code };
}

async function savePromoConfig({ inviteTemplate, countryCode }) {
  const t = String(inviteTemplate || "");
  if (!t.includes("{link}")) throw httpError(400, "The message must include {link}.");
  if (t.length > 1500) throw httpError(400, "The message is too long.");
  const cc = String(countryCode || "91").replace(/\D/g, "").slice(0, 4) || "91";
  await db().collection("admin_config").doc("promotion").set({ inviteTemplate: t, countryCode: cc, updatedAt: new Date().toISOString() }, { merge: true });
  return { inviteTemplate: t, countryCode: cc };
}

module.exports = {
  getUserDetail, listErrors, updateErrors, getVersionsData,
  listPromo, addContacts, updateContact, deleteContact, savePromoConfig, markInstalled,
};
