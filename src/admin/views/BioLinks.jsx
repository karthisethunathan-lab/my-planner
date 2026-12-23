import { useEffect, useState } from 'react';
import { adminApi } from '../adminApi';

const SITE = 'https://monthlyplanner.fireapps.in';
const LINKS = [
  { id: 'instagram', name: 'Instagram bio', path: '/ig' },
  { id: 'youtube', name: 'YouTube channel', path: '/yt' },
];
const COLS = [['view', 'Page visits'], ['play', 'Play Store taps'], ['accounts', 'New accounts'], ['checkout', 'Opened payment'], ['paid', 'Paid']];

/** How the short links in the Instagram and YouTube bios are doing (/ig and /yt). */
export default function BioLinks({ span }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    adminApi.getLanding().then(setData).catch((e) => setError(e.message || 'Could not load the bio links.'));
  }, []);

  const copy = async (l) => {
    try { await navigator.clipboard.writeText(SITE + l.path); setCopied(l.id); }
    catch { setError(`Copy failed. The link is ${SITE}${l.path}`); }
  };

  return (
    <section className="ad-card" aria-labelledby="ad-bio-title">
      <div className="ad-card-head"><h3 id="ad-bio-title">Bio links</h3><span className="ad-muted">Last {span} days · live</span></div>
      {error && <p className="ad-notice ad-notice-error" role="alert">{error}</p>}
      {!data && !error && <div className="ad-loading">Loading…</div>}
      {data && (
        <div className="ad-table-wrap">
          <table className="ad-table ad-table-compact">
            <thead><tr><th scope="col">Link</th>{COLS.map(([k, l]) => <th scope="col" key={k}>{l}</th>)}<th scope="col" aria-label="Copy link" /></tr></thead>
            <tbody>
              {LINKS.map((l) => {
                const row = data.links?.find((x) => x.id === l.id)?.[span === 7 ? 'last7' : 'last30'];
                return (
                  <tr key={l.id}>
                    <th scope="row">{l.name}<span className="ad-expense-meta">{SITE.replace('https://', '')}{l.path}</span></th>
                    {COLS.map(([k]) => <td key={k}>{row ? row[k] : '—'}</td>)}
                    <td><button type="button" className="ad-btn ad-btn-sm" onClick={() => copy(l)} aria-label={`Copy the ${l.name} link`}>{copied === l.id ? 'Copied' : 'Copy'}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="ad-footnote">Each step is counted once per visit. New accounts includes people who installed the app after tapping the link.</p>
    </section>
  );
}
