const admin = require("firebase-admin");
const zlib = require("zlib");
const { google } = require("googleapis");

/**
 * Imports money figures from other services into admin_summary/finance_imports, so the
 * Revenue page reads them instantly. Run nightly and from the dashboard's "Sync now".
 *
 * - Google Play: monthly earnings reports (exact charges, Google fees, refunds, tax) from
 *   the Play Console Cloud Storage bucket. Needs "View financial data" for the service account.
 * - Google Cloud: monthly cost from the Cloud Billing export to BigQuery.
 * - Meta (Instagram & Facebook) ads: spend per campaign per month from the Marketing API.
 *
 * Each source is optional; a source that is not set up is skipped, and a failure in one
 * source never stops the others.
 */

const db = () => admin.firestore();
const importsRef = () => db().collection("admin_summary").doc("finance_imports");

const httpError = (status, message) => Object.assign(new Error(message), { statusCode: status });
const round2 = (n) => Math.round(n * 100) / 100;
const cleanTag = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);

// ── Small helpers: a zip reader (Play reports are single-file zips) and a CSV parser ──

/** Returns the first file in a zip archive as a Buffer. */
function unzipFirst(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("not a zip file");
  const cd = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt32LE(cd) !== 0x02014b50) throw new Error("bad zip directory");
  const method = buf.readUInt16LE(cd + 10);
  const compSize = buf.readUInt32LE(cd + 20);
  const local = buf.readUInt32LE(cd + 42);
  if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error("bad zip entry");
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + compSize);
  if (method === 0) return Buffer.from(data);
  if (method === 8) return zlib.inflateRawSync(data);
  throw new Error(`unsupported zip method ${method}`);
}

/** Parses CSV text (quoted fields, commas and newlines inside quotes) into row objects. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === "\"") {
        if (s[i + 1] === "\"") { field += "\""; i++; } else quoted = false;
      } else field += c;
    } else if (c === "\"") quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); if (row.some((x) => x !== "")) rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

const num = (v) => {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
};

/** Sums one Play earnings report into charges, Google fees, refunds and tax (merchant currency). */
function summarizeEarnings(rows) {
  const out = { charges: 0, fees: 0, refunds: 0, tax: 0, other: 0, net: 0, currency: "", transactions: 0 };
  for (const r of rows) {
    const type = String(r["Transaction Type"] || "").toLowerCase();
    const amount = num(r["Amount (Merchant Currency)"]);
    out.currency = out.currency || String(r["Merchant Currency"] || "");
    out.net += amount;
    if (type === "charge") { out.charges += amount; out.transactions++; }
    else if (type.startsWith("google fee")) out.fees += amount;          // negative; refunds of fees positive
    else if (type.includes("refund")) out.refunds += amount;              // charge refund (negative)
    else if (type.startsWith("tax")) out.tax += amount;
    else out.other += amount;
  }
  Object.keys(out).forEach((k) => { if (typeof out[k] === "number") out[k] = round2(out[k]); });
  return out;
}

// ── Sources ──

/** Google Play earnings reports, by month (YYYY-MM). */
async function importPlayEarnings(bucketUri, credentials) {
  const bucket = String(bucketUri || "").replace(/^gs:\/\//, "").replace(/\/+$/, "");
  if (!credentials) throw new Error("The Play service account is not available on the server.");
  const auth = new google.auth.GoogleAuth({ credentials, scopes: ["https://www.googleapis.com/auth/devstorage.read_only"] });
  const storage = google.storage({ version: "v1", auth });
  const list = await storage.objects.list({ bucket, prefix: "earnings/", maxResults: 200 });
  const files = (list.data.items || []).filter((f) => /earnings_(\d{6})/.test(f.name));
  // Newest 24 months only
  const byMonth = new Map();
  files.forEach((f) => {
    const ym = f.name.match(/earnings_(\d{6})/)[1];
    if (!byMonth.has(ym)) byMonth.set(ym, []);
    byMonth.get(ym).push(f);
  });
  const months = [...byMonth.keys()].sort().slice(-24);
  const result = {};
  for (const ym of months) {
    const rows = [];
    for (const f of byMonth.get(ym)) {
      const res = await storage.objects.get({ bucket, object: f.name, alt: "media" }, { responseType: "arraybuffer" });
      let buf = Buffer.from(res.data);
      if (f.name.endsWith(".zip")) buf = unzipFirst(buf);
      rows.push(...parseCsv(buf.toString("utf8")));
    }
    result[`${ym.slice(0, 4)}-${ym.slice(4)}`] = summarizeEarnings(rows);
  }
  return result;
}

/** Google Cloud cost (after credits) by invoice month, from the BigQuery billing export. */
async function importCloudCosts(table) {
  if (!/^[a-z][a-z0-9-]{4,61}[a-z0-9]\.[A-Za-z0-9_]{1,1024}\.[A-Za-z0-9_]{1,1024}$/.test(table)) throw new Error("The billing table name is not valid.");
  const auth = new google.auth.GoogleAuth({ scopes: ["https://www.googleapis.com/auth/bigquery.readonly", "https://www.googleapis.com/auth/cloud-platform.read-only"] });
  const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || (await auth.getProjectId());
  const bq = google.bigquery({ version: "v2", auth });
  const since = new Date(Date.now() - 730 * 86400000).toISOString().slice(0, 7).replace("-", "");
  const query = `SELECT invoice.month AS month, currency,
      SUM(cost) + SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0)) AS total
    FROM \`${table}\`
    WHERE invoice.month >= @since
    GROUP BY month, currency ORDER BY month`;
  const res = await bq.jobs.query({
    projectId,
    requestBody: {
      query, useLegacySql: false, timeoutMs: 30000,
      parameterMode: "NAMED",
      queryParameters: [{ name: "since", parameterType: { type: "STRING" }, parameterValue: { value: since } }],
    },
  });
  if (res.data.jobComplete === false) throw new Error("The billing query took too long. Try Sync again.");
  const out = {};
  (res.data.rows || []).forEach((r) => {
    const [month, currency, total] = r.f.map((x) => x.v);
    if (!month) return;
    const key = `${month.slice(0, 4)}-${month.slice(4, 6)}`;
    const row = out[key] || (out[key] = { total: 0, currency });
    if (currency === row.currency) row.total = round2(row.total + Math.max(0, Number(total) || 0));
  });
  return out;
}

/** Meta ads spend by month and campaign. */
async function importMetaAds(accountId, token) {
  if (!/^act_\d{5,20}$/.test(accountId)) throw new Error("The Meta ad account ID is not valid.");
  const since = new Date(Date.now() - 730 * 86400000).toISOString().slice(0, 10);
  const until = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const params = new URLSearchParams({
    level: "campaign", fields: "campaign_name,spend,account_currency", time_increment: "monthly",
    time_range: JSON.stringify({ since, until }), limit: "500",
  });
  let url = `https://graph.facebook.com/${accountId}/insights?${params}`;
  const out = {};
  for (let page = 0; url && page < 20; page++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.error?.message ? `Meta: ${body.error.message.slice(0, 160)}` : `Meta returned ${res.status}`);
    for (const r of body.data || []) {
      const month = String(r.date_start || "").slice(0, 7);
      if (!month) continue;
      const row = out[month] || (out[month] = { total: 0, currency: r.account_currency || "", campaigns: {} });
      const spend = Number(r.spend) || 0;
      row.total = round2(row.total + spend);
      const tag = cleanTag(r.campaign_name) || "untagged";
      row.campaigns[tag] = round2((row.campaigns[tag] || 0) + spend);
    }
    url = body.paging?.next || null;
  }
  return out;
}

// ── Orchestration ──

async function getImports() {
  const snap = await importsRef().get();
  return snap.exists ? snap.data() : {};
}

/** Runs every source that is set up; stores results and a status per source. */
async function syncImports(settings, secrets, credentials) {
  const prev = await getImports();
  const now = new Date().toISOString();
  const next = { updatedAt: now, status: {} };
  const run = async (name, enabled, fn) => {
    if (!enabled) { next.status[name] = { state: "off" }; return; }
    try {
      next[name] = await fn();
      next.status[name] = { state: "ok", at: now, months: Object.keys(next[name]).length };
    } catch (err) {
      const msg = String(err?.response?.data?.error?.message || err?.errors?.[0]?.message || err.message || err).slice(0, 220);
      console.error(`finance import ${name}:`, msg);
      if (prev[name]) next[name] = prev[name];
      next.status[name] = { state: "error", at: now, message: msg, lastOk: prev.status?.[name]?.state === "ok" ? prev.status[name].at : prev.status?.[name]?.lastOk || null };
    }
  };
  await Promise.all([
    run("play", !!settings.playReportsBucket, () => importPlayEarnings(settings.playReportsBucket, credentials)),
    run("cloud", !!settings.billingTable, () => importCloudCosts(settings.billingTable)),
    run("meta", !!(settings.metaAdAccountId && secrets.metaToken), () => importMetaAds(settings.metaAdAccountId, secrets.metaToken)),
  ]);
  await importsRef().set(next);
  return next;
}

module.exports = { unzipFirst, parseCsv, summarizeEarnings, getImports, syncImports, httpError };
