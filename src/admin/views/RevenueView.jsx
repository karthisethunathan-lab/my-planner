/**
 * Revenue (Phase 1): subscription numbers already computed by the analytics API.
 * Trial-to-paid rates and refunds arrive with the nightly summary in Phase 2.
 */
export default function RevenueView({ analytics, dateRange }) {
  const s = analytics?.subscriptions || {};
  const sum = analytics?.summary || {};
  const plan = s.byPlan || {};
  const prov = s.byProvider || {};
  const active = sum.premiumUsers || 0;

  const tiles = [
    { label: 'Active Premium', value: active, sub: `${sum.conversionRate || '0%'} of all users` },
    { label: 'New Premium', value: s.newPremiumInRange || 0, sub: `last ${dateRange} days` },
    { label: 'Cancelled', value: s.cancelledInRange || 0, sub: `last ${dateRange} days` },
    { label: 'Cancelling at period end', value: s.cancelAtPeriodEnd || 0, sub: 'still Premium until renewal date' },
    { label: 'Active free trials', value: s.activeTrials || 0, sub: '3-day trial' },
  ];

  const split = (rows) => {
    const total = rows.reduce((n, r) => n + r.value, 0);
    return (
      <ul className="ad-split">
        {rows.map(r => (
          <li key={r.label}>
            <span className="ad-split-label">{r.label}</span>
            <span className="ad-split-bar" aria-hidden="true"><span style={{ width: `${total ? (r.value / total) * 100 : 0}%` }} /></span>
            <span className="ad-split-val">{r.value}</span>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="ad-stack">
      <section className="ad-kpis ad-kpis-5" aria-label="Subscription numbers">
        {tiles.map(t => (
          <div key={t.label} className="ad-kpi">
            <span className="ad-kpi-label">{t.label}</span>
            <span className="ad-kpi-value">{t.value}</span>
            <span className="ad-kpi-sub">{t.sub}</span>
          </div>
        ))}
      </section>
      <div className="ad-two">
        <section className="ad-card"><div className="ad-card-head"><h3>Plans</h3><span className="ad-muted">Active Premium</span></div>
          {split([{ label: 'Yearly', value: plan.yearly || 0 }, { label: 'Monthly', value: plan.monthly || 0 }, { label: 'Other', value: plan.other || 0 }])}
        </section>
        <section className="ad-card"><div className="ad-card-head"><h3>Paid through</h3><span className="ad-muted">Active Premium</span></div>
          {split([{ label: 'Google Play', value: prov.google_play || 0 }, { label: 'Razorpay', value: prov.razorpay || 0 }, { label: 'Complimentary', value: prov.manual || 0 }, { label: 'Other', value: prov.other || 0 }])}
        </section>
      </div>
      <p className="ad-footnote">Trial-to-paid rate, renewals and refunds are coming with the nightly summary (Phase 2).</p>
    </div>
  );
}
