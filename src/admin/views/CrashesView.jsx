import React, { useState, useEffect } from 'react';
import { collection, getDocs, doc, updateDoc, deleteDoc, query, orderBy, limit } from 'firebase/firestore';
import { db } from '../../firebase';
import {
  IconCrash,
  IconShield,
  IconSmartphone,
  IconCheck,
  IconTrash,
  IconRefresh,
  IconSparkles,
  IconAlert,
  IconChevronDown,
  IconChevronRight,
  IconGlobe,
} from '../icons';

export default function CrashesView() {
  const [crashes, setCrashes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all'); // all | unresolved | resolved
  const [expandedId, setExpandedId] = useState(null);

  const loadCrashes = async () => {
    setLoading(true);
    try {
      const q = query(collection(db, 'app_crashes'), orderBy('timestamp', 'desc'), limit(100));
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setCrashes(list);
    } catch (err) {
      console.error('Failed to load crash logs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCrashes();
  }, []);

  const handleToggleResolve = async (crash) => {
    const newStatus = crash.status === 'resolved' ? 'unresolved' : 'resolved';
    try {
      await updateDoc(doc(db, 'app_crashes', crash.id), {
        status: newStatus,
        resolvedAt: newStatus === 'resolved' ? new Date().toISOString() : null
      });
      setCrashes(prev => prev.map(c => c.id === crash.id ? { ...c, status: newStatus } : c));
    } catch (err) {
      alert('Failed to update status: ' + err.message);
    }
  };

  const handleDeleteCrash = async (crashId) => {
    if (!window.confirm('Delete this crash log permanently?')) return;
    try {
      await deleteDoc(doc(db, 'app_crashes', crashId));
      setCrashes(prev => prev.filter(c => c.id !== crashId));
    } catch (err) {
      alert('Failed to delete crash log: ' + err.message);
    }
  };

  const filteredCrashes = crashes.filter(c => {
    if (filter === 'unresolved') return c.status !== 'resolved';
    if (filter === 'resolved') return c.status === 'resolved';
    return true;
  });

  const totalCount = crashes.length;
  const unresolvedCount = crashes.filter(c => c.status !== 'resolved').length;
  const androidCount = crashes.filter(c => c.platform === 'android').length;

  return (
    <div className="admin-view crashes-view">
      <div className="view-header">
        <div>
          <h2 className="view-title">In-App Error & Crash Telemetry</h2>
          <p className="view-subtitle">
            Real-time JavaScript exceptions, React boundary crashes, and diagnostic traces captured from user devices.
          </p>
        </div>

        <button className="admin-btn admin-btn-secondary" onClick={loadCrashes} disabled={loading}>
          <IconRefresh width={14} height={14} />
          {loading ? 'Refreshing...' : 'Refresh Crashes'}
        </button>
      </div>

      {/* Summary KPI Cards */}
      <div className="admin-kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Logged Errors</span>
            <div className="kpi-icon-wrapper">
              <IconCrash width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{totalCount}</div>
          <div className="kpi-sub text-muted">All-time captured telemetry</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Unresolved Issues</span>
            <div className="kpi-icon-wrapper">
              <IconAlert width={16} height={16} />
            </div>
          </div>
          <div className={`kpi-value ${unresolvedCount > 0 ? 'text-warning' : 'positive'}`}>
            {unresolvedCount}
          </div>
          <div className="kpi-sub">
            {unresolvedCount === 0 ? 'All clear! Zero active errors.' : 'Requires developer review'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Android Crashes</span>
            <div className="kpi-icon-wrapper">
              <IconSmartphone width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{androidCount}</div>
          <div className="kpi-sub text-muted">Native Android runtime</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">App Stability Index</span>
            <div className="kpi-icon-wrapper">
              <IconShield width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value health-good">
            {unresolvedCount === 0 ? '100%' : `${Math.max(90, 100 - unresolvedCount * 2)}%`}
          </div>
          <div className="kpi-sub positive">React ErrorBoundary Active</div>
        </div>
      </div>

      {/* Control / Filter Bar */}
      <div className="users-controls-card">
        <div className="tabs-row">
          <button
            className={`tab-btn ${filter === 'all' ? 'active' : ''}`}
            onClick={() => setFilter('all')}
          >
            All Reports ({totalCount})
          </button>
          <button
            className={`tab-btn ${filter === 'unresolved' ? 'active' : ''}`}
            onClick={() => setFilter('unresolved')}
          >
            Unresolved ({unresolvedCount})
          </button>
          <button
            className={`tab-btn ${filter === 'resolved' ? 'active' : ''}`}
            onClick={() => setFilter('resolved')}
          >
            Resolved ({totalCount - unresolvedCount})
          </button>
        </div>
      </div>

      {/* Crash Logs List */}
      {loading ? (
        <div className="admin-loading-state">
          <div className="admin-skeleton card-skeleton" style={{ height: 100 }} />
          <div className="admin-skeleton card-skeleton" style={{ height: 100 }} />
        </div>
      ) : filteredCrashes.length === 0 ? (
        <div className="admin-table-card" style={{ textAlign: 'center', padding: '60px 20px' }}>
          <div style={{ marginBottom: 16 }}>
            <IconSparkles width={40} height={40} color="#10b981" />
          </div>
          <h3 style={{ margin: '0 0 8px 0', fontSize: 17, fontWeight: 700 }}>No Crash Reports Found</h3>
          <p style={{ color: 'var(--admin-text-muted)', maxWidth: 420, margin: '0 auto', fontSize: 13, lineHeight: 1.5 }}>
            {filter === 'unresolved' 
              ? 'No unresolved crashes! Your users have experienced flawless runtime performance.'
              : 'Zero crash events logged. In-app error telemetry is continuously monitoring.'}
          </p>
        </div>
      ) : (
        <div className="reviews-list">
          {filteredCrashes.map((item) => (
            <div key={item.id} className="review-card" style={{ borderLeft: item.status === 'resolved' ? '3px solid #10b981' : '3px solid #f43f5e' }}>
              <div className="review-card-header">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                    <span className={`badge-pill ${item.status === 'resolved' ? 'badge-live' : 'badge-outdated'}`}>
                      {item.status === 'resolved' ? (
                        <><IconCheck width={11} height={11} /> RESOLVED</>
                      ) : (
                        <><IconAlert width={11} height={11} /> UNRESOLVED</>
                      )}
                    </span>
                    <span className="version-pill" style={{ fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {item.platform === 'android' ? <IconSmartphone width={12} height={12} /> : <IconGlobe width={12} height={12} />}
                      {item.platform === 'android' ? 'Android' : 'Web'} (v{item.appVersion || '1.0.4'})
                    </span>
                    <span style={{ fontSize: '11px', color: 'var(--admin-text-muted)' }}>
                      {item.timestamp ? new Date(item.timestamp).toLocaleString() : 'N/A'}
                    </span>
                  </div>
                  <h4 style={{ margin: '4px 0', fontSize: '14.5px', color: 'var(--admin-danger)', fontFamily: 'var(--admin-font-mono)', fontWeight: 700 }}>
                    {item.message}
                  </h4>
                  <div style={{ fontSize: '12px', color: 'var(--admin-text-muted)', marginTop: '4px' }}>
                    <strong>User:</strong> {item.userEmail} ({item.userId})
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    className="admin-btn admin-btn-secondary"
                    style={{ fontSize: '12px', padding: '6px 12px' }}
                    onClick={() => handleToggleResolve(item)}
                  >
                    {item.status === 'resolved' ? 'Re-open' : 'Mark Resolved'}
                  </button>
                  <button
                    className="admin-btn admin-btn-outline"
                    style={{ fontSize: '12px', padding: '6px 10px', color: '#f43f5e', borderColor: 'rgba(244,63,94,0.3)' }}
                    onClick={() => handleDeleteCrash(item.id)}
                    title="Delete log"
                  >
                    <IconTrash width={13} height={13} />
                  </button>
                </div>
              </div>

              {/* Stack Trace Toggle */}
              {item.stack && (
                <div style={{ marginTop: '12px' }}>
                  <button
                    className="link-button"
                    onClick={() => setExpandedId(expandedId === item.id ? null : item.id)}
                    style={{ fontSize: '12px' }}
                  >
                    {expandedId === item.id ? (
                      <><IconChevronDown width={14} height={14} /> Hide Diagnostic Stack</>
                    ) : (
                      <><IconChevronRight width={14} height={14} /> View Diagnostic Stack & Context</>
                    )}
                  </button>

                  {expandedId === item.id && (
                    <div className="crash-code-block" style={{ marginTop: 10 }}>
                      <div style={{ marginBottom: '8px', color: 'var(--admin-text-muted)' }}>
                        <strong>Diagnostic Context:</strong><br />
                        Source: {item.source} (Line {item.lineno || 'N/A'})<br />
                        URL: {item.url || 'N/A'}<br />
                        User Agent: {item.userAgent || 'N/A'}
                      </div>
                      <div style={{ color: '#f43f5e' }}>
                        {item.stack}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
