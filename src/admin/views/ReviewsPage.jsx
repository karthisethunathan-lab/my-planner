import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminApi } from '../adminApi';
import { timeAgo, toDate } from '../format';
import { IconRefresh, IconStar } from '../icons';

const MAX_REPLY = 350; // Google Play's limit for developer replies

const TEMPLATES = [
  ['Thank you', 'Thank you so much, {name}! Really glad Monthly Planner is helping with your habits. Keep the streak going 💪'],
  ['Looking into it', 'Sorry about this, {name}. I\'m looking into it now. Could you email admin@fireapps.in with your phone model so I can fix it quickly?'],
  ['Fixed in update', 'Thanks for reporting this, {name}. It\'s fixed in the latest update on Google Play. Please update and let me know if it still happens.'],
  ['Feature idea', 'Great idea, {name}, thank you! I\'ve added it to the list for a coming update.'],
];

const firstName = (n) => (String(n || '').trim().split(/\s+/)[0] || 'there').replace(/^Anonymous$/i, 'there');
const needsReply = (r) => !r.reply?.text;

function Stars({ n }) {
  return (
    <span className="ad-stars" aria-label={`${n} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => <IconStar key={i} width={13} height={13} className={i <= n ? 'is-on' : ''} />)}
    </span>
  );
}

function Review({ r, onReplied }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(r.reply?.text || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const send = async () => {
    setBusy(true); setErr('');
    try {
      await adminApi.replyToReview(r.reviewId || r.id, text.trim());
      onReplied(r, text.trim());
      setOpen(false);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={`ad-review ${r.rating <= 2 ? 'is-low' : ''}`}>
      <div className="ad-review-head">
        <Stars n={r.rating} />
        <strong>{r.authorName || 'Anonymous'}</strong>
        <span className="ad-muted ad-small">{timeAgo(r.lastModified)}{r.appVersion ? ` · ${r.appVersion}` : ''}{r.device ? ` · ${r.device}` : ''}</span>
      </div>
      <p className="ad-review-text">{r.text || <em className="ad-muted">Rating only, no text.</em>}</p>
      {r.reply?.text && !open && (
        <div className="ad-review-reply"><span className="ad-muted ad-small">Your reply · {timeAgo(r.reply.lastModified)}</span><p>{r.reply.text}</p></div>
      )}
      {open ? (
        <div className="ad-reply-box">
          <div className="ad-filter-chips" role="group" aria-label="Ready-made replies">
            {TEMPLATES.map(([label, t]) => (
              <button key={label} className="ad-fchip" onClick={() => setText(t.replace('{name}', firstName(r.authorName)))}>{label}</button>
            ))}
          </div>
          <textarea className="ad-input" rows={4} value={text} maxLength={MAX_REPLY} onChange={(e) => setText(e.target.value)} aria-label="Reply" />
          <div className="ad-row-between">
            <span className={`ad-small ${text.length > MAX_REPLY - 30 ? 'ad-warn-text' : 'ad-muted'}`}>{text.length}/{MAX_REPLY}</span>
            <div className="ad-form-row">
              <button className="ad-btn" onClick={() => { setOpen(false); setText(r.reply?.text || ''); }} disabled={busy}>Cancel</button>
              <button className="ad-btn ad-btn-primary" onClick={send} disabled={busy || !text.trim()}>{busy ? 'Posting…' : 'Post reply on Google Play'}</button>
            </div>
          </div>
          {err && <p className="ad-modal-error">{err}</p>}
        </div>
      ) : (
        <button className="ad-btn ad-btn-sm" onClick={() => setOpen(true)}>{r.reply?.text ? 'Edit reply' : 'Reply'}</button>
      )}
    </li>
  );
}

export default function ReviewsPage() {
  const [reviews, setReviews] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('reply');
  const [syncing, setSyncing] = useState(false);
  const [loadedAt, setLoadedAt] = useState(0);

  const fetchReviews = useCallback(() => adminApi.getReviews()
    .then((list) => { setReviews(list); setLoadedAt(Date.now()); setError(''); })
    .catch((e) => setError(e.message || 'Could not load reviews.'))
    .finally(() => setLoading(false)), []);
  useEffect(() => { fetchReviews(); }, [fetchReviews]);

  const sync = async () => {
    setSyncing(true); setError('');
    try { await adminApi.syncPlayData(); await fetchReviews(); }
    catch (e) { setError(`Play sync failed: ${e.message}`); }
    finally { setSyncing(false); }
  };

  const stats = useMemo(() => {
    const list = reviews || [];
    const avg = (l) => (l.length ? (l.reduce((s, r) => s + (r.rating || 0), 0) / l.length).toFixed(1) : '—');
    const recent = list.filter((r) => loadedAt - (toDate(r.lastModified)?.getTime() || 0) < 30 * 86400000);
    return { avg: avg(list), count: list.length, recentAvg: avg(recent), recent: recent.length, unanswered: list.filter(needsReply).length, low: list.filter((r) => r.rating <= 2).length };
  }, [reviews, loadedAt]);

  const visible = (reviews || []).filter((r) => (filter === 'reply' ? needsReply(r) : filter === 'low' ? r.rating <= 2 : true));
  const replied = (r, text) => setReviews((prev) => prev.map((x) => (x.id === r.id ? { ...x, reply: { text, lastModified: new Date().toISOString() } } : x)));

  if (error && !reviews) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={() => { setLoading(true); fetchReviews(); }}>Retry</button></div>;
  if (!reviews) return <div className="ad-loading">Loading…</div>;

  return (
    <div className={`ad-stack ${loading ? 'is-refreshing' : ''}`}>
      <section className="ad-kpis" aria-label="Reviews">
        <div className="ad-kpi"><span className="ad-kpi-label">Average rating</span><span className="ad-kpi-value">{stats.avg}</span><span className="ad-kpi-sub">{stats.count} reviews</span></div>
        <div className="ad-kpi"><span className="ad-kpi-label">Last 30 days</span><span className="ad-kpi-value">{stats.recentAvg}</span><span className="ad-kpi-sub">{stats.recent} reviews</span></div>
        <div className="ad-kpi"><span className="ad-kpi-label">Need a reply</span><span className="ad-kpi-value">{stats.unanswered}</span><span className="ad-kpi-sub">replies help ranking</span></div>
        <div className="ad-kpi"><span className="ad-kpi-label">1–2 stars</span><span className="ad-kpi-value">{stats.low}</span><span className="ad-kpi-sub">all time</span></div>
      </section>

      <div className="ad-toolbar">
        <div className="ad-filter-chips" role="group" aria-label="Filter reviews">
          {[['reply', `Need a reply (${stats.unanswered})`], ['low', '1–2 stars'], ['all', 'All']].map(([id, l]) => (
            <button key={id} className={`ad-fchip ${filter === id ? 'is-active' : ''}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>{l}</button>
          ))}
        </div>
        <button className="ad-btn" onClick={sync} disabled={syncing}><IconRefresh width={14} height={14} className={syncing ? 'animate-spin' : ''} />{syncing ? 'Syncing…' : 'Sync from Play'}</button>
      </div>

      {error && <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span></div>}

      <section className="ad-card ad-card-flush">
        {visible.length === 0
          ? <p className="ad-empty">{filter === 'reply' ? 'Every review has a reply. 🎉' : 'No reviews here.'}</p>
          : <ul className="ad-rlist">{visible.map((r) => <Review key={r.id} r={r} onReplied={replied} />)}</ul>}
      </section>
      <p className="ad-footnote">Google Play shares reviews from the last 7 days with apps; older ones stay as last synced. Replies are public on the store and saved in the Admin log.</p>
    </div>
  );
}
