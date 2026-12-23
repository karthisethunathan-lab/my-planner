const admin = require("firebase-admin");
const Razorpay = require("razorpay");

/**
 * Money for the admin Revenue page: expenses the admin enters, money received
 * (Razorpay exactly from its API, Google Play estimated), and profit per month.
 *
 * Expenses live in admin_expenses. Firestore rules give clients no access to it;
 * only this service (through the admin API) reads and writes it.
 */

const imports = require("./financeImports");

const db = () => admin.firestore();
const COLLECTION = "admin_expenses";
// Settings (no secrets) in admin_config/finance; the Meta token alone in admin_secrets/finance.
// Firestore rules give clients no access to either; the token is never sent back to a browser.
const settingsRef = () => db().collection("admin_config").doc("finance");
const secretsRef = () => db().collection("admin_secrets").doc("finance");
const DEFAULT_SETTINGS = { monthlySpendLimitInr: 0, gstRegistered: false, incomeTaxPct: 0, playReportsBucket: "", billingTable: "", metaAdAccountId: "" };

// Google Play's service fee on the first $1M a year. Its local prices also vary by
// country, so Play figures are estimates; Razorpay figures come from Razorpay itself.
const PLAY_FEE_PCT = 15;
const SUB_PRICE_INR = { monthly: 19, yearly: 129 };
const LANDING_SALE_INR = 299; // sales counted before 23 Dec 2026, when the plan wasn't recorded, were all counted as Lifetime

const CATEGORIES = [
  { id: "ads_meta", label: "Ads · Instagram & Facebook", group: "Marketing" },
  { id: "ads_google", label: "Ads · YouTube & Google", group: "Marketing" },
  { id: "promo_other", label: "Influencers & other promotion", group: "Marketing" },
  { id: "cloud", label: "Firebase & Google Cloud", group: "Tech" },
  { id: "apis", label: "APIs & services", group: "Tech" },
  { id: "domain", label: "Domain & email", group: "Tech" },
  { id: "stores", label: "Store accounts (Play, Apple)", group: "Tech" },
  { id: "tools", label: "Software & AI tools", group: "Tech" },
  { id: "design", label: "Design, video & content", group: "Other" },
  { id: "devices", label: "Test phones & hardware", group: "Other" },
  { id: "legal", label: "Accounting, legal & GST filing", group: "Other" },
  { id: "other", label: "Other", group: "Other" },
];
const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));
const AD_CATEGORIES = new Set(["ads_meta", "ads_google", "promo_other"]);
const REPEATS = new Set(["none", "monthly", "yearly"]);

const httpError = (status, message) => Object.assign(new Error(message), { statusCode: status });
const istNow = () => new Date(Date.now() + 5.5 * 3600 * 1000);
const monthOf = (d) => d.toISOString().slice(0, 7);
const istMonthOf = (ms) => new Date(ms + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
// eslint-disable-next-line no-control-regex -- strips control characters from free text
const cleanText = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const cleanTag = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
const round2 = (n) => Math.round(n * 100) / 100;

/** Last n months as YYYY-MM, oldest first, ending with the current IST month. */
function lastMonths(n) {
  const now = istNow();
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    out.push(monthOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));
  }
  return out;
}

function addMonths(month, k) {
  const [y, m] = month.split("-").map(Number);
  return monthOf(new Date(Date.UTC(y, m - 1 + k, 1)));
}

/** Checks and cleans an expense sent from the dashboard. */
function validateExpense(input) {
  const e = input || {};
  const date = String(e.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw httpError(400, "Pick a valid date.");
  if (date < "2020-01-01" || date > monthOf(istNow()).slice(0, 4) + "-12-31") throw httpError(400, "The date is out of range.");
  const category = String(e.category || "");
  if (!CATEGORY_IDS.has(category)) throw httpError(400, "Pick a category.");
  const amountInr = round2(Number(e.amountInr));
  if (!Number.isFinite(amountInr) || amountInr <= 0 || amountInr > 10000000) throw httpError(400, "Enter an amount between ₹0.01 and ₹1,00,00,000.");
  const repeat = REPEATS.has(e.repeat) ? e.repeat : "none";
  let until = "";
  if (repeat !== "none" && e.until) {
    until = String(e.until);
    if (!/^\d{4}-\d{2}$/.test(until)) throw httpError(400, "The end month is not valid.");
    if (until < date.slice(0, 7)) throw httpError(400, "The end month is before the start date.");
  }
  return {
    date, category, amountInr, repeat, until,
    note: cleanText(e.note, 200),
    vendor: cleanText(e.vendor, 80),
    campaign: AD_CATEGORIES.has(category) ? cleanTag(e.campaign) : "",
  };
}

async function getSettings() {
  const [s, sec] = await Promise.all([settingsRef().get(), secretsRef().get()]);
  const settings = { ...DEFAULT_SETTINGS, ...(s.exists ? s.data() : {}) };
  const token = sec.exists ? String(sec.data().metaToken || "") : "";
  return { settings, secrets: { metaToken: token } };
}

/** Settings as the dashboard sees them: never the token itself, only whether one is saved. */
async function getPublicSettings() {
  const { settings, secrets } = await getSettings();
  const { updatedAt, ...rest } = settings;
  return { ...rest, updatedAt: updatedAt || null, metaTokenSaved: !!secrets.metaToken, metaTokenEnd: secrets.metaToken ? secrets.metaToken.slice(-4) : "" };
}

async function saveSettings(input) {
  const e = input || {};
  const limit = Math.round(Number(e.monthlySpendLimitInr) || 0);
  if (limit < 0 || limit > 10000000) throw httpError(400, "The spending limit must be between ₹0 and ₹1,00,00,000.");
  const taxPct = Number(e.incomeTaxPct) || 0;
  if (taxPct < 0 || taxPct > 50) throw httpError(400, "The income tax share must be between 0% and 50%.");
  const bucket = String(e.playReportsBucket || "").trim().replace(/\/+$/, "");
  if (bucket && !/^gs:\/\/pubsite_prod_[a-z0-9_]{6,80}$/.test(bucket)) throw httpError(400, "Paste the Cloud Storage URI from Play Console → Download reports, e.g. gs://pubsite_prod_1234567890.");
  const table = String(e.billingTable || "").trim().replace(/`/g, "");
  if (table && !/^[a-z][a-z0-9-]{4,61}[a-z0-9]\.[A-Za-z0-9_]{1,200}\.[A-Za-z0-9_]{1,200}$/.test(table)) throw httpError(400, "The billing table should look like project-id.dataset.gcp_billing_export_v1_XXXXXX.");
  let account = String(e.metaAdAccountId || "").trim();
  if (/^\d{5,20}$/.test(account)) account = `act_${account}`;
  if (account && !/^act_\d{5,20}$/.test(account)) throw httpError(400, "The Meta ad account ID is the number in Ads Manager, e.g. act_1234567890.");
  const clean = {
    monthlySpendLimitInr: limit, gstRegistered: e.gstRegistered === true, incomeTaxPct: Math.round(taxPct * 10) / 10,
    playReportsBucket: bucket, billingTable: table, metaAdAccountId: account, updatedAt: new Date().toISOString(),
  };
  // Token: a new value replaces it, metaToken === "" removes it, anything else keeps it.
  // Checked before anything is written, so a bad token saves nothing.
  const token = typeof e.metaToken === "string" ? e.metaToken.trim() : null;
  if (token && !/^[A-Za-z0-9_|.-]{30,600}$/.test(token)) throw httpError(400, "That does not look like a Meta access token.");
  await settingsRef().set(clean);
  if (token === "") await secretsRef().set({ metaToken: "" }, { merge: true });
  else if (token) await secretsRef().set({ metaToken: token, savedAt: new Date().toISOString() }, { merge: true });
  return getPublicSettings();
}

async function syncNow() {
  const { settings, secrets } = await getSettings();
  const credentials = require("./playService").getPlayCredentials();
  const res = await imports.syncImports(settings, secrets, credentials);
  return { status: res.status, updatedAt: res.updatedAt };
}

async function listExpenses() {
  const snap = await db().collection(COLLECTION).orderBy("date", "desc").limit(1000).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function addExpense(input, actorUid) {
  const data = validateExpense(input);
  const count = (await db().collection(COLLECTION).count().get()).data().count;
  if (count >= 1000) throw httpError(400, "The expense list is full (1,000 entries).");
  const now = new Date().toISOString();
  const ref = await db().collection(COLLECTION).add({ ...data, createdAt: now, updatedAt: now, createdBy: actorUid });
  return { id: ref.id, ...data };
}

async function updateExpense(id, input) {
  const docId = String(id || "");
  if (!/^[A-Za-z0-9]{1,40}$/.test(docId)) throw httpError(400, "Unknown expense.");
  const ref = db().collection(COLLECTION).doc(docId);
  const snap = await ref.get();
  if (!snap.exists) throw httpError(404, "That expense no longer exists.");
  const data = validateExpense(input);
  await ref.set({ ...data, updatedAt: new Date().toISOString() }, { merge: true });
  return { id: docId, ...snap.data(), ...data };
}

async function deleteExpense(id) {
  const docId = String(id || "");
  if (!/^[A-Za-z0-9]{1,40}$/.test(docId)) throw httpError(400, "Unknown expense.");
  const ref = db().collection(COLLECTION).doc(docId);
  const snap = await ref.get();
  if (!snap.exists) throw httpError(404, "That expense no longer exists.");
  await ref.delete();
  return { deleted: docId, amountInr: snap.data().amountInr, category: snap.data().category };
}

/** Months (YYYY-MM) in which an expense is charged, up to the current month. */
function chargeMonths(e, current) {
  const start = e.date.slice(0, 7);
  if (e.repeat === "none") return start <= current ? [start] : [];
  const step = e.repeat === "yearly" ? 12 : 1;
  const end = e.until && e.until < current ? e.until : current;
  const out = [];
  for (let m = start; m <= end && out.length < 600; m = addMonths(m, step)) out.push(m);
  return out;
}

// Razorpay results are kept for a few minutes per server instance.
let rzpCache = null;

/** Captured Razorpay payments (website subscriptions + Lifetime) since a month, with fees. */
async function razorpayByMonth(sinceMonth) {
  if (rzpCache && rzpCache.since === sinceMonth && Date.now() - rzpCache.at < 5 * 60 * 1000) return rzpCache.data;
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) throw new Error("Razorpay is not configured on the server.");
  const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret });
  const from = Math.floor((Date.parse(`${sinceMonth}-01T00:00:00+05:30`)) / 1000);
  const to = Math.floor(Date.now() / 1000);
  const byMonth = {};
  let otherCurrency = 0;
  for (let skip = 0, page = 0; page < 50; page++, skip += 100) {
    const res = await rzp.payments.all({ from, to, count: 100, skip });
    const items = res.items || [];
    for (const p of items) {
      if (p.status !== "captured" && p.status !== "refunded") continue;
      if (p.currency !== "INR") { otherCurrency++; continue; }
      const m = istMonthOf(p.created_at * 1000);
      const row = byMonth[m] || (byMonth[m] = { gross: 0, fees: 0, refunds: 0, count: 0 });
      row.gross += p.amount / 100;
      row.fees += (p.fee || 0) / 100;
      row.refunds += (p.amount_refunded || 0) / 100;
      row.count++;
    }
    if (items.length < 100) break;
  }
  const data = { byMonth, otherCurrency };
  rzpCache = { since: sinceMonth, at: Date.now(), data };
  return data;
}

const toDate = (v) => {
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate();
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Google Play money by month, estimated at Indian list prices. */
async function playByMonth(sinceMonth, current, allUsers) {
  const byMonth = {};
  const bump = (m, inr, field = "gross") => {
    if (m < sinceMonth || m > current) return;
    const row = byMonth[m] || (byMonth[m] = { gross: 0, refunds: 0, count: 0 });
    row[field] += inr;
    if (field === "gross") row.count++;
  };

  // Lifetime bought through Google Play
  const sales = await db().collection("lifetime_sales").where("via", "==", "google_play").get();
  sales.docs.forEach((d) => {
    const s = d.data();
    const at = toDate(s.at);
    if (!at) return;
    bump(istMonthOf(at.getTime()), Number(s.priceInr) || 0);
    if (s.refunded) bump(istMonthOf(at.getTime()), Number(s.priceInr) || 0, "refunds");
  });

  // Monthly and Yearly subscriptions through Google Play: one charge per period from activation
  // until cancellation or refund (Lifetime buyers keep their earlier subscription charges).
  const nowMs = Date.now();
  allUsers.filter((u) => u.paymentProvider === "google_play").forEach((u) => {
    let plan = String(u.premiumPlanTier || "").toLowerCase();
    if (plan === "lifetime") plan = String(u.lifetime?.previousPlan || "").split(":")[0];
    if (!SUB_PRICE_INR[plan]) return;
    const start = toDate(u.premiumActivationDate);
    if (!start) return;
    const lifetimeAt = toDate(u.lifetime?.purchasedAt);
    const endDates = [toDate(u.premiumCancelledDate), toDate(u.refundProcessedDate), lifetimeAt, new Date(nowMs)].filter(Boolean);
    const end = Math.min(...endDates.map((x) => x.getTime()));
    const stepMonths = plan === "yearly" ? 12 : 1;
    for (let k = 0; k < 600; k++) {
      const t = new Date(start.getTime());
      t.setUTCMonth(t.getUTCMonth() + k * stepMonths);
      if (t.getTime() > end) break;
      bump(istMonthOf(t.getTime()), SUB_PRICE_INR[plan]);
    }
    if (u.refundProcessedDate) {
      const r = toDate(u.refundProcessedDate);
      if (r) bump(istMonthOf(r.getTime()), SUB_PRICE_INR[plan], "refunds");
    }
  });
  return byMonth;
}

/** Ad spend per campaign against /premium sales from that campaign (all time). */
async function campaignReturns(expenses, current, meta, users) {
  const spend = new Map();
  for (const e of expenses) {
    if (!AD_CATEGORIES.has(e.category) || !e.campaign) continue;
    const total = chargeMonths(e, current).length * e.amountInr;
    spend.set(e.campaign, (spend.get(e.campaign) || 0) + total);
  }
  const imported = new Set();
  Object.values(meta || {}).forEach((m) => Object.entries(m.campaigns || {}).forEach(([tag, v]) => {
    spend.set(tag, (spend.get(tag) || 0) + v);
    imported.add(tag);
  }));
  if (!spend.size) return [];
  // Installs and paying users from the app's install referrer (utm_campaign)
  const people = new Map();
  for (const u of users) {
    const tag = cleanTag(u.referral?.campaign);
    if (!tag || !spend.has(tag)) continue;
    const row = people.get(tag) || { installs: 0, payers: 0 };
    row.installs++;
    const paid = (u.premiumActivationDate || u.lifetime?.purchasedAt) && u.paymentProvider !== "manual";
    if (paid) row.payers++;
    people.set(tag, row);
  }
  const funnel = new Map();
  const snap = await db().collection("landing_stats").get();
  snap.docs.forEach((d) => {
    Object.entries(d.data()).forEach(([key, counts]) => {
      const campaign = key.split("__")[1] || "";
      if (!spend.has(campaign)) return;
      const row = funnel.get(campaign) || { view: 0, paid: 0, salesInr: 0 };
      row.view += Number(counts?.view || 0);
      const paid = Number(counts?.paid || 0);
      const monthly = Number(counts?.paid_monthly || 0);
      const yearly = Number(counts?.paid_yearly || 0);
      row.paid += paid;
      row.salesInr += monthly * SUB_PRICE_INR.monthly + yearly * SUB_PRICE_INR.yearly + Math.max(0, paid - monthly - yearly) * LANDING_SALE_INR;
      funnel.set(campaign, row);
    });
  });
  return [...spend.entries()].map(([campaign, s]) => {
    const f = funnel.get(campaign) || { view: 0, paid: 0, salesInr: 0 };
    const pp = people.get(campaign) || { installs: 0, payers: 0 };
    const salesInr = f.salesInr;
    const paying = f.paid + pp.payers;
    return {
      campaign, spendInr: round2(s), fromMeta: imported.has(campaign), views: f.view, sales: f.paid, salesInr,
      installs: pp.installs, payingUsers: paying,
      costPerInstallInr: pp.installs ? round2(s / pp.installs) : null,
      costPerPayingInr: paying ? round2(s / paying) : null,
      costPerSaleInr: f.paid ? round2(s / f.paid) : null,
      returnPct: s ? Math.round((salesInr / s) * 100) : null,
    };
  }).sort((a, b) => b.spendInr - a.spendInr);
}

const GST_RATE = 18;

/** Indian financial year (April–March) that a YYYY-MM month falls in, e.g. "2026-27". */
function fyOf(month) {
  const [y, m] = month.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Manual expenses plus imported Cloud and Meta costs for one month, by category. */
function spendForMonth(month, expenses, imp) {
  const byCategory = {};
  const imported = {};
  for (const e of expenses) {
    if (!chargeMonths(e, month).includes(month)) continue;
    byCategory[e.category] = (byCategory[e.category] || 0) + e.amountInr;
  }
  const cloud = imp.cloud?.[month];
  if (cloud && cloud.currency === "INR" && cloud.total > 0) {
    byCategory.cloud = (byCategory.cloud || 0) + cloud.total;
    imported.cloud = cloud.total;
  }
  const meta = imp.meta?.[month];
  if (meta && meta.currency === "INR" && meta.total > 0) {
    byCategory.ads_meta = (byCategory.ads_meta || 0) + meta.total;
    imported.ads_meta = meta.total;
  }
  const total = Object.values(byCategory).reduce((a, b) => a + b, 0);
  return { total, byCategory, imported };
}

/** Everything the Money section of the Revenue page shows. */
async function getFinance(monthCount = 12) {
  const n = Math.min(24, Math.max(3, Number(monthCount) || 12));
  const current = lastMonths(1)[0];
  const fyStartMonth = `${fyOf(current).slice(0, 4)}-04`;
  // Load enough months for both the chosen period and the current financial year.
  let span = n;
  while (lastMonths(span)[0] > fyStartMonth) span++;
  const allMonths = lastMonths(span);
  const since = allMonths[0];

  const [expenses, usersSnap, imp, { settings, secrets }] = await Promise.all([
    listExpenses(), db().collection("users").get(), imports.getImports(), getSettings(),
  ]);
  const users = usersSnap.docs.map((d) => d.data());
  let rzp = { byMonth: {}, otherCurrency: 0 };
  let razorpayError = "";
  try { rzp = await razorpayByMonth(since); } catch (err) {
    console.error("finance: Razorpay payments could not be read:", err.message || err.error?.description || err);
    razorpayError = "Website payments could not be read from Razorpay just now, so they are left out.";
  }
  const [play, campaigns] = await Promise.all([playByMonth(since, current, users), campaignReturns(expenses, current, imp.meta, users)]);

  const all = allMonths.map((m) => {
    const r = rzp.byMonth[m] || { gross: 0, fees: 0, refunds: 0, count: 0 };
    const report = imp.play?.[m];
    const useReport = !!(report && report.currency === "INR");
    const est = play[m] || { gross: 0, refunds: 0, count: 0 };
    const playGross = useReport ? report.charges : est.gross;
    const playRefunds = useReport ? -report.refunds : est.refunds;
    const playFees = useReport ? -report.fees : (est.gross - est.refunds) * PLAY_FEE_PCT / 100;
    // Tax and any other report lines, so Play money always equals the report's payout
    const playTax = useReport ? -(report.tax + report.other) : 0;
    const gross = r.gross + playGross;
    const refunds = r.refunds + playRefunds;
    const fees = r.fees + playFees + playTax;
    const net = gross - refunds - fees;
    const ex = spendForMonth(m, expenses, imp);
    const profit = net - ex.total;
    const gst = settings.gstRegistered ? Math.max(0, r.gross - r.refunds) * GST_RATE / (100 + GST_RATE) : 0;
    return {
      month: m, fy: fyOf(m),
      razorpayGross: round2(r.gross), razorpayFees: round2(r.fees), razorpayPayments: r.count,
      playGross: round2(playGross), playFees: round2(playFees + playTax), playPayments: useReport ? report.transactions : est.count,
      playSource: useReport ? "report" : "estimate",
      gross: round2(gross), refunds: round2(refunds), fees: round2(fees), net: round2(net),
      expenses: round2(ex.total),
      expensesByCategory: Object.fromEntries(Object.entries(ex.byCategory).map(([k, v]) => [k, round2(v)])),
      importedExpenses: ex.imported,
      profit: round2(profit),
      gstEstimate: round2(gst),
    };
  });
  const rows = all.slice(-n);

  const sum = (list, key) => round2(list.reduce((t, r) => t + r[key], 0));
  const byCategory = {};
  rows.forEach((r) => Object.entries(r.expensesByCategory).forEach(([k, v]) => { byCategory[k] = round2((byCategory[k] || 0) + v); }));

  // Break-even: fixed monthly costs (repeating expenses + average Cloud bill) against recent earnings.
  const complete = all.slice(-4, -1); // last 3 full months
  const avg = (key) => complete.length ? round2(complete.reduce((t, r) => t + r[key], 0) / complete.length) : 0;
  let fixed = 0;
  for (const e of expenses) {
    if (e.repeat === "none" || !chargeMonths({ ...e, repeat: "monthly" }, current).includes(current)) continue;
    fixed += e.repeat === "yearly" ? e.amountInr / 12 : e.amountInr;
  }
  const avgCloudImport = complete.length ? complete.reduce((t, r) => t + (r.importedExpenses.cloud || 0), 0) / complete.length : 0;
  fixed = round2(fixed + avgCloudImport);
  const totalGross = sum(all, "gross");
  const feeRate = totalGross > 0 ? Math.min(0.5, sum(all, "fees") / totalGross) : PLAY_FEE_PCT / 100;
  const netPerSale = round2(LANDING_SALE_INR * (1 - feeRate));
  const avgEarned = avg("net");
  const breakEven = {
    fixedMonthlyInr: fixed,
    avgEarnedInr: avgEarned,
    avgSpentInr: avg("expenses"),
    coveredPct: fixed > 0 ? Math.round((avgEarned / fixed) * 100) : null,
    netPerSaleInr: netPerSale,
    salesNeeded: fixed > 0 ? Math.ceil(fixed / netPerSale) : 0,
    monthsAveraged: complete.length,
  };

  // Tax for the current financial year (estimate to set money aside, not tax advice)
  const fyRows = all.filter((r) => r.fy === fyOf(current));
  const fyProfit = sum(fyRows, "profit");
  const fyGst = sum(fyRows, "gstEstimate");
  const taxable = Math.max(0, fyProfit - fyGst);
  const tax = {
    fy: fyOf(current),
    earnedInr: sum(fyRows, "net"), spentInr: sum(fyRows, "expenses"), profitInr: fyProfit,
    gstInr: fyGst, gstRegistered: settings.gstRegistered,
    incomeTaxPct: settings.incomeTaxPct, incomeTaxInr: round2(taxable * settings.incomeTaxPct / 100),
    websiteSalesInr: round2(fyRows.reduce((t, r) => t + r.razorpayGross, 0)),
  };

  const spendThisMonth = rows[rows.length - 1]?.expenses || 0;
  const publicSettings = { ...settings };
  delete publicSettings.updatedAt;
  return {
    months: rows,
    totals: { gross: sum(rows, "gross"), refunds: sum(rows, "refunds"), fees: sum(rows, "fees"), net: sum(rows, "net"), expenses: sum(rows, "expenses"), profit: sum(rows, "profit"), gst: sum(rows, "gstEstimate") },
    expensesByCategory: byCategory,
    expenses,
    categories: CATEGORIES,
    campaigns,
    breakEven,
    tax,
    spend: { thisMonthInr: spendThisMonth, limitInr: settings.monthlySpendLimitInr, over: settings.monthlySpendLimitInr > 0 && spendThisMonth > settings.monthlySpendLimitInr },
    settings: { ...publicSettings, metaTokenSaved: !!secrets.metaToken, metaTokenEnd: secrets.metaToken ? secrets.metaToken.slice(-4) : "" },
    imports: { status: imp.status || {}, updatedAt: imp.updatedAt || null },
    playFeePct: PLAY_FEE_PCT,
    gstRate: GST_RATE,
    razorpayError,
    razorpayOtherCurrency: rzp.otherCurrency,
  };
}

const inrText = (n) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`;
const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" });

/** Phone alert (once a month) when this month's spending passes the limit. Uses stored data only. */
async function checkSpendLimit() {
  const { settings } = await getSettings();
  const limit = settings.monthlySpendLimitInr;
  if (!limit) return { checked: false };
  const current = lastMonths(1)[0];
  const [expenses, imp] = await Promise.all([listExpenses(), imports.getImports()]);
  const spend = spendForMonth(current, expenses, imp);
  if (spend.total <= limit) return { checked: true, over: false, spend: round2(spend.total) };
  const top = Object.entries(spend.byCategory).sort((a, b) => b[1] - a[1])[0];
  const label = CATEGORIES.find((c) => c.id === top?.[0])?.label || "";
  const sent = await require("./alertService").sendAlert("money", {
    title: "Spending limit passed",
    body: `${monthName(current)}: ${inrText(spend.total)} spent, over your ${inrText(limit)} limit.${label ? ` Most on ${label} (${inrText(top[1])}).` : ""}`,
    key: `spend_${current}`, quietMs: 40 * 86400e3,
  });
  return { checked: true, over: true, spend: round2(spend.total), sent };
}

/** On the 1st of each month (India time): last month's profit, to admins with Money alerts on. */
async function sendMonthlySummary({ force = false, onlyUid = null } = {}) {
  const ist = new Date(Date.now() + 5.5 * 3600e3);
  if (!force && ist.getUTCDate() !== 1) return { sent: 0, skipped: "not the 1st" };
  const f = await getFinance(3);
  const last = f.months[f.months.length - 2];
  const before = f.months[f.months.length - 3];
  if (!last) return { sent: 0 };
  const change = before ? ` (${last.profit >= before.profit ? "up" : "down"} from ${inrText(before.profit)})` : "";
  const sent = await require("./alertService").sendAlert("money", {
    title: `${monthName(last.month)}: ${last.profit < 0 ? "loss" : "profit"} ${inrText(Math.abs(last.profit))}`,
    body: `Earned ${inrText(last.net)}, spent ${inrText(last.expenses)}${change}. ${last.razorpayPayments + last.playPayments} payments.`,
    // A test send uses its own key, so it never blocks the real summary on the 1st.
    key: force ? "summary_test" : `summary_${last.month}`, quietMs: force ? 0 : 40 * 86400e3, onlyUid,
  });
  return { sent };
}

/** Nightly: refresh imports, then the spending alert and (on the 1st) the monthly summary. */
async function nightly() {
  const out = {};
  try { out.sync = (await syncNow()).status; } catch (err) { out.syncError = err.message; }
  try { out.limit = await checkSpendLimit(); } catch (err) { out.limitError = err.message; }
  try { out.summary = await sendMonthlySummary(); } catch (err) { out.summaryError = err.message; }
  return out;
}

module.exports = { CATEGORIES, validateExpense, chargeMonths, listExpenses, addExpense, updateExpense, deleteExpense, getFinance, getPublicSettings, saveSettings, syncNow, checkSpendLimit, sendMonthlySummary, nightly };
