import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { CHART } from '../chartTheme';
import ChartTip from './ChartTip';
import LifetimeCard from './LifetimeCard';
import MoneyCard from './MoneyCard';

const fmtMonth = (m) => new Date(m + '-01T00:00:00').toLocaleDateString(undefined, { month: 'short', year: '2-digit' });

/** Revenue: subscriptions, trials, churn and a 6-month trend, from the nightly summary. */
export default function RevenueView({ summary, error, onRetry, isDarkMode }) {
  if (error && !summary) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={onRetry}>Retry</button></div>;
  if (!summary) return <div className="ad-loading">Loading…</div>;

  const r = summary.revenue || {};
  const t = r.trials || {};
  const plan = r.byPlan || {};
  const prov = r.byProvider || {};
  const theme = isDarkMode ? CHART.dark : CHART.light;
  const months = r.months || [];

  const tiles = [
    { label: 'Active Premium', value: r.activePremium ?? 0, sub: `${r.cancelAtPeriodEnd || 0} cancelling at period end` },
    { label: 'Est. monthly revenue', value: `₹${(r.estimatedMonthlyInr || 0).toLocaleString('en-IN')}`, sub: 'subscriptions at ₹19 / ₹129 a year · Lifetime below' },
    { label: 'Trial to paid', value: t.conversionRate === null || t.conversionRate === undefined ? '—' : `${t.conversionRate}%`, sub: `${t.converted90d || 0} of ${t.started90d || 0} trials · 90 days` },
    { label: 'Churn', value: r.churn30d === null || r.churn30d === undefined ? '—' : `${r.churn30d}%`, sub: `${r.cancelled30d || 0} ended · last 30 days` },
    { label: 'Refunds', value: r.refunds30d || 0, sub: `last 30 days · ${r.refundsAll || 0} in total` },
  ];

  const split = (rows) => {
    const total = rows.reduce((n, x) => n + x.value, 0);
    return (
      <ul className="ad-split">
        {rows.map(x => (
          <li key={x.label}>
            <span className="ad-split-label">{x.label}</span>
            <span className="ad-split-bar" aria-hidden="true"><span style={{ width: `${total ? (x.value / total) * 100 : 0}%`, background: theme.s1 }} /></span>
            <span className="ad-split-val">{x.value}</span>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="ad-stack">
      <section className="ad-kpis ad-kpis-5" aria-label="Revenue numbers">
        {tiles.map(x => (
          <div key={x.label} className="ad-kpi">
            <span className="ad-kpi-label">{x.label}</span>
            <span className="ad-kpi-value">{x.value}</span>
            <span className="ad-kpi-sub">{x.sub}</span>
          </div>
        ))}
      </section>

      <MoneyCard isDarkMode={isDarkMode} />

      <LifetimeCard />

      <section className="ad-card">
        <div className="ad-card-head"><h3>New Premium vs cancellations</h3><span className="ad-muted">Last 6 months</span></div>
        <ul className="ad-legend" aria-hidden="true">
          <li><span style={{ background: theme.s1 }} />New Premium</li>
          <li><span style={{ background: theme.s2 }} />Cancelled</li>
        </ul>
        <div className="ad-chart" role="img" aria-label="New Premium and cancellations per month">
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={months} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barGap={2} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke={theme.grid} />
              <XAxis dataKey="month" tickFormatter={fmtMonth} tick={{ fontSize: 11, fill: theme.axis }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: theme.axis }} axisLine={false} tickLine={false} width={44} />
              <Tooltip cursor={{ fill: theme.grid }} content={<ChartTip fmtLabel={fmtMonth} labels={{ newPremium: 'New Premium', cancelled: 'Cancelled' }} />} />
              <Bar dataKey="newPremium" fill={theme.s1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
              <Bar dataKey="cancelled" fill={theme.s2} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="ad-table-wrap">
          <table className="ad-table ad-table-compact">
            <thead><tr><th scope="col">Month</th><th scope="col">Sign-ups</th><th scope="col">New Premium</th><th scope="col">Cancelled</th><th scope="col">Refunds</th></tr></thead>
            <tbody>{[...months].reverse().map(m => <tr key={m.month}><th scope="row">{fmtMonth(m.month)}</th><td>{m.signups}</td><td>{m.newPremium}</td><td>{m.cancelled}</td><td>{m.refunds}</td></tr>)}</tbody>
          </table>
        </div>
      </section>

      <div className="ad-two">
        <section className="ad-card"><div className="ad-card-head"><h3>Plans</h3><span className="ad-muted">Active Premium</span></div>
          {split([{ label: 'Lifetime', value: plan.lifetime || 0 }, { label: 'Yearly', value: plan.yearly || 0 }, { label: 'Monthly', value: plan.monthly || 0 }, { label: 'Other', value: plan.other || 0 }])}
        </section>
        <section className="ad-card"><div className="ad-card-head"><h3>Paid through</h3><span className="ad-muted">Active Premium</span></div>
          {split([{ label: 'Google Play', value: prov.google_play || 0 }, { label: 'Razorpay', value: prov.razorpay || 0 }, { label: 'Complimentary', value: prov.manual || 0 }, { label: 'Other', value: prov.other || 0 }])}
        </section>
      </div>
      <p className="ad-footnote">Revenue is estimated from plan counts at Indian prices; Google Play charges local prices in other countries and takes its fee. Exact payouts are in Play Console and Razorpay.</p>
    </div>
  );
}
