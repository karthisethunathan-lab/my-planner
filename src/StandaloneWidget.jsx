import React, { useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot, updateDoc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';

/**
 * StandaloneWidget — Minimal full-page habit widget.
 * Rendered when ?widget=true is in the URL (PWA shortcut or "Add to Home Screen").
 * Opens in a 320×480 standalone window, shows today's habits with toggles,
 * writes to the same Firestore doc as the main app.
 */
const StandaloneWidget = () => {
  const [authUser, setAuthUser] = useState(undefined); // undefined = loading
  const [goals, setGoals] = useState([]);
  const [progress, setProgress] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [isDark, setIsDark] = useState(
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  const today = new Date();
  const todayDay = today.getDate();
  const selectedMonth = today.getMonth();
  const selectedYear = today.getFullYear();

  const dateLabel = today.toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric',
  });

  // ── Auth ──────────────────────────────────────────────────
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setAuthUser(u || null);
    });
    return unsub;
  }, []);

  // ── Data — subscribe to Firestore ─────────────────────────
  useEffect(() => {
    if (!authUser) return;
    const uid = authUser.uid;
    const monthKey = `${selectedYear}-${selectedMonth}`;

    // Load user profile for goals (via lastConfiguredGoals or current month doc)
    const plannerRef = doc(db, 'users', uid, 'planner_data', monthKey);
    const unsub = onSnapshot(plannerRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        setGoals(data.goals || []);
        setProgress(data.progress || {});
      } else {
        setGoals([]);
        setProgress({});
      }
      setIsLoading(false);
    }, (err) => {
      console.error('Widget Firestore error:', err);
      setIsLoading(false);
    });

    return unsub;
  }, [authUser, selectedYear, selectedMonth]);

  // ── Toggle a goal ─────────────────────────────────────────
  const handleToggle = async (goalId) => {
    if (!authUser) return;
    const key = `${selectedYear}-${selectedMonth}-${goalId}-${todayDay}`;
    const newVal = !progress[key];

    // Optimistic update
    setProgress(prev => ({ ...prev, [key]: newVal }));

    try {
      const plannerRef = doc(db, 'users', authUser.uid, 'planner_data', `${selectedYear}-${selectedMonth}`);
      // Use dot-notation field path so we only update this one key
      await updateDoc(plannerRef, { [`progress.${key}`]: newVal });
    } catch (err) {
      console.error('Widget toggle error:', err);
      // Rollback on error
      setProgress(prev => ({ ...prev, [key]: !newVal }));
    }
  };

  // ── Computed ──────────────────────────────────────────────
  const safeGoals = (goals || []).filter(g => g && g.id);
  const checkedCount = safeGoals.filter(g => !!progress[`${selectedYear}-${selectedMonth}-${g.id}-${todayDay}`]).length;
  const pct = safeGoals.length === 0 ? 0 : Math.round((checkedCount / safeGoals.length) * 100);
  const progressColor = pct >= 90 ? '#10b981' : pct >= 50 ? '#f48c24' : '#ef4444';

  // ── Styles (inline to keep widget truly standalone) ───────
  const s = {
    page: {
      minHeight: '100vh',
      background: isDark ? '#0f172a' : '#f8fafc',
      color: isDark ? '#f8fafc' : '#0f172a',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      display: 'flex',
      flexDirection: 'column',
    },
    header: {
      background: 'linear-gradient(135deg, #207585, #10b981)',
      padding: '16px',
      display: 'flex',
      flexDirection: 'column',
      gap: '4px',
    },
    headerTop: {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    appName: { fontSize: '13px', fontWeight: '700', color: 'rgba(255,255,255,0.8)', letterSpacing: '0.06em' },
    dateText: { fontSize: '16px', fontWeight: '800', color: '#ffffff' },
    themeBtn: {
      background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: '8px',
      color: '#ffffff', cursor: 'pointer', padding: '4px 10px', fontSize: '16px',
    },
    progressSection: { padding: '12px 16px', borderBottom: isDark ? '1px solid #1e293b' : '1px solid #e2e8f0' },
    progressTrack: {
      height: '6px', background: isDark ? '#1e293b' : '#e2e8f0',
      borderRadius: '3px', overflow: 'hidden', marginBottom: '6px',
    },
    progressFill: {
      height: '100%', borderRadius: '3px',
      background: progressColor,
      width: `${pct}%`,
      transition: 'width 0.4s ease',
    },
    progressLabel: {
      display: 'flex', justifyContent: 'space-between',
      fontSize: '12px', fontWeight: '700', color: '#64748b',
    },
    goalList: { flex: 1, display: 'flex', flexDirection: 'column', overflowY: 'auto' },
    goalRow: (checked) => ({
      display: 'flex', alignItems: 'center', gap: '12px',
      padding: '14px 16px',
      cursor: 'pointer',
      borderBottom: isDark ? '1px solid #1e293b' : '1px solid #f1f5f9',
      background: checked
        ? (isDark ? 'rgba(16,185,129,0.08)' : 'rgba(16,185,129,0.05)')
        : 'transparent',
      transition: 'background 0.12s',
    }),
    checkbox: (checked) => ({
      width: '24px', height: '24px',
      borderRadius: '6px',
      border: checked ? 'none' : `2px solid ${isDark ? '#475569' : '#cbd5e1'}`,
      background: checked ? '#10b981' : 'transparent',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      flexShrink: 0, transition: 'all 0.15s',
      fontSize: '14px',
    }),
    goalName: (checked) => ({
      fontSize: '15px', fontWeight: '500',
      color: checked ? '#64748b' : (isDark ? '#cbd5e1' : '#334155'),
      textDecoration: checked ? 'line-through' : 'none',
      flex: 1,
    }),
    footer: {
      padding: '14px 16px',
      borderTop: isDark ? '1px solid #1e293b' : '1px solid #e2e8f0',
      display: 'flex', gap: '10px',
    },
    openBtn: {
      flex: 1, padding: '10px', borderRadius: '8px', border: 'none',
      background: '#207585', color: '#ffffff', fontSize: '13px',
      fontWeight: '700', cursor: 'pointer',
    },
    loginBox: {
      flex: 1, display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: '12px', padding: '40px 24px',
      textAlign: 'center',
    },
  };

  // ── Render states ─────────────────────────────────────────
  if (authUser === undefined) {
    return (
      <div style={s.page}>
        <div style={{ ...s.loginBox }}>
          <div style={{ fontSize: '32px' }}>⏳</div>
          <p style={{ color: '#64748b', fontSize: '14px' }}>Loading...</p>
        </div>
      </div>
    );
  }

  if (authUser === null) {
    return (
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerTop}>
            <span style={s.appName}>MONTHLY PLANNER</span>
          </div>
          <span style={s.dateText}>{dateLabel}</span>
        </div>
        <div style={s.loginBox}>
          <div style={{ fontSize: '48px' }}>📋</div>
          <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '800' }}>Sign in to see your habits</h3>
          <p style={{ color: '#64748b', fontSize: '13px', margin: 0 }}>
            Open the full app to sign in, then return here.
          </p>
          <button style={s.openBtn} onClick={() => window.open('/', '_blank')}>
            Open Planner App
          </button>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerTop}><span style={s.appName}>MONTHLY PLANNER</span></div>
          <span style={s.dateText}>{dateLabel}</span>
        </div>
        <div style={s.loginBox}>
          <div style={{ fontSize: '32px', animation: 'spin 1s linear infinite' }}>⏳</div>
          <p style={{ color: '#64748b', fontSize: '14px' }}>Loading habits...</p>
        </div>
      </div>
    );
  }

  return (
    <div style={s.page}>
      {/* Header */}
      <div style={s.header}>
        <div style={s.headerTop}>
          <span style={s.appName}>📋 MONTHLY PLANNER</span>
          <button style={s.themeBtn} onClick={() => setIsDark(d => !d)} title="Toggle theme">
            {isDark ? '☀️' : '🌙'}
          </button>
        </div>
        <span style={s.dateText}>{dateLabel}</span>
      </div>

      {/* Progress bar */}
      <div style={s.progressSection}>
        <div style={s.progressTrack}>
          <div style={s.progressFill} />
        </div>
        <div style={s.progressLabel}>
          <span>{checkedCount} of {safeGoals.length} habits done</span>
          <span style={{ color: progressColor }}>{pct}%</span>
        </div>
      </div>

      {/* Goal list */}
      <div style={s.goalList}>
        {safeGoals.length === 0 ? (
          <div style={{ ...s.loginBox, paddingTop: '30px' }}>
            <div style={{ fontSize: '40px' }}>🎯</div>
            <p style={{ color: '#64748b', fontSize: '13px' }}>
              No habits set up yet. Open the app to add goals.
            </p>
          </div>
        ) : (
          safeGoals.map((goal) => {
            const key = `${selectedYear}-${selectedMonth}-${goal.id}-${todayDay}`;
            const checked = !!progress[key];
            return (
              <div
                key={goal.id}
                style={s.goalRow(checked)}
                onClick={() => handleToggle(goal.id)}
              >
                <div style={s.checkbox(checked)}>
                  {checked && <span style={{ color: '#ffffff', fontWeight: 'bold' }}>✓</span>}
                </div>
                <span style={s.goalName(checked)}>{goal.name}</span>
                {checked && <span style={{ fontSize: '16px' }}>🎉</span>}
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div style={s.footer}>
        <button style={s.openBtn} onClick={() => window.open('/', '_blank')}>
          Open Full Planner ↗
        </button>
      </div>
    </div>
  );
};

export default StandaloneWidget;
