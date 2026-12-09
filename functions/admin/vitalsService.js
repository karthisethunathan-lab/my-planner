const { google } = require("googleapis");

/**
 * Reads Android vitals (crash rate and ANR rate) from the Play Developer Reporting API.
 * Uses the same service account as the rest of the Play integration.
 */

const REPORTING_SCOPE = "https://www.googleapis.com/auth/playdeveloperreporting";

function getReportingClient(credentials) {
  const auth = new google.auth.GoogleAuth({ credentials, scopes: [REPORTING_SCOPE] });
  return google.playdeveloperreporting({ version: "v1beta1", auth });
}

// Reporting API dates are civil dates ({year, month, day}) in the metric set's time zone.
function shiftCivilDate(dt, days) {
  const d = new Date(Date.UTC(dt.year, dt.month - 1, dt.day));
  d.setUTCDate(d.getUTCDate() + days);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

function civilToIso(dt) {
  return `${dt.year}-${String(dt.month).padStart(2, "0")}-${String(dt.day).padStart(2, "0")}`;
}

function metricValue(row, metric) {
  const m = (row.metrics || []).find(x => x.metric === metric);
  const v = m?.decimalValue?.value;
  return v === undefined ? null : Number(v);
}

/**
 * Queries one vitals metric set for the last `days` days with DAILY aggregation.
 * Returns { daily: [{date, rate, users}], rate28d } with rates as percentages.
 */
async function queryDailyRate(reporting, metricSetName, rateMetric, days, api) {
  const meta = await api.get({ name: metricSetName });
  const freshness = (meta.data.freshnessInfo?.freshnesses || []).find(f => f.aggregationPeriod === "DAILY");
  if (!freshness?.latestEndTime) return { daily: [], rate28d: null };

  const tz = freshness.latestEndTime.timeZone;
  const endDate = { year: freshness.latestEndTime.year, month: freshness.latestEndTime.month, day: freshness.latestEndTime.day };
  const startDate = shiftCivilDate(endDate, -days);

  const res = await api.query({
    name: metricSetName,
    requestBody: {
      timelineSpec: {
        aggregationPeriod: "DAILY",
        startTime: { ...startDate, timeZone: tz },
        endTime: { ...endDate, timeZone: tz }
      },
      metrics: [rateMetric, "distinctUsers"],
      pageSize: days + 5
    }
  });

  const rows = res.data.rows || [];
  const daily = rows.map(row => {
    const rate = metricValue(row, rateMetric);
    return {
      date: civilToIso(row.startTime),
      rate: rate === null ? null : Number((rate * 100).toFixed(3)),
      users: metricValue(row, "distinctUsers") || 0
    };
  }).sort((a, b) => a.date.localeCompare(b.date));

  // User-weighted average over the window (days with no users don't skew it).
  let weighted = 0;
  let totalUsers = 0;
  daily.forEach(d => {
    if (d.rate !== null && d.users > 0) {
      weighted += d.rate * d.users;
      totalUsers += d.users;
    }
  });
  const rate28d = totalUsers > 0 ? Number((weighted / totalUsers).toFixed(3)) : null;
  return { daily, rate28d };
}

/**
 * Fetches crash and ANR rates for the last 28 days.
 * Never throws: returns { available: false, error } when the API is unreachable.
 */
async function getVitals(credentials, packageName, days = 28) {
  try {
    const reporting = getReportingClient(credentials);
    const app = `apps/${packageName}`;
    const [crash, anr] = await Promise.all([
      queryDailyRate(reporting, `${app}/crashRateMetricSet`, "userPerceivedCrashRate", days, reporting.vitals.crashrate),
      queryDailyRate(reporting, `${app}/anrRateMetricSet`, "userPerceivedAnrRate", days, reporting.vitals.anrrate)
    ]);

    const byDate = {};
    crash.daily.forEach(d => { byDate[d.date] = { date: d.date, crashRate: d.rate, anrRate: null, users: d.users }; });
    anr.daily.forEach(d => {
      byDate[d.date] = byDate[d.date] || { date: d.date, crashRate: null, anrRate: null, users: d.users };
      byDate[d.date].anrRate = d.rate;
    });

    return {
      available: true,
      crashRatePercent: crash.rate28d,
      anrRatePercent: anr.rate28d,
      daily: Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date))
    };
  } catch (err) {
    console.warn("Play vitals unavailable:", err.response?.data?.error?.message || err.message);
    return { available: false, error: err.response?.data?.error?.message || err.message, daily: [] };
  }
}

module.exports = { getVitals };
