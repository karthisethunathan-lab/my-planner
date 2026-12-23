// Lifetime Premium: one payment, Premium forever.
// Early bird offer ("founding" in code and data): ₹299 (shown against ₹999) for the first 500 buyers or until 31 Jan 2027, then ₹499.
// Yearly subscribers can switch for ₹199 while the early bird offer runs.
// Sold through Razorpay (website, one-time order) and Google Play (one-time products below).
const admin = require("firebase-admin");
const crypto = require("crypto");
const Razorpay = require("razorpay");

const OFFER = {
  foundingInr: 299,
  regularInr: 499,
  upgradeInr: 199,
  wasInr: 999,
  foundingCap: 500,
  foundingEndsAt: "2027-01-31T23:59:59+05:30",
};
const PLAY_SKU = { founding: "lifetime_founding", regular: "lifetime_premium", upgrade: "lifetime_upgrade" };
const KIND_BY_SKU = { lifetime_founding: "founding", lifetime_premium: "regular", lifetime_upgrade: "upgrade" };
const LIST_PRICE = { founding: OFFER.foundingInr, regular: OFFER.regularInr, upgrade: OFFER.upgradeInr };

const isLifetimeSku = (id) => Object.prototype.hasOwnProperty.call(KIND_BY_SKU, String(id || ""));
const db = () => admin.firestore();
const configRef = () => db().collection("admin_config").doc("lifetime");

function httpError(status, message) {
  const err = new Error(message);
  err.statusCode = status;
  return err;
}

function razorpay() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("Razorpay is not configured.");
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

const isLifetime = (u) => u && u.isPremium === true && u.premiumPlanTier === "lifetime";

/** A paying Yearly subscriber (not complimentary, not already cancelling). */
function canUpgrade(u) {
  if (!u || u.isPremium !== true || u.premiumPlanTier !== "yearly") return false;
  const provider = u.paymentProvider || (u.playPurchaseToken ? "google_play" : (u.razorpaySubscriptionId ? "razorpay" : ""));
  return provider === "google_play" || provider === "razorpay";
}

async function getOfferState() {
  const snap = await configRef().get();
  const d = snap.exists ? snap.data() : {};
  const sold = Number(d.foundingSold || 0);
  const cap = Number(d.foundingCap || OFFER.foundingCap);
  const endsAt = d.foundingEndsAt || OFFER.foundingEndsAt;
  const open = sold < cap && Date.now() < Date.parse(endsAt);
  return {
    foundingOpen: open,
    foundingLeft: open ? Math.max(0, cap - sold) : 0,
    foundingEndsAt: endsAt,
    priceInr: open ? OFFER.foundingInr : OFFER.regularInr,
    wasInr: open ? OFFER.wasInr : null,
    upgradeInr: open ? OFFER.upgradeInr : null,
    playSku: open ? PLAY_SKU.founding : PLAY_SKU.regular,
    upgradeSku: open ? PLAY_SKU.upgrade : null,
  };
}

/** What this person is offered (uid may be null for a signed-out visitor). */
async function getOfferFor(uid) {
  const state = await getOfferState();
  let user = null;
  if (uid) {
    const snap = await db().collection("users").doc(uid).get();
    user = snap.exists ? snap.data() : null;
  }
  return {
    ...state,
    hasLifetime: Boolean(isLifetime(user)),
    canUpgrade: Boolean(state.upgradeInr) && canUpgrade(user),
  };
}

/**
 * Gives Lifetime Premium. Safe to call more than once for the same order (app retry, webhook, restore).
 * sale: { via: "razorpay"|"google_play", kind, priceInr, currency, amount, orderId, paymentId?, purchaseToken?, productId? }
 */
async function grantLifetime(uid, sale) {
  if (!uid || !sale || !sale.orderId) throw new Error("grantLifetime needs a uid and an order id.");
  const userRef = db().collection("users").doc(uid);
  const saleRef = db().collection("lifetime_sales").doc(String(sale.orderId).replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 140));
  const nowIso = new Date().toISOString();

  const result = await db().runTransaction(async (tx) => {
    const [userSnap, saleSnap, cfgSnap] = await Promise.all([tx.get(userRef), tx.get(saleRef), tx.get(configRef())]);
    const u = userSnap.exists ? userSnap.data() : {};
    if (saleSnap.exists) {
      if (saleSnap.data().uid !== uid) throw httpError(403, "This purchase is linked to another account.");
      return { already: true, prior: null };
    }

    const prior = {
      wasPremium: u.isPremium === true,
      planTier: u.premiumPlanTier || "",
      provider: u.paymentProvider || (u.playPurchaseToken ? "google_play" : (u.razorpaySubscriptionId ? "razorpay" : "")),
      razorpaySubscriptionId: u.razorpaySubscriptionId || "",
      playPurchaseToken: u.playPurchaseToken || "",
      playProductId: u.playProductId || "",
    };
    const hadSubscription = prior.wasPremium && (prior.planTier === "monthly" || prior.planTier === "yearly")
      && (prior.provider === "razorpay" || prior.provider === "google_play");

    const update = {
      isPremium: true,
      premiumPlanTier: "lifetime",
      subscriptionStatus: "active",
      cancelAtCycleEnd: false,
      paymentProvider: sale.via,
      premiumActivationDate: prior.wasPremium && u.premiumActivationDate ? u.premiumActivationDate : nowIso,
      lifetime: {
        kind: sale.kind,
        priceInr: sale.priceInr ?? null,
        currency: sale.currency || "INR",
        amount: sale.amount ?? null,
        orderId: sale.orderId,
        paymentId: sale.paymentId || "",
        productId: sale.productId || "",
        via: sale.via,
        purchasedAt: nowIso,
        previousPlan: hadSubscription ? `${prior.planTier}:${prior.provider}` : "",
      },
    };
    if (sale.via === "google_play") {
      Object.assign(update, { playPurchaseToken: sale.purchaseToken, playProductId: sale.productId, playOrderId: sale.orderId, playExpiryTime: "" });
    } else {
      update.razorpayPaymentId = sale.paymentId;
    }
    tx.set(userRef, update, { merge: true });
    tx.set(saleRef, {
      uid, kind: sale.kind, priceInr: sale.priceInr ?? null, currency: sale.currency || "INR", amount: sale.amount ?? null,
      via: sale.via, orderId: sale.orderId, paymentId: sale.paymentId || "", productId: sale.productId || "",
      previousPlan: update.lifetime.previousPlan, at: nowIso, refunded: false,
    });
    if (sale.kind === "founding" || sale.kind === "upgrade") {
      const sold = Number((cfgSnap.exists && cfgSnap.data().foundingSold) || 0);
      tx.set(configRef(), { foundingSold: sold + 1, updatedAt: nowIso }, { merge: true });
    }
    return { already: false, prior: hadSubscription ? prior : null };
  });

  // Stop the old subscription so they are not charged again. Failure is reported, never fatal.
  let oldSubscription = "none";
  const prior = result.prior;
  if (prior) {
    try {
      if (prior.provider === "razorpay" && prior.razorpaySubscriptionId) {
        await razorpay().subscriptions.cancel(prior.razorpaySubscriptionId, false);
      } else if (prior.provider === "google_play" && prior.playPurchaseToken && prior.playProductId && !isLifetimeSku(prior.playProductId)) {
        await require("../admin/playService").cancelPlaySubscription(prior.playProductId, prior.playPurchaseToken);
      }
      oldSubscription = "cancelled";
    } catch (err) {
      console.error(`Lifetime ${uid}: could not cancel old ${prior.provider} subscription:`, err.message || err.error?.description || err);
      oldSubscription = "cancel_failed";
    }
    await userRef.set({ lifetime: { oldSubscription } }, { merge: true }).catch(() => {});
  }
  return { already: result.already, oldSubscription, oldProvider: prior ? prior.provider : "" };
}

/** Takes Lifetime away after a refund of the Lifetime payment itself. */
async function revokeLifetime(uid, reason) {
  const userRef = db().collection("users").doc(uid);
  const snap = await userRef.get();
  const u = snap.exists ? snap.data() : {};
  if (u.premiumPlanTier !== "lifetime") return false;
  const nowIso = new Date().toISOString();
  await userRef.set({
    isPremium: false, premiumPlanTier: "", subscriptionStatus: reason || "refunded", cancelAtCycleEnd: false,
    refundProcessedDate: nowIso, premiumCancelledDate: nowIso,
  }, { merge: true });
  if (u.lifetime && u.lifetime.orderId) {
    const saleId = String(u.lifetime.orderId).replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 140);
    await db().collection("lifetime_sales").doc(saleId).set({ refunded: true, refundedAt: nowIso }, { merge: true }).catch(() => {});
  }
  return true;
}

// ── Razorpay (website) ──

async function createRazorpayOrder(uid, kind) {
  const snap = await db().collection("users").doc(uid).get();
  const user = snap.exists ? snap.data() : {};
  if (isLifetime(user)) throw httpError(409, "You already have Lifetime Premium.");
  const state = await getOfferState();
  let priceInr;
  let saleKind;
  if (kind === "upgrade") {
    if (!state.upgradeInr) throw httpError(410, "The Yearly-to-Lifetime offer has ended.");
    if (!canUpgrade(user)) throw httpError(403, "The upgrade price is for current Yearly subscribers.");
    priceInr = state.upgradeInr;
    saleKind = "upgrade";
  } else {
    priceInr = state.priceInr;
    saleKind = state.foundingOpen ? "founding" : "regular";
  }
  const order = await razorpay().orders.create({
    amount: priceInr * 100,
    currency: "INR",
    receipt: `lt_${uid.slice(0, 12)}_${Date.now()}`.slice(0, 40),
    notes: { firebase_user_uid: uid, product: "lifetime", kind: saleKind, price_inr: String(priceInr) },
  });
  return { orderId: order.id, amount: order.amount, currency: order.currency, keyId: process.env.RAZORPAY_KEY_ID, priceInr, kind: saleKind };
}

function signatureOk(orderId, paymentId, signature) {
  if (typeof signature !== "string" || !signature) return false;
  const expected = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");
  const a = Buffer.from(signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Called by the website right after checkout, and by the webhook's order.paid as a backup. */
async function confirmRazorpayPayment(uid, { orderId, paymentId, signature }, { fromWebhook = false } = {}) {
  if (!orderId || !paymentId) throw httpError(400, "Missing order or payment id.");
  if (!fromWebhook && !signatureOk(orderId, paymentId, signature)) throw httpError(400, "Payment signature check failed.");
  const rzp = razorpay();
  const order = await rzp.orders.fetch(orderId);
  const notes = order.notes || {};
  if (notes.product !== "lifetime") throw httpError(400, "This order is not a Lifetime purchase.");
  if (notes.firebase_user_uid !== uid) throw httpError(403, "This payment belongs to another account.");
  let payment = await rzp.payments.fetch(paymentId);
  if (payment.order_id !== orderId) throw httpError(400, "Payment does not match the order.");
  if (payment.status === "authorized") payment = await rzp.payments.capture(paymentId, order.amount, order.currency);
  if (payment.status !== "captured") throw httpError(402, `Payment is ${payment.status}.`);
  return grantLifetime(uid, {
    via: "razorpay", kind: notes.kind || "regular", priceInr: Math.round(order.amount / 100), currency: order.currency,
    amount: order.amount, orderId, paymentId,
  });
}

// ── Google Play (Android app) ──

async function confirmPlayPurchase(uid, productId, purchaseToken) {
  const { verifyPlayProductToken } = require("../admin/playService");
  const v = await verifyPlayProductToken(productId, purchaseToken);
  if (v.obfuscatedExternalAccountId && v.obfuscatedExternalAccountId !== uid) throw httpError(403, "Google Play purchase belongs to a different account.");
  if (v.pending) return { pending: true };
  if (v.cancelled) {
    const snap = await db().collection("users").doc(uid).get();
    if (snap.exists && snap.data().playPurchaseToken === purchaseToken) await revokeLifetime(uid, "refunded");
    throw httpError(403, "This Google Play purchase was cancelled or refunded.");
  }
  const kind = KIND_BY_SKU[productId];
  const granted = await grantLifetime(uid, {
    via: "google_play", kind, priceInr: LIST_PRICE[kind], currency: "INR", orderId: v.orderId || `play_${purchaseToken.slice(-24)}`,
    purchaseToken, productId,
  });
  return { pending: false, ...granted };
}

// ── /premium landing page funnel ──
const LANDING_STEPS = ["view", "signin", "checkout", "paid"];
const LANDING_PLANS = ["monthly", "yearly", "lifetime"];
// Counted next to the funnel: taps on the Play Store link, and which plan was opened / bought
const EXTRA_STEPS = ["play", ...LANDING_PLANS.flatMap((p) => [`checkout_${p}`, `paid_${p}`])];
// The short links in the Instagram and YouTube bios (redirects in firebase.json)
const BIO_LINKS = [
  { id: "instagram", path: "/ig", source: "instagram", campaign: "bio_instagram" },
  { id: "youtube", path: "/yt", source: "youtube", campaign: "bio_youtube" },
];
const cleanTag = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);

/** Adds one to a step for (source, campaign) on today's IST date. */
// Anyone can call /track, so a day holds at most this many source/campaign pairs;
// anything past that is counted under other__overflow.
const MAX_LANDING_KEYS_PER_DAY = 150;

async function trackLanding({ step, source, campaign }) {
  if (!LANDING_STEPS.includes(step) && !EXTRA_STEPS.includes(step)) return;
  let key = `${cleanTag(source) || "direct"}__${cleanTag(campaign) || "none"}`;
  const day = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const ref = db().collection("landing_stats").doc(day);
  const snap = await ref.get();
  const existing = snap.exists ? snap.data() : {};
  if (!(key in existing) && Object.keys(existing).length >= MAX_LANDING_KEYS_PER_DAY) key = "other__overflow";
  await ref.set({ [key]: { [step]: admin.firestore.FieldValue.increment(1) } }, { merge: true });
}

/** What each bio link brought in the last 7 and 30 days: page visits, taps, new accounts and payments. */
async function getBioLinkStats(dayDocs) {
  const since7 = new Date(Date.now() + 5.5 * 3600 * 1000 - 6 * 86400000).toISOString().slice(0, 10);
  const since30 = new Date(Date.now() + 5.5 * 3600 * 1000 - 29 * 86400000).toISOString().slice(0, 10);
  const istDay = (v) => { const t = Date.parse(v || ""); return Number.isFinite(t) ? new Date(t + 5.5 * 3600 * 1000).toISOString().slice(0, 10) : ""; };
  return Promise.all(BIO_LINKS.map(async (link) => {
    const blank = () => ({ view: 0, play: 0, signin: 0, checkout: 0, paid: 0, accounts: 0 });
    const last7 = blank();
    const last30 = blank();
    const key = `${link.source}__${link.campaign}`;
    dayDocs.forEach((d) => {
      const counts = d.data()[key];
      if (!counts) return;
      ["view", "play", "signin", "checkout", "paid"].forEach((s) => {
        const n = Number(counts[s] || 0);
        last30[s] += n;
        if (d.id >= since7) last7[s] += n;
      });
    });
    // Accounts whose first visit or app install came through this link
    const users = await db().collection("users").where("referral.campaign", "==", link.campaign).select("firstSignUpDate", "createdAt").get();
    users.docs.forEach((u) => {
      const day = istDay(u.data().firstSignUpDate || u.data().createdAt);
      if (day >= since30) last30.accounts++;
      if (day >= since7) last7.accounts++;
    });
    return { id: link.id, path: link.path, last7, last30 };
  }));
}

/** Last 30 days, by source and campaign, for the admin Growth page. */
async function getLandingStats() {
  const since = new Date(Date.now() + 5.5 * 3600 * 1000 - 29 * 86400000).toISOString().slice(0, 10);
  const snap = await db().collection("landing_stats").where(admin.firestore.FieldPath.documentId(), ">=", since).get();
  const rows = new Map();
  const total = { view: 0, signin: 0, checkout: 0, paid: 0 };
  const plans = Object.fromEntries(LANDING_PLANS.map((p) => [p, { checkout: 0, paid: 0 }]));
  snap.docs.forEach((d) => {
    Object.entries(d.data()).forEach(([key, counts]) => {
      const [source, campaign] = key.split("__");
      const row = rows.get(key) || { source, campaign, view: 0, signin: 0, checkout: 0, paid: 0 };
      LANDING_STEPS.forEach((s) => { const n = Number(counts?.[s] || 0); row[s] += n; total[s] += n; });
      rows.set(key, row);
      LANDING_PLANS.forEach((p) => {
        plans[p].checkout += Number(counts?.[`checkout_${p}`] || 0);
        plans[p].paid += Number(counts?.[`paid_${p}`] || 0);
      });
    });
  });
  const links = await getBioLinkStats(snap.docs);
  return { since, total, plans, links, rows: [...rows.values()].sort((a, b) => b.view - a.view).slice(0, 50) };
}

/** Lifetime numbers for the admin Revenue page. */
async function getLifetimeStats() {
  const [state, cfg, salesSnap] = await Promise.all([
    getOfferState(),
    configRef().get(),
    db().collection("lifetime_sales").orderBy("at", "desc").limit(500).get(),
  ]);
  const sales = salesSnap.docs.map((d) => d.data());
  const live = sales.filter((s) => !s.refunded);
  const byKind = { founding: 0, regular: 0, upgrade: 0 };
  live.forEach((s) => { if (byKind[s.kind] !== undefined) byKind[s.kind]++; });
  return {
    sold: live.length,
    refunded: sales.length - live.length,
    revenueInr: live.reduce((n, s) => n + (Number(s.priceInr) || 0), 0),
    byKind,
    byVia: { razorpay: live.filter((s) => s.via === "razorpay").length, google_play: live.filter((s) => s.via === "google_play").length },
    founding: {
      open: state.foundingOpen, sold: Number((cfg.exists && cfg.data().foundingSold) || 0),
      cap: Number((cfg.exists && cfg.data().foundingCap) || OFFER.foundingCap), endsAt: state.foundingEndsAt,
    },
    priceNowInr: state.priceInr,
    recent: sales.slice(0, 20).map((s) => ({ uid: s.uid, kind: s.kind, priceInr: s.priceInr, via: s.via, at: s.at, refunded: s.refunded === true, previousPlan: s.previousPlan || "" })),
  };
}

module.exports = {
  OFFER, PLAY_SKU, isLifetimeSku, isLifetime,
  getOfferFor, grantLifetime, revokeLifetime,
  createRazorpayOrder, confirmRazorpayPayment, confirmPlayPurchase, getLifetimeStats,
  trackLanding, getLandingStats,
};
