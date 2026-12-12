import { useEffect, useState } from 'react';
import { adminApi } from '../adminApi';
import { fmtDateTime } from '../format';

const KIND = { founding: 'Early bird', regular: 'Regular', upgrade: 'Upgrade from Yearly' };
const VIA = { razorpay: 'Website', google_play: 'Google Play' };
const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;

/** Lifetime Premium: live sales, founding seats left and recent buyers (read straight from the server). */
export default function LifetimeCard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = () => {
    setError('');
    adminApi.getLifetime().then(setData).catch((e) => setError(e.message || 'Could not load Lifetime sales.'));
  };
  useEffect(() => {
    adminApi.getLifetime().then(setData).catch((e) => setError(e.message || 'Could not load Lifetime sales.'));
  }, []);

  if (error) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={load}>Retry</button></div>;
  if (!data) return <section className="ad-card"><div className="ad-loading">Loading Lifetime sales…</div></section>;

  const f = data.founding || {};
  const endsLabel = f.endsAt ? new Date(f.endsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const tiles = [
    { label: 'Lifetime sold', value: data.sold || 0, sub: `${data.byVia?.google_play || 0} Google Play · ${data.byVia?.razorpay || 0} website` },
    { label: 'Lifetime revenue', value: inr(data.revenueInr), sub: 'list prices, before fees' },
    { label: 'Early bird seats', value: f.open ? `${Math.max(0, (f.cap || 0) - (f.sold || 0))} left` : 'Closed', sub: f.open ? `${f.sold || 0} of ${f.cap || 0} · ends ${endsLabel}` : `now ${inr(data.priceNowInr)}` },
    { label: 'Upgrades from Yearly', value: data.byKind?.upgrade || 0, sub: `${data.refunded || 0} refunded` },
  ];

  return (
    <section className="ad-card" aria-labelledby="ad-lifetime-title">
      <div className="ad-card-head"><h3 id="ad-lifetime-title">Lifetime Premium</h3><span className="ad-muted">Live</span></div>
      <div className="ad-kpis">
        {tiles.map(x => (
          <div key={x.label} className="ad-kpi">
            <span className="ad-kpi-label">{x.label}</span>
            <span className="ad-kpi-value">{x.value}</span>
            <span className="ad-kpi-sub">{x.sub}</span>
          </div>
        ))}
      </div>
      {data.recent?.length > 0 ? (
        <div className="ad-table-wrap">
          <table className="ad-table ad-table-compact">
            <caption className="ad-muted" style={{ textAlign: 'left', captionSide: 'top', padding: '4px 0' }}>Recent sales</caption>
            <thead><tr><th scope="col">When</th><th scope="col">Offer</th><th scope="col">Price</th><th scope="col">Through</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {data.recent.map((s, i) => (
                <tr key={`${s.at}-${i}`}>
                  <th scope="row">{fmtDateTime(s.at)}</th>
                  <td>{KIND[s.kind] || s.kind}</td>
                  <td>{inr(s.priceInr)}</td>
                  <td>{VIA[s.via] || s.via}</td>
                  <td>{s.refunded ? 'Refunded' : 'Paid'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="ad-muted" style={{ marginTop: 10 }}>No Lifetime sales yet. The early bird offer is {inr(299)} for the first {f.cap || 500} buyers or until {endsLabel}.</p>
      )}
    </section>
  );
}
