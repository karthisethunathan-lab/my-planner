import { useState, useEffect } from 'react';
import { adminApi } from './adminApi';
import AdminGuard from './AdminGuard';
import OverviewView from './views/OverviewView';
import ReviewsView from './views/ReviewsView';
import UsersView from './views/UsersView';
import TrafficView from './views/TrafficView';
import NotificationsView from './views/NotificationsView';
import VersionsView from './views/VersionsView';
import CrashesView from './views/CrashesView';
import PromotionView from './views/PromotionView';
import {
  IconDashboard,
  IconStar,
  IconUsers,
  IconTraffic,
  IconBell,
  IconVersions,
  IconCrash,
  IconRefresh,
  IconSun,
  IconMoon,
  IconCalendar,
  IconZap,
  IconMenu,
  IconX,
  IconSend,
} from './icons';
import './AdminDashboard.css';

export default function AdminDashboard({ user, userRole, isDarkMode, toggleTheme, onExitToPlanner }) {
  const [activeTab, setActiveTab] = useState('overview');
  const [dashboardData, setDashboardData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [dateRange, setDateRange] = useState(30);
  const [lastRefreshed, setLastRefreshed] = useState(new Date());
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loadError, setLoadError] = useState('');

  const loadData = async (days = dateRange) => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await adminApi.getDashboardData(days);
      setDashboardData(data);
      setLastRefreshed(new Date());
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
      setLoadError(err.message || 'Could not load dashboard data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(dateRange);
  }, []);

  const handleTabSelect = (tab) => {
    setActiveTab(tab);
    setSidebarOpen(false);
  };

  const handleDateRangeChange = (days) => {
    setDateRange(days);
    loadData(days);
  };

  const handleSyncPlay = async () => {
    setSyncing(true);
    setLoadError('');
    try {
      await adminApi.syncPlayData();
      await loadData(dateRange);
    } catch (err) {
      console.error('Sync failed:', err);
      setLoadError('Play sync failed: ' + (err.message || 'unknown error'));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <AdminGuard user={user} userRole={userRole} onExitToPlanner={onExitToPlanner}>
      <div className={`admin-app-container ${isDarkMode ? 'dark-theme' : 'light-theme'}`}>
        {/* Mobile Sidebar Backdrop */}
        <div
          className={`sidebar-mobile-overlay ${sidebarOpen ? 'open' : ''}`}
          onClick={() => setSidebarOpen(false)}
        />

        {/* Sidebar */}
        <aside className={`admin-sidebar ${sidebarOpen ? 'open' : ''}`}>
          <div className="sidebar-brand">
            <div className="brand-icon-box">
              <IconZap width={20} height={20} strokeWidth={2.2} />
            </div>
            <div className="brand-info">
              <span className="brand-name">Monthly Planner</span>
              <span className="brand-tag">OWNER DASHBOARD</span>
            </div>
            <button
              className="sidebar-close-btn"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close navigation menu"
            >
              <IconX width={16} height={16} />
            </button>
          </div>

          <nav className="sidebar-nav">
            <div className="nav-section-title">Navigation</div>
            <button
              className={`nav-item ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => handleTabSelect('overview')}
            >
              <span className="nav-icon"><IconDashboard width={17} height={17} /></span>
              <span className="nav-label">Overview</span>
            </button>

            <button
              className={`nav-item ${activeTab === 'reviews' ? 'active' : ''}`}
              onClick={() => handleTabSelect('reviews')}
            >
              <span className="nav-icon"><IconStar width={17} height={17} /></span>
              <span className="nav-label">Reviews</span>
              {dashboardData?.attention?.unansweredReviews > 0 && (
                <span className="nav-badge">{dashboardData.attention.unansweredReviews}</span>
              )}
            </button>

            <button
              className={`nav-item ${activeTab === 'users' ? 'active' : ''}`}
              onClick={() => handleTabSelect('users')}
            >
              <span className="nav-icon"><IconUsers width={17} height={17} /></span>
              <span className="nav-label">Users</span>
            </button>

            <button
              className={`nav-item ${activeTab === 'traffic' ? 'active' : ''}`}
              onClick={() => handleTabSelect('traffic')}
            >
              <span className="nav-icon"><IconTraffic width={17} height={17} /></span>
              <span className="nav-label">Traffic</span>
            </button>

            <div className="nav-section-title" style={{ marginTop: '12px' }}>Operations</div>
            <button
              className={`nav-item ${activeTab === 'notifications' ? 'active' : ''}`}
              onClick={() => handleTabSelect('notifications')}
            >
              <span className="nav-icon"><IconBell width={17} height={17} /></span>
              <span className="nav-label">Notifications</span>
            </button>

            <button
              className={`nav-item ${activeTab === 'versions' ? 'active' : ''}`}
              onClick={() => handleTabSelect('versions')}
            >
              <span className="nav-icon"><IconVersions width={17} height={17} /></span>
              <span className="nav-label">Versions</span>
            </button>

            <button
              className={`nav-item ${activeTab === 'promotion' ? 'active' : ''}`}
              onClick={() => handleTabSelect('promotion')}
            >
              <span className="nav-icon"><IconSend width={17} height={17} /></span>
              <span className="nav-label">Promotion</span>
            </button>

            <button
              className={`nav-item ${activeTab === 'crashes' ? 'active' : ''}`}
              onClick={() => handleTabSelect('crashes')}
            >
              <span className="nav-icon"><IconCrash width={17} height={17} /></span>
              <span className="nav-label">Crash Logs</span>
              {dashboardData?.attention?.unresolvedErrors > 0 && (
                <span className="nav-badge">{dashboardData.attention.unresolvedErrors}</span>
              )}
            </button>
          </nav>

          <div className="sidebar-footer">
            <div className="admin-profile-chip">
              <div className="chip-avatar">
                {user?.email ? user.email[0].toUpperCase() : 'A'}
              </div>
              <div className="chip-details">
                <span className="chip-email" title={user?.email}>{user?.email || 'Admin'}</span>
                <span className="chip-role">Administrator</span>
              </div>
            </div>

            <div className="sidebar-controls">
              <button className="control-btn" onClick={toggleTheme} title="Toggle Dark/Light Mode">
                {isDarkMode ? <><IconSun width={14} height={14} /> Light</> : <><IconMoon width={14} height={14} /> Dark</>}
              </button>
              <button className="control-btn exit-btn" onClick={onExitToPlanner} title="Open User App">
                <IconCalendar width={14} height={14} /> Planner
              </button>
            </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="admin-main">
          {/* Top Bar */}
          <header className="admin-header">
            <div className="header-left">
              <button
                className="mobile-menu-btn"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open navigation menu"
              >
                <IconMenu width={18} height={18} />
              </button>
              <h1 className="header-page-title">
                {activeTab === 'overview' && 'Overview'}
                {activeTab === 'reviews' && 'Google Play Customer Reviews'}
                {activeTab === 'users' && 'User Management & Subscriptions'}
                {activeTab === 'traffic' && 'Traffic, Stickiness & Engagement'}
                {activeTab === 'notifications' && 'Broadcast Push Notifications'}
                {activeTab === 'versions' && 'App Version & Release Tracking'}
                {activeTab === 'crashes' && 'In-App Error & Crash Telemetry'}
                {activeTab === 'promotion' && 'Promotion & Invites'}
              </h1>
            </div>

            <div className="header-right">
              <span className="sync-time-indicator">
                Last synced: {lastRefreshed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
              <button
                className="admin-btn admin-btn-secondary"
                onClick={() => loadData(dateRange)}
                disabled={loading}
                title="Refresh all metrics from database"
              >
                <IconRefresh width={14} height={14} className={loading ? 'animate-spin' : ''} />
                {loading ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>
          </header>

          {/* Dynamic View Body */}
          <section className="admin-content-pane">
            {loadError && (
              <div className="admin-error-banner" role="alert">
                <span>⚠️ {loadError}</span>
                <button className="admin-btn admin-btn-secondary" onClick={() => loadData(dateRange)} disabled={loading}>
                  Retry
                </button>
              </div>
            )}
            {activeTab === 'overview' && (
              <OverviewView
                data={dashboardData}
                loading={loading}
                onSync={handleSyncPlay}
                syncing={syncing}
                onNavigate={handleTabSelect}
                dateRange={dateRange}
                isDarkMode={isDarkMode}
              />
            )}

            {activeTab === 'reviews' && (
              <ReviewsView />
            )}

            {activeTab === 'users' && (
              <UsersView
                summary={dashboardData?.analytics?.summary}
              />
            )}

            {activeTab === 'traffic' && (
              <TrafficView
                analytics={dashboardData?.analytics}
                dateRange={dateRange}
                onDateRangeChange={handleDateRangeChange}
              />
            )}

            {activeTab === 'notifications' && (
              <NotificationsView />
            )}

            {activeTab === 'versions' && (
              <VersionsView
                tracksInfo={dashboardData?.tracksInfo}
                analytics={dashboardData?.analytics}
              />
            )}

            {activeTab === 'crashes' && (
              <CrashesView />
            )}

            {activeTab === 'promotion' && (
              <PromotionView />
            )}
          </section>
        </main>
      </div>
    </AdminGuard>
  );
}
