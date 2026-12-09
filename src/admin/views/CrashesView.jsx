import { useState, useEffect, useMemo } from 'react';
import { collection, getDocs, doc, writeBatch, query, orderBy, limit } from 'firebase/firestore';
import { db } from '../../firebase';
import {
  IconCrash,
  IconSmartphone,
  IconCheck,
  IconTrash,
  IconRefresh,
  IconSparkles,
  IconAlert,
  IconChevronDown,
  IconChevronRight,
  IconGlobe,
  IconUsers,
} from '../icons';

const FETCH_LIMIT = 500;

const TYPE_LABELS = {
  billing_error: 'Payment',
  auth_error: 'Sign-in',
  react_boundary: 'Screen crash',
  uncaught_exception: 'Script error',
  unhandled_rejection: 'Unhandled promise',
};
const typeLabel = (t) => TYPE_LABELS[t] || (t ? t.replace(/_/g, ' ') : 'Other');

// Group key: same type + same message with volatile parts (numbers, ids) removed.
function signatureOf(c) {
  const msg = (c.message || '').replace(/\b[0-9a-f]{8,}\b/gi, '#').replace(/\d+/g, '#').trim().slice(0, 200);
  return `${c.type || 'other'}|${msg}`;
}

const timeAgo = (iso) => {
  const ms = Date.now() - new Date(iso).getTime();
  if (!iso || isNaN(ms)) return 'N/A';
  const m = Math.round(ms / 60000);
  if (m < 60) return `${Math.max(m, 1)} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
};

export default function CrashesView() {
  const [crashes, setCrashes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [statusFilter, setStatusFilter] = useState('unresolved'); // all | unresolved | resolved
  const [typeFilter, setTypeFilter] = useState('all');
  const [expandedKey, setExpandedKey] = useState(null);
  const [busyKey, setBusyKey] = useState(null);

  const loadCrashes = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const q = query(collection(db, 'app_crashes'), orderBy('timestamp', 'desc'), limit(FETCH_LIMIT));
      const snap = await getDocs(q);
      setCrashes(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      console.error('Failed to load crash logs:', err);
      setLoadError(err.message || 'Could not load crash logs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCrashes();
  }, []);

  const types = useMemo(() => [...new Set(crashes.map(c => c.type || 'other'))].sort(), [crashes]);

  const groups = useMemo(() => {
    const map = new Map();
    crashes.forEach(c => {
      if (typeFilter !== 'all' && (c.type || 'other') !== typeFilter) return;
      const key = signatureOf(c);
      if (!map.has(key)) {
        map.set(key, { key, type: c.type || 'other', message: c.message, items: [], users: new Set(), versions: new Set(), platforms: new Set() });
      }
      const g = map.get(key);
      g.items.push(c);
      if (c.userId && c.userId !== 'anonymous') g.users.add(c.userId);
      if (c.appVersion) g.versions.add(c.appVersion);
      if (c.platform) g.platforms.add(c.platform);
    });
    return [...map.values()].map(g => {
      const unresolved = g.items.filter(i => i.status !== 'resolved').length;
      return {
        ...g,
        count: g.items.length,
        unresolved,
        lastSeen: g.items[0]?.timestamp,
        firstSeen: g.items[g.items.length - 1]?.timestamp,
        isResolved: unresolved === 0,
      };
    }).filter(g => (statusFilter === 'all' ? true : statusFilter === 'resolved' ? g.isResolved : !g.isResolved))
      .sort((a, b) => (b.unresolved - a.unresolved) || new Date(b.lastSeen) - new Date(a.lastSeen));
  }, [crashes, typeFilter, statusFilter]);

  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const last7 = crashes.filter(c => new Date(c.timestamp).getTime() >= sevenDaysAgo);
  const unresolvedCount = crashes.filter(c => c.status !== 'resolved').length;
  const billingLast7 = last7.filter(c => c.type === 'billing_error').length;
  const affectedUsers7 = new Set(last7.map(c => c.userId).filter(u => u && u !== 'anonymous')).size;

  // Firestore batches hold at most 500 writes.
  const commitInBatches = async (items, op) => {
    for (let i = 0; i < items.length; i += 450) {
      const batch = writeBatch(db);
      items.slice(i, i + 450).forEach(item => op(batch, doc(db, 'app_crashes', item.id)));
      await batch.commit();
    }
  };

  const handleResolveGroup = async (group) => {
    const resolve = !group.isResolved;
    const targets = group.items.filter(i => (resolve ? i.status !== 'resolved' : i.status === 'resolved'));
    setBusyKey(group.key);
    try {
      const resolvedAt = resolve ? new Date().toISOString() : null;
      await commitInBatches(targets, (batch, ref) => batch.update(ref, { status: resolve ? 'resolved' : 'unresolved', resolvedAt }));
      const ids = new Set(targets.map(t => t.id));
      setCrashes(prev => prev.map(c => (ids.has(c.id) ? { ...c, status: resolve ? 'resolved' : 'unresolved', resolvedAt } : c)));
    } catch (err) {
      alert('Failed to update: ' + err.message);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteGroup = async (group) => {
    if (!window.confirm(`Permanently delete all ${group.count} report(s) of this error? This cannot be undone.`)) return;
    setBusyKey(group.key);
    try {
      await commitInBatches(group.items, (batch, ref) => batch.delete(ref));
      const ids = new Set(group.items.map(t => t.id));
      setCrashes(prev => prev.filter(c => !ids.has(c.id)));
    } catch (err) {
      alert('Failed to delete: ' + err.message);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="admin-view crashes-view">
      <div className="view-header">
        <div>
          <h2 className="view-title">Errors & crashes</h2>
          <p className="view-subtitle">
            Errors reported by the app, grouped so repeats show as one issue. Showing the latest {FETCH_LIMIT} reports.
            Native Android crash and ANR rates are on the Overview (from Google Play).
          </p>
        </div>
        <button className="admin-btn admin-btn-secondary" onClick={loadCrashes} disabled={loading}>
          <IconRefresh width={14} height={14} />
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <div className="admin-kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Reports (7 days)</span>
            <div className="kpi-icon-wrapper"><IconCrash width={16} height={16} /></div>
          </div>
          <div className="kpi-value">{last7.length}</div>
          <div className="kpi-sub text-muted">{crashes.length} loaded in total</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Unresolved reports</span>
            <div className="kpi-icon-wrapper"><IconAlert width={16} height={16} /></div>
          </div>
          <div className={`kpi-value ${unresolvedCount > 0 ? 'text-warning' : 'positive'}`}>{unresolvedCount}</div>
          <div className="kpi-sub text-muted">
            {groups.length} {statusFilter === 'all' ? '' : statusFilter} issue group{groups.length === 1 ? '' : 's'} shown
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Users affected (7 days)</span>
            <div className="kpi-icon-wrapper"><IconUsers width={16} height={16} /></div>
          </div>
          <div className="kpi-value">{affectedUsers7}</div>
          <div className="kpi-sub text-muted">Signed-in users who hit an error</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Payment errors (7 days)</span>
            <div className="kpi-icon-wrapper"><IconAlert width={16} height={16} /></div>
          </div>
          <div className={`kpi-value ${billingLast7 > 0 ? 'text-warning' : 'positive'}`}>{billingLast7}</div>
          <div className="kpi-sub text-muted">Check these users got Premium</div>
        </div>
      </div>

      <div className="users-controls-card">
        <div className="tabs-row">
          {['unresolved', 'resolved', 'all'].map(f => (
            <button key={f} className={`tab-btn ${statusFilter === f ? 'active' : ''}`} onClick={() => setStatusFilter(f)}>
              {f === 'unresolved' ? 'Unresolved' : f === 'resolved' ? 'Resolved' : 'All'}
            </button>
          ))}
        </div>
        <select
          className="admin-select"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by error type"
        >
          <option value="all">All types</option>
          {types.map(t => <option key={t} value={t}>{typeLabel(t)}</option>)}
        </select>
      </div>

      {loadError ? (
        <div className="admin-error-banner" role="alert">
          <span>⚠️ {loadError}</span>
          <button className="admin-btn admin-btn-secondary" onClick={loadCrashes}>Retry</button>
        </div>
      ) : loading ? (
        <div className="admin-loading-state">
          <div className="admin-skeleton card-skeleton" style={{ height: 100 }} />
          <div className="admin-skeleton card-skeleton" style={{ height: 100 }} />
        </div>
      ) : groups.length === 0 ? (
        <div className="admin-table-card" style={{ textAlign: 'center', padding: '60px 20px' }}>
          <div style={{ marginBottom: 16 }}><IconSparkles width={40} height={40} color="#10b981" /></div>
          <h3 style={{ margin: '0 0 8px 0', fontSize: 17, fontWeight: 700 }}>Nothing here</h3>
          <p style={{ color: 'var(--admin-text-muted)', maxWidth: 420, margin: '0 auto', fontSize: 13, lineHeight: 1.5 }}>
            {statusFilter === 'unresolved' ? 'No unresolved errors match this filter.' : 'No error reports match this filter.'}
          </p>
        </div>
      ) : (
        <div className="reviews-list">
          {groups.map(group => {
            const latest = group.items[0];
            const expanded = expandedKey === group.key;
            return (
              <div key={group.key} className="review-card" style={{ borderLeft: group.isResolved ? '3px solid #10b981' : '3px solid #f43f5e' }}>
                <div className="review-card-header">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                      <span className={`badge-pill ${group.isResolved ? 'badge-live' : 'badge-outdated'}`}>
                        {group.isResolved ? <><IconCheck width={11} height={11} /> RESOLVED</> : <><IconAlert width={11} height={11} /> {group.unresolved} UNRESOLVED</>}
                      </span>
                      <span className="badge-pill badge-free">{typeLabel(group.type)}</span>
                      <span className="version-pill" style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        {group.platforms.has('android') ? <IconSmartphone width={12} height={12} /> : <IconGlobe width={12} height={12} />}
                        {[...group.platforms].join(', ') || 'unknown'} · {group.versions.size ? [...group.versions].map(v => `v${v}`).join(', ') : 'version unknown'}
                      </span>
                    </div>
                    <h4 style={{ margin: '4px 0', fontSize: 14.5, color: 'var(--admin-danger)', fontFamily: 'var(--admin-font-mono)', fontWeight: 700, overflowWrap: 'anywhere' }}>
                      {group.message}
                    </h4>
                    <div style={{ fontSize: 12, color: 'var(--admin-text-muted)', marginTop: 4 }}>
                      <strong>{group.count}</strong> report{group.count === 1 ? '' : 's'} · <strong>{group.users.size}</strong> user{group.users.size === 1 ? '' : 's'} ·
                      last seen {timeAgo(group.lastSeen)} · first seen {group.firstSeen ? new Date(group.firstSeen).toLocaleDateString() : 'N/A'}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                    <button
                      className="admin-btn admin-btn-secondary"
                      style={{ fontSize: 12, padding: '6px 12px' }}
                      disabled={busyKey === group.key}
                      onClick={() => handleResolveGroup(group)}
                    >
                      {group.isResolved ? 'Re-open' : 'Mark resolved'}
                    </button>
                    <button
                      className="admin-btn admin-btn-outline"
                      style={{ fontSize: 12, padding: '6px 10px', color: '#f43f5e', borderColor: 'rgba(244,63,94,0.3)' }}
                      disabled={busyKey === group.key}
                      onClick={() => handleDeleteGroup(group)}
                      title="Delete all reports of this error"
                      aria-label="Delete all reports of this error"
                    >
                      <IconTrash width={13} height={13} />
                    </button>
                  </div>
                </div>

                <div style={{ marginTop: 12 }}>
                  <button className="link-button" onClick={() => setExpandedKey(expanded ? null : group.key)} style={{ fontSize: 12 }}>
                    {expanded ? <><IconChevronDown width={14} height={14} /> Hide details</> : <><IconChevronRight width={14} height={14} /> Show latest stack and affected users</>}
                  </button>
                  {expanded && (
                    <div className="crash-code-block" style={{ marginTop: 10 }}>
                      <div style={{ marginBottom: 8, color: 'var(--admin-text-muted)' }}>
                        <strong>Latest report:</strong> {latest.timestamp ? new Date(latest.timestamp).toLocaleString() : 'N/A'}<br />
                        Source: {latest.source || 'N/A'} (line {latest.lineno || 'N/A'})<br />
                        URL: {latest.url || 'N/A'}<br />
                        User agent: {latest.userAgent || 'N/A'}
                      </div>
                      {latest.stack && <div style={{ color: '#f43f5e', whiteSpace: 'pre-wrap' }}>{latest.stack}</div>}
                      <div style={{ marginTop: 10, color: 'var(--admin-text-muted)' }}>
                        <strong>Affected users:</strong><br />
                        {[...new Map(group.items.map(i => [i.userId, i.userEmail])).entries()].slice(0, 20).map(([uid, email]) => (
                          <div key={uid}>{email || 'unknown'} ({uid})</div>
                        ))}
                        {group.users.size > 20 && <div>…and {group.users.size - 20} more</div>}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
