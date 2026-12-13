import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { adminApi } from '../adminApi';
import { CHART } from '../chartTheme';
import ChartTip from './ChartTip';
import { fmtDate } from '../format';
import { BreakEvenTaxCard, MoneySettingsCard } from './MoneyExtras';
import { inr, downloadMonthlyCsv, downloadExpensesCsv } from '../money';
const fmtMonth = (m) => new Date(m + '-01T00:00:00').toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
const todayIst = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const AD_CATEGORIES = new Set(['ads_meta', 'ads_google', 'promo_other']);
const REPEAT_LABEL = { none: 'Once', monthly: 'Every month', yearly: 'Every year' };
const blankForm = () => ({ date: todayIst(), category: 'ads_meta', amountInr: '', repeat: 'none', until: '', vendor: '', note: '', campaign: '' });

/** Money: what came in, what went out and the profit, plus the expense list (Revenue page). */
export default function MoneyCard({ isDarkMode }) {
  const [months, setMonths] = useState(12);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(blankForm);
  const [editingId, setEditingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const theme = isDarkMode ? CHART.dark : CHART.light;

  useEffect(() => {
    let alive = true;
    adminApi.getFinance(months)
      .then((d) => { if (alive) { setData(d); setError(''); } })
      .catch((e) => { if (alive) setError(e.message || 'Could not load the money figures.'); });
    return () => { alive = false; };
  }, [months]);

  const reload = () => adminApi.getFinance(months).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message || 'Could not load the money figures.'));

  const catLabel = useMemo(() => Object.fromEntries((data?.categories || []).map((c) => [c.id, c.label])), [data]);
  const groups = useMemo(() => {
    const g = {};
    (data?.categories || []).forEach((c) => { (g[c.group] = g[c.group] || []).push(c); });
    return g;
  }, [data]);

  if (error && !data) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={reload}>Retry</button></div>;
  if (!data) return <section className="ad-card"><div className="ad-loading">Loading money figures…</div></section>;

  const rows = data.months || [];
  const thisMonth = rows[rows.length - 1] || {};
  const t = data.totals || {};
  const topCat = Object.entries(data.expensesByCategory || {}).sort((a, b) => b[1] - a[1]);
  const tiles = [
    { label: 'Profit this month', value: inr(thisMonth.profit), sub: `${inr(thisMonth.net)} earned − ${inr(thisMonth.expenses)} spent` },
    { label: `Profit · ${rows.length} months`, value: inr(t.profit), sub: t.profit < 0 ? 'a loss so far' : `${t.net ? Math.round((t.profit / t.net) * 100) : 0}% of what you earned` },
    { label: `Money received · ${rows.length} months`, value: inr(t.gross), sub: `${inr(t.fees)} fees · ${inr(t.refunds)} refunds` },
    { label: `Spent · ${rows.length} months`, value: inr(t.expenses), sub: topCat.length ? `most on ${catLabel[topCat[0][0]] || topCat[0][0]}` : 'no expenses added yet' },
  ];

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const startEdit = (e) => {
    setEditingId(e.id);
    setFormError('');
    setForm({ date: e.date, category: e.category, amountInr: String(e.amountInr), repeat: e.repeat || 'none', until: e.until || '', vendor: e.vendor || '', note: e.note || '', campaign: e.campaign || '' });
    document.getElementById('ad-expense-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const cancelEdit = () => { setEditingId(null); setForm(blankForm()); setFormError(''); };

  const submit = async (ev) => {
    ev.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const payload = { ...form, amountInr: Number(form.amountInr), until: form.repeat === 'none' ? '' : form.until };
      if (editingId) await adminApi.updateExpense(editingId, payload);
      else await adminApi.addExpense(payload);
      setEditingId(null);
      setForm(blankForm());
      await reload();
    } catch (e) {
      setFormError(e.message || 'Could not save the expense.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e) => {
    if (!window.confirm(`Delete the ${inr(e.amountInr, 2)} expense for ${catLabel[e.category] || e.category}${e.repeat !== 'none' ? ' (all its repeats)' : ''}?`)) return;
    setBusy(true);
    try {
      await adminApi.deleteExpense(e.id);
      if (editingId === e.id) cancelEdit();
      await reload();
    } catch (err) {
      setFormError(err.message || 'Could not delete the expense.');
    } finally {
      setBusy(false);
    }
  };

  const list = data.expenses || [];
  const shown = showAll ? list : list.slice(0, 15);
  const isAd = AD_CATEGORIES.has(form.category);

  return (
    <>
      <section className="ad-card" aria-labelledby="ad-money-title">
        <div className="ad-card-head">
          <h3 id="ad-money-title">Profit</h3>
          <div className="ad-chips" role="group" aria-label="Period">
            {[6, 12, 24].map((n) => (
              <button key={n} type="button" className={`ad-fchip ${months === n ? 'is-active' : ''}`} aria-pressed={months === n} onClick={() => setMonths(n)}>{n} months</button>
            ))}
          </div>
        </div>
        {data.spend?.over && (
          <div className="ad-notice ad-notice-warn" role="alert" style={{ marginBottom: 12 }}>
            <span>This month's spending ({inr(data.spend.thisMonthInr)}) is over your {inr(data.spend.limitInr)} limit.</span>
          </div>
        )}
        {data.razorpayError && <div className="ad-notice ad-notice-error" role="alert" style={{ marginBottom: 12 }}><span>{data.razorpayError}</span><button className="ad-btn" onClick={reload}>Retry</button></div>}
        <div className="ad-kpis">
          {tiles.map((x) => (
            <div key={x.label} className="ad-kpi">
              <span className="ad-kpi-label">{x.label}</span>
              <span className="ad-kpi-value">{x.value}</span>
              <span className="ad-kpi-sub">{x.sub}</span>
            </div>
          ))}
        </div>

        <ul className="ad-legend" aria-hidden="true" style={{ marginTop: 14 }}>
          <li><span style={{ background: theme.s1 }} />Earned (after fees and refunds)</li>
          <li><span style={{ background: theme.s2 }} />Spent</li>
        </ul>
        <div className="ad-chart" role="img" aria-label="Money earned and spent per month">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={rows} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={2} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke={theme.grid} />
              <XAxis dataKey="month" tickFormatter={fmtMonth} tick={{ fontSize: 11, fill: theme.axis }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 100) / 10}k` : v}`} tick={{ fontSize: 11, fill: theme.axis }} axisLine={false} tickLine={false} width={48} />
              <Tooltip cursor={{ fill: theme.grid }} content={<ChartTip fmtLabel={fmtMonth} fmtValue={(v) => inr(v)} labels={{ net: 'Earned', expenses: 'Spent' }} />} />
              <Bar dataKey="net" fill={theme.s1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
              <Bar dataKey="expenses" fill={theme.s2} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="ad-table-wrap">
          <table className="ad-table ad-table-compact">
            <thead><tr><th scope="col">Month</th><th scope="col">Received</th><th scope="col">Refunds</th><th scope="col">Fees</th><th scope="col">Earned</th><th scope="col">Spent</th><th scope="col">Profit</th></tr></thead>
            <tbody>
              {[...rows].reverse().map((m) => (
                <tr key={m.month}>
                  <th scope="row">{fmtMonth(m.month)}</th>
                  <td title={`Website ${inr(m.razorpayGross)} · Google Play ${inr(m.playGross)} (${m.playSource === 'report' ? 'Play report' : 'estimate'})`}>{inr(m.gross)}{m.playSource === 'report' && <span className="ad-tick" aria-label="Play figures from Play's report"> ✓</span>}</td>
                  <td>{m.refunds ? inr(-m.refunds) : '—'}</td>
                  <td>{m.fees ? inr(-m.fees) : '—'}</td>
                  <td>{inr(m.net)}</td>
                  <td>{m.expenses ? inr(-m.expenses) : '—'}</td>
                  <td className={m.profit < 0 ? 'ad-neg' : 'ad-strong'}>{inr(m.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ad-footnote">Website payments come straight from Razorpay, with its real fees. Google Play uses Play's earnings report when connected (<b>✓</b> in the table) and otherwise an estimate at Indian prices minus Google's {data.playFeePct}% fee. Income tax and GST you pay are not included.</p>
        <div className="ad-form-row">
          <button type="button" className="ad-btn ad-btn-sm" onClick={() => downloadMonthlyCsv(data)}>Download monthly CSV</button>
          <button type="button" className="ad-btn ad-btn-sm" onClick={() => downloadExpensesCsv(data, catLabel)} disabled={!list.length && !rows.some((m) => Object.keys(m.importedExpenses || {}).length)}>Download expenses CSV</button>
        </div>
      </section>

      <BreakEvenTaxCard data={data} />

      <section className="ad-card" aria-labelledby="ad-expenses-title">
        <div className="ad-card-head"><h3 id="ad-expenses-title">Expenses</h3><span className="ad-muted">{list.length} added</span></div>
        <form id="ad-expense-form" className="ad-form ad-expense-form" onSubmit={submit}>
          <div className="ad-expense-grid">
            <label className="ad-field"><span>Date</span><input className="ad-input" type="date" value={form.date} onChange={(e) => set({ date: e.target.value })} required /></label>
            <label className="ad-field"><span>Category</span>
              <select className="ad-input" value={form.category} onChange={(e) => set({ category: e.target.value })}>
                {Object.entries(groups).map(([g, cats]) => (
                  <optgroup key={g} label={g}>{cats.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</optgroup>
                ))}
              </select>
            </label>
            <label className="ad-field"><span>Amount (₹)</span><input className="ad-input" type="number" inputMode="decimal" min="0.01" step="0.01" value={form.amountInr} onChange={(e) => set({ amountInr: e.target.value })} placeholder="e.g. 500" required /></label>
            <label className="ad-field"><span>Repeats</span>
              <select className="ad-input" value={form.repeat} onChange={(e) => set({ repeat: e.target.value })}>
                <option value="none">Once</option><option value="monthly">Every month</option><option value="yearly">Every year</option>
              </select>
            </label>
            {form.repeat !== 'none' && (
              <label className="ad-field"><span>Until <em className="ad-muted">empty = still running</em></span><input className="ad-input" type="month" value={form.until} min={form.date.slice(0, 7)} onChange={(e) => set({ until: e.target.value })} /></label>
            )}
            <label className="ad-field"><span>Paid to</span><input className="ad-input" value={form.vendor} maxLength={80} onChange={(e) => set({ vendor: e.target.value })} placeholder="e.g. Meta, Google, GoDaddy" /></label>
            {isAd && (
              <label className="ad-field"><span>Campaign tag</span><input className="ad-input" value={form.campaign} maxLength={40} onChange={(e) => set({ campaign: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })} placeholder="utm_campaign, e.g. newyear" /></label>
            )}
            <label className="ad-field ad-expense-note"><span>Note</span><input className="ad-input" value={form.note} maxLength={200} onChange={(e) => set({ note: e.target.value })} placeholder="What it was for" /></label>
          </div>
          {formError && <p className="ad-form-error" role="alert">{formError}</p>}
          <div className="ad-form-row">
            <button type="submit" className="ad-btn ad-btn-primary" disabled={busy}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Add expense'}</button>
            {editingId && <button type="button" className="ad-btn" onClick={cancelEdit} disabled={busy}>Cancel</button>}
          </div>
        </form>

        {list.length > 0 && (
          <div className="ad-table-wrap" style={{ marginTop: 16 }}>
            <table className="ad-table ad-table-wrapfirst ad-expense-table">
              <thead><tr><th scope="col">Expense</th><th scope="col">Date</th><th scope="col">Repeats</th><th scope="col">Amount</th><th scope="col"><span className="ad-sr">Actions</span></th></tr></thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={e.id} className={editingId === e.id ? 'is-editing' : ''}>
                    <td>
                      <strong>{catLabel[e.category] || e.category}</strong>
                      <span className="ad-expense-meta">{[e.vendor, e.note, e.campaign && `#${e.campaign}`].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td>{fmtDate(e.date + 'T00:00:00')}</td>
                    <td>{REPEAT_LABEL[e.repeat] || 'Once'}{e.repeat !== 'none' && e.until ? ` to ${fmtMonth(e.until)}` : ''}</td>
                    <td>{inr(e.amountInr, Number.isInteger(e.amountInr) ? 0 : 2)}</td>
                    <td className="ad-row-actions">
                      <button type="button" className="ad-btn ad-btn-sm" onClick={() => startEdit(e)} disabled={busy}>Edit</button>
                      <button type="button" className="ad-btn ad-btn-sm ad-btn-danger-ghost" onClick={() => remove(e)} disabled={busy}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length > 15 && <button type="button" className="ad-btn ad-btn-sm" style={{ marginTop: 10 }} onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show fewer' : `Show all ${list.length}`}</button>}
          </div>
        )}

        {topCat.length > 0 && (
          <>
            <h4 className="ad-subhead">Where the money went · {rows.length} months</h4>
            <ul className="ad-split ad-split-money">
              {topCat.map(([id, v]) => (
                <li key={id}>
                  <span className="ad-split-label">{catLabel[id] || id}</span>
                  <span className="ad-split-bar" aria-hidden="true"><span style={{ width: `${t.expenses ? (v / t.expenses) * 100 : 0}%`, background: theme.s2 }} /></span>
                  <span className="ad-split-val">{inr(v)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {data.campaigns?.length > 0 && (
        <section className="ad-card" aria-labelledby="ad-campaigns-title">
          <div className="ad-card-head"><h3 id="ad-campaigns-title">Ad campaigns</h3><span className="ad-muted">All time</span></div>
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th scope="col">Campaign</th><th scope="col">Spent</th><th scope="col">Page visits</th><th scope="col">App installs</th><th scope="col">Paying users</th><th scope="col">Cost per install</th><th scope="col">Cost per paying user</th><th scope="col">Return</th></tr></thead>
              <tbody>
                {data.campaigns.map((c) => (
                  <tr key={c.campaign}>
                    <th scope="row">{c.campaign}{c.fromMeta && <span className="ad-expense-meta">from Meta</span>}</th>
                    <td>{inr(c.spendInr)}</td>
                    <td>{c.views.toLocaleString('en-IN')}</td>
                    <td>{c.installs}</td>
                    <td>{c.payingUsers}</td>
                    <td>{c.costPerInstallInr === null ? '—' : inr(c.costPerInstallInr)}</td>
                    <td>{c.costPerPayingInr === null ? '—' : inr(c.costPerPayingInr)}</td>
                    <td className={c.returnPct !== null && c.returnPct < 100 ? 'ad-neg' : 'ad-strong'}>{c.returnPct === null ? '—' : `${c.returnPct}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="ad-footnote">Installs and paying users come from the app's install link (utm_campaign) plus Lifetime purchases on the /premium page from that campaign. Return values each /premium sale at ₹299: above 100% means the campaign earned more than it cost.</p>
        </section>
      )}

      <MoneySettingsCard data={data} onSaved={reload} />
    </>
  );
}
