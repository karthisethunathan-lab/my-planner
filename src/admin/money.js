/** Money helpers for the admin Revenue page: rupee formatting and CSV downloads. */

export const inr = (n, digits = 0) => {
  const v = Number(n) || 0;
  const s = `₹${Math.abs(v).toLocaleString('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: digits })}`;
  return v < 0 ? `−${s}` : s;
};

// ── CSV export (for your accountant) ──

const csvCell = (v) => {
  const s = String(v ?? '');
  // Quote when needed; a leading = + - @ is prefixed so spreadsheets never run it as a formula.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const toCsv = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadMonthlyCsv(data) {
  const head = ['Month', 'Financial year', 'Website received', 'Website fees', 'Google Play received', 'Google Play fees & tax', 'Play figures', 'Refunds', 'Earned (after fees and refunds)', 'Spent', 'Profit', 'GST estimate (website)'];
  const rows = data.months.map((m) => [m.month, m.fy, m.razorpayGross, m.razorpayFees, m.playGross, m.playFees, m.playSource === 'report' ? 'Play report' : 'estimate', m.refunds, m.net, m.expenses, m.profit, m.gstEstimate]);
  const t = data.totals;
  rows.push(['Total', '', '', '', '', '', '', t.refunds, t.net, t.expenses, t.profit, t.gst]);
  download(`monthly-planner-profit-${data.months[0]?.month}-to-${data.months[data.months.length - 1]?.month}.csv`, toCsv([head, ...rows]));
}

export function downloadExpensesCsv(data, catLabel) {
  const head = ['Date', 'Category', 'Amount (INR)', 'Repeats', 'Until', 'Paid to', 'Note', 'Campaign'];
  const rows = data.expenses.map((e) => [e.date, catLabel[e.category] || e.category, e.amountInr, e.repeat, e.until || '', e.vendor || '', e.note || '', e.campaign || '']);
  const imported = [];
  data.months.forEach((m) => Object.entries(m.importedExpenses || {}).forEach(([cat, v]) => imported.push([`${m.month}-01`, `${catLabel[cat] || cat} (imported)`, v, 'none', '', cat === 'cloud' ? 'Google Cloud' : 'Meta', 'Imported automatically', ''])));
  download(`monthly-planner-expenses-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([head, ...rows, ...imported]));
}
