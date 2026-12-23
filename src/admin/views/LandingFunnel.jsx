import { useEffect, useState } from 'react';
import { adminApi } from '../adminApi';

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

/** /premium page: visits → sign-ins → payment opened → paid, by ad source and campaign (last 30 days). */
export default function LandingFunnel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi.getLanding().then(setData).catch((e) => setError(e.message || 'Could not load the /premium funnel.'));
  }, []);

  const t = data?.total || {};
  return (
    <section className="ad-card" aria-labelledby="ad-landing-title">
      <div className="ad-card-head"><h3 id="ad-landing-title">/premium page funnel</h3><span className="ad-muted">Last 30 days · live</span></div>
      {error && <p className="ad-notice ad-notice-error" role="alert">{error}</p>}
      {!data && !error && <div className="ad-loading">Loading…</div>}
      {data && (data.rows.length === 0 ? (
        <p className="ad-empty">No visits yet. Share monthlyplanner.fireapps.in/premium with utm_source and utm_campaign tags to see each ad here.</p>
      ) : (
        <div className="ad-table-wrap">
          <table className="ad-table ad-table-compact">
            <thead><tr><th scope="col">Source · campaign</th><th scope="col">Visits</th><th scope="col">Signed in</th><th scope="col">Opened payment</th><th scope="col">Paid</th><th scope="col">Visit → paid</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={`${r.source}-${r.campaign}`}>
                  <th scope="row">{r.source}{r.campaign !== 'none' ? ` · ${r.campaign}` : ''}</th>
                  <td>{r.view}</td><td>{r.signin}</td><td>{r.checkout}</td><td>{r.paid}</td><td>{pct(r.paid, r.view)}</td>
                </tr>
              ))}
              <tr><th scope="row">All</th><td>{t.view}</td><td>{t.signin}</td><td>{t.checkout}</td><td>{t.paid}</td><td>{pct(t.paid, t.view)}</td></tr>
            </tbody>
          </table>
        </div>
      ))}
      {data?.plans && (
        <p className="ad-footnote">Opened payment → paid by plan (since 23 Dec 2026): {[['monthly', '₹19 Monthly'], ['yearly', '₹129 Yearly'], ['lifetime', 'Lifetime']].map(([k, l]) => `${l} ${data.plans[k].checkout} → ${data.plans[k].paid}`).join(' · ')}</p>
      )}
      <p className="ad-footnote">Counted once per visit for each step. Many sign-ins but few payments points at price or trust; few sign-ins points at the sign-in step.</p>
    </section>
  );
}
