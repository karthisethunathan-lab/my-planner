import { useState, useEffect, useCallback, useRef } from 'react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from '../firebase';
import { adminApi, setReauthHandler } from './adminApi';
import TodayView from './views/TodayView';
import RevenueView from './views/RevenueView';
import GrowthView from './views/GrowthView';
import AuditView from './views/AuditView';
import AlertsView from './views/AlertsView';
import CommandPalette from './CommandPalette';
import { applyAdminManifest } from './installApp';
import UsersPage from './views/UsersPage';
import ErrorsPage from './views/ErrorsPage';
import ReviewsPage from './views/ReviewsPage';
import VersionsPage from './views/VersionsPage';
import NotificationsPage from './views/NotificationsPage';
import PromotionPage from './views/PromotionPage';
import SocialPage from './views/SocialPage';
import {
  IconDashboard, IconTraffic, IconUsers, IconCrown, IconShield, IconSend,
  IconRefresh, IconSun, IconMoon, IconCalendar, IconActivity, IconBell, IconSearch,
} from './icons';
import './AdminBase.css';
import './AdminShell.css';

/** Sections of the dashboard; Quality and Engage have tabs. */
const SECTIONS = [
  { id: 'today', label: 'Today', icon: IconDashboard },
  { id: 'growth', label: 'Growth', icon: IconTraffic },
  { id: 'users', label: 'Users', icon: IconUsers },
  { id: 'revenue', label: 'Revenue', icon: IconCrown },
  { id: 'quality', label: 'Quality', icon: IconShield, tabs: [{ id: 'crashes', label: 'Errors' }, { id: 'reviews', label: 'Reviews' }, { id: 'versions', label: 'Versions' }] },
  { id: 'engage', label: 'Engage', icon: IconSend, tabs: [{ id: 'notifications', label: 'Notifications' }, { id: 'promotion', label: 'Promotion' }, { id: 'social', label: 'Social' }] },
];
const LOG = { id: 'log', label: 'Admin log', icon: IconActivity };
const ALERTS = { id: 'alerts', label: 'Alerts & app', icon: IconBell };
const ALL = [...SECTIONS, LOG, ALERTS];

/** Sections that read the nightly growth & revenue summary */
const NEEDS_SUMMARY = new Set(['growth', 'revenue']);

function readRoute() {
  const [s, t] = window.location.hash.replace(/^#/, '').split('/');
  const section = ALL.find(x => x.id === s) || SECTIONS[0];
  const tab = section.tabs ? (section.tabs.find(x => x.id === t) || section.tabs[0]).id : null;
  return { section: section.id, tab };
}

export default function AdminDashboard({ user, isDarkMode, toggleTheme, onExitToPlanner }) {
  const [route, setRoute] = useState(readRoute);
  const [today, setToday] = useState(null);
  const [todayError, setTodayError] = useState('');
  const [todayLoading, setTodayLoading] = useState(true);
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [reauth, setReauth] = useState(null); // { resolve }
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState('');
  const mainRef = useRef(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [openUser, setOpenUser] = useState(null);

  // Installable as its own app while the dashboard is open
  useEffect(() => applyAdminManifest(), []);

  // Ctrl/⌘+K opens search
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen((o) => !o); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Routing (hash, so the browser back button works between sections) ──
  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = useCallback((section, tab) => {
    const sec = ALL.find(x => x.id === section) || SECTIONS[0];
    const t = sec.tabs ? (sec.tabs.find(x => x.id === tab) || sec.tabs[0]).id : null;
    const hash = `#${sec.id}${t ? '/' + t : ''}`;
    if (window.location.hash !== hash) window.location.hash = hash;
    else setRoute({ section: sec.id, tab: t });
    mainRef.current?.scrollTo?.(0, 0);
  }, []);

  // ── Data ──
  // fetch* only set state once the request settles; load* also show the loading state
  const fetchToday = useCallback(() => adminApi.getToday()
    .then((d) => { setToday(d); setTodayError(''); })
    .catch((err) => setTodayError(err.message || 'Could not load today\'s data.'))
    .finally(() => setTodayLoading(false)), []);
  const loadToday = useCallback(() => { setTodayLoading(true); setTodayError(''); return fetchToday(); }, [fetchToday]);

  const summaryRequested = useRef(false);
  const fetchSummary = useCallback((recalc) => adminApi.getSummary(recalc)
    .then((d) => { setSummary(d); setSummaryError(''); })
    .catch((err) => setSummaryError(err.message || 'Could not load the summary.'))
    .finally(() => setSummaryLoading(false)), []);
  const recalcSummary = useCallback(() => { summaryRequested.current = true; setSummaryLoading(true); setSummaryError(''); return fetchSummary(true); }, [fetchSummary]);
  useEffect(() => {
    if (NEEDS_SUMMARY.has(route.section) && !summaryRequested.current) { summaryRequested.current = true; fetchSummary(false); }
  }, [route.section, fetchSummary]);

  useEffect(() => { fetchToday(); }, [fetchToday]);

  const refresh = () => {
    if (route.section === 'today') loadToday();
    if (NEEDS_SUMMARY.has(route.section)) { setSummaryLoading(true); fetchSummary(false); }
    setRefreshKey(k => k + 1);
  };

  const syncPlay = async () => {
    setSyncing(true);
    try { await adminApi.syncPlayData(); await loadToday(); }
    catch (err) { setTodayError('Play sync failed: ' + (err.message || 'unknown error')); }
    finally { setSyncing(false); }
  };

  // ── "Confirm it's you" for risky actions ──
  useEffect(() => {
    setReauthHandler(() => new Promise((resolve) => { setReauthError(''); setReauth({ resolve }); }));
    return () => setReauthHandler(null);
  }, []);
  const finishReauth = (ok) => { reauth?.resolve(ok); setReauth(null); setReauthBusy(false); };
  const confirmWithGoogle = async () => {
    setReauthBusy(true); setReauthError('');
    try {
      const gp = new GoogleAuthProvider();
      gp.setCustomParameters({ login_hint: user.email || '' });
      const result = await signInWithPopup(auth, gp);
      if (result.user.uid !== user.uid) { setReauthError('That is a different Google account.'); setReauthBusy(false); return; }
      finishReauth(true);
    } catch (err) {
      setReauthBusy(false);
      if (err?.code !== 'auth/popup-closed-by-user') setReauthError('Google sign-in did not finish. Try again.');
    }
  };

  const current = ALL.find(s => s.id === route.section) || SECTIONS[0];
  const attentionCount = (today?.attention || []).filter(a => a.severity !== 'info').length;

  let body;
  switch (route.section) {
    case 'today':
      body = <TodayView data={today} loading={todayLoading} error={todayError} onRetry={loadToday} onOpen={go} onSyncPlay={syncPlay} syncing={syncing} userName={user?.displayName} />;
      break;
    case 'growth':
      body = <GrowthView summary={summary} loading={summaryLoading} error={summaryError} onRecalculate={recalcSummary} isDarkMode={isDarkMode} />;
      break;
    case 'users':
      body = <UsersPage key={refreshKey} onOpen={go} openUser={openUser} onOpenedUser={() => setOpenUser(null)} />;
      break;
    case 'revenue':
      body = <RevenueView summary={summary} error={summaryError} onRetry={recalcSummary} isDarkMode={isDarkMode} />;
      break;
    case 'quality':
      if (route.tab === 'reviews') body = <ReviewsPage key={refreshKey} />;
      else if (route.tab === 'versions') body = <VersionsPage key={refreshKey} onOpen={go} isDarkMode={isDarkMode} />;
      else body = <ErrorsPage key={refreshKey} />;
      break;
    case 'engage':
      body = route.tab === 'promotion' ? <PromotionPage key={refreshKey} />
        : route.tab === 'social' ? <SocialPage key={refreshKey} isDarkMode={isDarkMode} />
        : <NotificationsPage key={refreshKey} />;
      break;
    case 'alerts':
      body = <AlertsView key={refreshKey} />;
      break;
    case 'log':
      body = <AuditView key={refreshKey} currentUid={user?.uid} />;
      break;
    default:
      body = null;
  }

  return (
    <div className={`ad-app ${isDarkMode ? 'dark-theme' : 'light-theme'}`}>
      <aside className="ad-side" aria-label="Dashboard sections">
        <div className="ad-brand">
          <img src="/favicon.png" alt="" width="30" height="30" />
          <div><strong>Monthly Planner</strong><span>Admin</span></div>
        </div>
        <nav className="ad-nav">
          {SECTIONS.map(s => (
            <button key={s.id} className={`ad-nav-item ${route.section === s.id ? 'is-active' : ''}`} onClick={() => go(s.id)} aria-current={route.section === s.id ? 'page' : undefined}>
              <s.icon width={18} height={18} />
              <span>{s.label}</span>
              {s.id === 'today' && attentionCount > 0 && <em className="ad-badge" aria-label={`${attentionCount} items need attention`}>{attentionCount}</em>}
            </button>
          ))}
        </nav>
        <div className="ad-side-foot">
          <button className="ad-nav-item" onClick={() => setPaletteOpen(true)}>
            <IconSearch width={18} height={18} /><span>Search</span><kbd className="ad-kbd">Ctrl K</kbd>
          </button>
          <button className={`ad-nav-item ${route.section === 'alerts' ? 'is-active' : ''}`} onClick={() => go('alerts')}>
            <IconBell width={18} height={18} /><span>Alerts &amp; app</span>
          </button>
          <button className={`ad-nav-item ${route.section === 'log' ? 'is-active' : ''}`} onClick={() => go('log')}>
            <IconActivity width={18} height={18} /><span>Admin log</span>
          </button>
          <button className="ad-nav-item" onClick={toggleTheme}>
            {isDarkMode ? <IconSun width={18} height={18} /> : <IconMoon width={18} height={18} />}<span>{isDarkMode ? 'Light mode' : 'Dark mode'}</span>
          </button>
          <button className="ad-nav-item" onClick={onExitToPlanner}>
            <IconCalendar width={18} height={18} /><span>Open planner</span>
          </button>
          <div className="ad-me" title={user?.email || ''}>
            <span className="ad-me-dot">{(user?.displayName || user?.email || 'A')[0].toUpperCase()}</span>
            <span className="ad-me-name">{user?.displayName || 'Admin'}</span>
          </div>
        </div>
      </aside>

      <div className="ad-main" ref={mainRef}>
        <header className="ad-top">
          <div className="ad-top-title">
            <img className="ad-top-logo" src="/favicon.png" alt="" width="26" height="26" />
            <h1>{current.label}</h1>
          </div>
          <div className="ad-top-actions">
            <button className="ad-icon-btn ad-only-mobile" onClick={() => setPaletteOpen(true)} aria-label="Search"><IconSearch width={18} height={18} /></button>
            <button className="ad-icon-btn ad-only-mobile" onClick={() => go('alerts')} aria-label="Alerts and app"><IconBell width={18} height={18} /></button>
            <button className="ad-icon-btn ad-only-mobile" onClick={() => go('log')} aria-label="Admin log"><IconActivity width={18} height={18} /></button>
            <button className="ad-icon-btn ad-only-mobile" onClick={toggleTheme} aria-label={isDarkMode ? 'Light mode' : 'Dark mode'}>
              {isDarkMode ? <IconSun width={18} height={18} /> : <IconMoon width={18} height={18} />}
            </button>
            <button className="ad-btn" onClick={refresh} disabled={todayLoading || summaryLoading}>
              <IconRefresh width={15} height={15} className={todayLoading || summaryLoading ? 'animate-spin' : ''} />
              <span className="ad-hide-xs">Refresh</span>
            </button>
          </div>
        </header>

        {current.tabs && (
          <div className="ad-tabs" role="tablist">
            {current.tabs.map(t => (
              <button key={t.id} role="tab" aria-selected={route.tab === t.id} className={`ad-tab ${route.tab === t.id ? 'is-active' : ''}`} onClick={() => go(current.id, t.id)}>{t.label}</button>
            ))}
          </div>
        )}

        <main className={`ad-body ad-body-${route.section}`}>{body}</main>
      </div>

      <nav className="ad-bottom" aria-label="Dashboard sections">
        {SECTIONS.map(s => (
          <button key={s.id} className={`ad-bottom-item ${route.section === s.id ? 'is-active' : ''}`} onClick={() => go(s.id)} aria-current={route.section === s.id ? 'page' : undefined}>
            <span className="ad-bottom-icon"><s.icon width={20} height={20} />{s.id === 'today' && attentionCount > 0 && <em className="ad-dot" />}</span>
            <span>{s.label}</span>
          </button>
        ))}
      </nav>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)}
        onGo={(sec, tab) => { go(sec, tab); setRefreshKey((k) => k + 1); }}
        onOpenUser={(u) => { setOpenUser(u); go('users'); }} />

      {reauth && (
        <div className="ad-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ad-reauth-title">
          <div className="ad-modal">
            <h2 id="ad-reauth-title">Confirm it's you</h2>
            <p>This action changes things for real users. Confirm with your Google account to continue.</p>
            {reauthError && <p className="ad-modal-error">{reauthError}</p>}
            <div className="ad-modal-actions">
              <button className="ad-btn" onClick={() => finishReauth(false)} disabled={reauthBusy}>Cancel</button>
              <button className="ad-btn ad-btn-primary" onClick={confirmWithGoogle} disabled={reauthBusy}>{reauthBusy ? 'Opening Google…' : 'Continue with Google'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
