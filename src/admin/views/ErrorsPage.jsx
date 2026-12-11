import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminApi } from '../adminApi';
import { timeAgo, fmtDateTime, toDate, platformLabel } from '../format';
import { IconCheck, IconTrash, IconRefresh, IconChevronDown, IconChevronRight } from '../icons';

const TYPE_LABELS = {
  billing_error: 'Payment', auth_error: 'Sign-in', react_boundary: 'Screen crash',
  uncaught_exception: 'Script error', unhandled_rejection: 'Unhandled promise',
};
const typeLabel = (t) => TYPE_LABELS[t] || (t ? t.replace(/_/g, ' ') : 'Other');

/** Same error = same type + same message with numbers and ids removed. */
const signatureOf = (c) => `${c.type}|${(c.message || '').replace(/\b[0-9a-f]{8,}\b/gi, '#').replace(/\d+/g, '#').trim().slice(0, 200)}`;
const DAY = 86400000;

function Group({ g, busy, onToggle, onDelete }) {
  const [open, setOpen] = useState(false);
  const latest = g.items[0];
  return (
    <li className={`ad-egroup ${g.isResolved ? 'is-resolved' : ''}`}>
      <button className="ad-egroup-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? <IconChevronDown width={16} height={16} /> : <IconChevronRight width={16} height={16} />}
        <span className="ad-egroup-main">
          <span className="ad-chips">
            <span className={`ad-chip ${g.type === 'billing_error' ? 'is-warn' : ''}`}>{typeLabel(g.type)}</span>
            {g.isResolved && <span className="ad-chip is-ok"><IconCheck width={11} height={11} />Fixed</span>}
          </span>
          <strong className="ad-egroup-msg">{g.message || '(no message)'}</strong>
          <span className="ad-muted ad-small">
            {g.count} report{g.count === 1 ? '' : 's'} · {g.users.size} user{g.users.size === 1 ? '' : 's'} · {[...g.versions].slice(0, 3).join(', ') || 'version unknown'} · last {timeAgo(g.lastSeen)}
          </span>
        </span>
      </button>
      {open && (
        <div className="ad-egroup-body">
          <dl className="ad-dl">
            <div className="ad-dl-row"><dt>First seen</dt><dd>{fmtDateTime(g.firstSeen)}</dd></div>
            <div className="ad-dl-row"><dt>Platforms</dt><dd>{[...g.platforms].map(platformLabel).join(', ') || '—'}</dd></div>
            {latest.source && <div className="ad-dl-row"><dt>Where</dt><dd>{latest.source}</dd></div>}
            {latest.url && <div className="ad-dl-row"><dt>Page</dt><dd className="ad-break">{latest.url}</dd></div>}
          </dl>
          {latest.stack && <pre className="ad-pre">{latest.stack}</pre>}
          <ul className="ad-mini-list">
            {g.items.slice(0, 6).map((c) => (
              <li key={c.id}><span>{fmtDateTime(c.timestamp)}</span><span className="ad-muted">{platformLabel(c.platform)} {c.appVersion}{c.status === 'resolved' ? ' · fixed' : ''}</span></li>
            ))}
          </ul>
          <div className="ad-form-row">
            <button className={`ad-btn ${g.isResolved ? '' : 'ad-btn-primary'}`} disabled={busy} onClick={() => onToggle(g)}>
              <IconCheck width={14} height={14} />{g.isResolved ? 'Reopen' : 'Mark fixed'}
            </button>
            <button className="ad-btn ad-btn-danger-ghost" disabled={busy} onClick={() => onDelete(g)}><IconTrash width={14} height={14} />Delete reports</button>
          </div>
        </div>
      )}
    </li>
  );
}

export default function ErrorsPage() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('open');
  const [type, setType] = useState('all');
  const [busy, setBusy] = useState(null);
  const [loadedAt, setLoadedAt] = useState(0);

  const fetchErrors = useCallback(() => adminApi.getErrors()
    .then((list) => { setItems(list); setLoadedAt(Date.now()); setError(''); })
    .catch((e) => setError(e.message || 'Could not load errors.'))
    .finally(() => setLoading(false)), []);
  const reload = () => { setLoading(true); fetchErrors(); };
  useEffect(() => { fetchErrors(); }, [fetchErrors]);

  const all = useMemo(() => {
    const map = new Map();
    (items || []).forEach((c) => {
      const key = signatureOf(c);
      if (!map.has(key)) map.set(key, { key, type: c.type, message: c.message, items: [], users: new Set(), versions: new Set(), platforms: new Set() });
      const g = map.get(key);
      g.items.push(c);
      if (c.userId && c.userId !== 'anonymous') g.users.add(c.userId);
      if (c.appVersion) g.versions.add(c.appVersion);
      if (c.platform) g.platforms.add(c.platform);
    });
    return [...map.values()].map((g) => ({
      ...g, count: g.items.length, lastSeen: g.items[0].timestamp, firstSeen: g.items[g.items.length - 1].timestamp,
      open: g.items.filter((i) => i.status !== 'resolved').length,
      isResolved: g.items.every((i) => i.status === 'resolved'),
    }));
  }, [items]);

  const types = useMemo(() => [...new Set(all.map((g) => g.type))].sort(), [all]);
  const groups = all
    .filter((g) => (status === 'all' ? true : status === 'fixed' ? g.isResolved : !g.isResolved))
    .filter((g) => type === 'all' || g.type === type)
    .sort((a, b) => (b.open - a.open) || (toDate(b.lastSeen) - toDate(a.lastSeen)));

  const kpis = useMemo(() => {
    const week = (items || []).filter((c) => loadedAt - (toDate(c.timestamp)?.getTime() || 0) < 7 * DAY);
    return {
      openGroups: all.filter((g) => !g.isResolved).length,
      week: week.length,
      users: new Set(week.map((c) => c.userId).filter((u) => u && u !== 'anonymous')).size,
      payment: week.filter((c) => c.type === 'billing_error').length,
    };
  }, [items, all, loadedAt]);

  const apply = async (g, action, ids) => {
    setBusy(g.key); setError('');
    try {
      await adminApi.updateErrors(ids, action, g.message);
      const set = new Set(ids);
      if (action === 'delete') setItems((prev) => prev.filter((c) => !set.has(c.id)));
      else setItems((prev) => prev.map((c) => (set.has(c.id) ? { ...c, status: action === 'resolve' ? 'resolved' : 'unresolved' } : c)));
    } catch (e) {
      setError(`Could not update: ${e.message}`);
    } finally {
      setBusy(null);
    }
  };
  const toggle = (g) => (g.isResolved
    ? apply(g, 'reopen', g.items.map((c) => c.id))
    : apply(g, 'resolve', g.items.filter((c) => c.status !== 'resolved').map((c) => c.id)));
  const remove = (g) => {
    if (!window.confirm(`Delete all ${g.count} report(s) of this error? This cannot be undone.`)) return;
    apply(g, 'delete', g.items.map((c) => c.id));
  };

  if (error && !items) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={reload}>Retry</button></div>;
  if (!items) return <div className="ad-loading">Loading…</div>;

  return (
    <div className={`ad-stack ${loading ? 'is-refreshing' : ''}`}>
      <section className="ad-kpis" aria-label="Errors">
        <div className="ad-kpi"><span className="ad-kpi-label">Open errors</span><span className="ad-kpi-value">{kpis.openGroups}</span><span className="ad-kpi-sub">grouped by cause</span></div>
        <div className="ad-kpi"><span className="ad-kpi-label">Reports</span><span className="ad-kpi-value">{kpis.week}</span><span className="ad-kpi-sub">last 7 days</span></div>
        <div className="ad-kpi"><span className="ad-kpi-label">Users hit</span><span className="ad-kpi-value">{kpis.users}</span><span className="ad-kpi-sub">last 7 days</span></div>
        <div className="ad-kpi"><span className="ad-kpi-label">Payment errors</span><span className="ad-kpi-value">{kpis.payment}</span><span className="ad-kpi-sub">last 7 days</span></div>
      </section>

      <div className="ad-toolbar">
        <div className="ad-filter-chips" role="group" aria-label="Status">
          {[['open', 'Open'], ['fixed', 'Fixed'], ['all', 'All']].map(([id, l]) => (
            <button key={id} className={`ad-fchip ${status === id ? 'is-active' : ''}`} aria-pressed={status === id} onClick={() => setStatus(id)}>{l}</button>
          ))}
        </div>
        <select className="ad-input ad-input-sm" value={type} onChange={(e) => setType(e.target.value)} aria-label="Error type">
          <option value="all">All types</option>
          {types.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
        </select>
        <button className="ad-btn" onClick={reload} disabled={loading}><IconRefresh width={14} height={14} className={loading ? 'animate-spin' : ''} /><span className="ad-hide-xs">Reload</span></button>
      </div>

      {error && <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span></div>}

      <section className="ad-card ad-card-flush">
        {groups.length === 0
          ? <p className="ad-empty">{status === 'open' ? 'No open errors. 🎉' : 'Nothing here.'}</p>
          : <ul className="ad-elist">{groups.map((g) => <Group key={g.key} g={g} busy={busy === g.key} onToggle={toggle} onDelete={remove} />)}</ul>}
      </section>
      <p className="ad-footnote">Latest 500 reports from the app and website. Changes are saved in the Admin log.</p>
    </div>
  );
}
