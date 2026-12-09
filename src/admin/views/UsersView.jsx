import { useState, useEffect } from 'react';
import { adminApi } from '../adminApi';
import {
  IconUsers,
  IconCrown,
  IconSearch,
  IconDownload,
  IconSmartphone,
  IconGlobe,
  IconShield,
  IconArrowUp,
  IconArrowDown,
  IconSparkles,
  IconActivity,
  IconCheck,
} from '../icons';

export default function UsersView({ summary = {} }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('all'); // all | premium | free
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, totalUsers: 0 });
  const [selectedUser, setSelectedUser] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [listError, setListError] = useState('');
  // Search runs on the server over every user, so wait for typing to pause.
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [premiumBusy, setPremiumBusy] = useState(false);
  const [premiumMessage, setPremiumMessage] = useState({ text: '', type: '' });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const isPaidSubscription = (u) => u?.isPremium && (u.paymentProvider === 'google_play' || u.paymentProvider === 'razorpay');

  const handlePremiumAction = async (action) => {
    if (!selectedUser) return;
    const who = selectedUser.email || selectedUser.uid;
    const prompt = action === 'grant'
      ? `Give ${who} complimentary Premium (yearly)? Optional reason for the audit log:`
      : `Remove complimentary Premium from ${who}? Optional reason for the audit log:`;
    const reason = window.prompt(prompt, '');
    if (reason === null) return;
    setPremiumBusy(true);
    setPremiumMessage({ text: '', type: '' });
    try {
      const res = await adminApi.setUserPremium(selectedUser.uid, action, { planTier: 'yearly', reason });
      const updated = { ...selectedUser, ...res.user };
      setSelectedUser(updated);
      setUsers(prev => prev.map(u => (u.uid === updated.uid ? { ...u, ...res.user } : u)));
      setPremiumMessage({ text: action === 'grant' ? 'Premium granted.' : 'Premium removed.', type: 'success' });
    } catch (err) {
      setPremiumMessage({ text: err.message, type: 'error' });
    } finally {
      setPremiumBusy(false);
    }
  };

  const fetchUsers = async () => {
    setLoading(true);
    setListError('');
    try {
      const res = await adminApi.getUsers({
        tab,
        search: debouncedSearch,
        sortBy,
        sortDir,
        page,
        pageSize: 15
      });
      if (res?.users) {
        setUsers(res.users);
        setPagination(res.pagination || { page: 1, totalPages: 1, totalUsers: res.users.length });
      }
    } catch (err) {
      console.error('Error fetching users:', err);
      setListError(err.message || 'Could not load users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, [tab, debouncedSearch, sortBy, sortDir, page]);

  const handleSort = (field) => {
    if (sortBy === field) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir('desc');
    }
    setPage(1);
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const res = await adminApi.getUsers({
        tab,
        search,
        sortBy,
        sortDir,
        exportCsv: true
      });

      const exportList = res?.users || [];
      if (exportList.length === 0) {
        alert('No users to export');
        return;
      }

      const headers = [
        'UID',
        'Username',
        'Email',
        'SignUpMethod',
        'FirstSignUpDate',
        'PremiumStatus',
        'PlanTier',
        'LastActive',
        'AppVersion',
        'Platform',
        'Role'
      ];

      const csvRows = [headers.join(',')];

      exportList.forEach(u => {
        const row = [
          `"${u.uid || ''}"`,
          `"${(u.username || '').replace(/"/g, '""')}"`,
          `"${u.email || ''}"`,
          `"${u.signUpMethod || ''}"`,
          `"${u.firstSignUpDate || u.createdAt || ''}"`,
          `"${u.isPremium ? 'Premium' : 'Free'}"`,
          `"${u.premiumPlanTier || 'N/A'}"`,
          `"${u.lastActive || ''}"`,
          `"${u.appVersion || ''}"`,
          `"${u.platform || ''}"`,
          `"${u.role || 'user'}"`
        ];
        csvRows.push(row.join(','));
      });

      const csvString = csvRows.join('\n');
      const blob = new Blob([csvString], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `monthly_planner_users_${tab}_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      alert('CSV export failed: ' + err.message);
    } finally {
      setExporting(false);
    }
  };

  const getAvatarGradient = (username = '') => {
    const code = (username.charCodeAt(0) || 0) % 3;
    if (code === 1) return 'variant-2';
    if (code === 2) return 'variant-3';
    return '';
  };

  return (
    <div className="admin-view users-view">
      {/* Summary KPI Cards */}
      <div className="admin-kpi-grid user-summary-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Total Registered</span>
            <div className="kpi-icon-wrapper">
              <IconUsers width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{summary.totalUsers || pagination.totalUsers || 0}</div>
          <div className="kpi-sub positive">All registered user profiles</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Premium Subscribers</span>
            <div className="kpi-icon-wrapper">
              <IconCrown width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value text-gold">{summary.premiumUsers || 0}</div>
          <div className="kpi-sub text-gold">
            Conversion rate: {summary.conversionRate || '0%'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Free Tier Users</span>
            <div className="kpi-icon-wrapper">
              <IconSparkles width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{summary.freeUsers || 0}</div>
          <div className="kpi-sub text-muted">Standard free accounts</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Recent Velocity</span>
            <div className="kpi-icon-wrapper">
              <IconActivity width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">+{summary.signups7Days || 0}</div>
          <div className="kpi-sub positive">
            Past 7 days signups (+{summary.signups30Days || 0} in 30d)
          </div>
        </div>
      </div>

      {/* Control Bar: Tabs, Search, Export */}
      <div className="users-controls-card">
        <div className="tabs-row">
          <button
            className={`tab-btn ${tab === 'all' ? 'active' : ''}`}
            onClick={() => { setTab('all'); setPage(1); }}
          >
            All Users ({pagination.totalUsers || 0})
          </button>
          <button
            className={`tab-btn ${tab === 'premium' ? 'active' : ''}`}
            onClick={() => { setTab('premium'); setPage(1); }}
          >
            Premium ({summary.premiumUsers || 0})
          </button>
          <button
            className={`tab-btn ${tab === 'free' ? 'active' : ''}`}
            onClick={() => { setTab('free'); setPage(1); }}
          >
            Free Tier ({summary.freeUsers || 0})
          </button>
        </div>

        <div className="actions-row">
          <div className="search-box">
            <IconSearch width={15} height={15} style={{ color: 'var(--admin-text-muted)' }} />
            <input
              type="text"
              placeholder="Search by name, email, or UID..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
            {search && (
              <button className="clear-search" onClick={() => { setSearch(''); setPage(1); }}>✕</button>
            )}
          </div>

          <button
            className="admin-btn admin-btn-secondary"
            onClick={handleExportCsv}
            disabled={exporting}
          >
            <IconDownload width={14} height={14} />
            {exporting ? 'Exporting...' : 'Export CSV'}
          </button>
        </div>
      </div>

      {/* Users Table */}
      <div className="admin-table-card">
        <div className="admin-table-container">
          <table className="admin-table">
            <thead>
              <tr>
                <th onClick={() => handleSort('username')} className="sortable-th">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    User {sortBy === 'username' && (sortDir === 'asc' ? <IconArrowUp width={12} height={12} /> : <IconArrowDown width={12} height={12} />)}
                  </span>
                </th>
                <th>Email</th>
                <th onClick={() => handleSort('signUpMethod')} className="sortable-th">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    Auth Method {sortBy === 'signUpMethod' && (sortDir === 'asc' ? <IconArrowUp width={12} height={12} /> : <IconArrowDown width={12} height={12} />)}
                  </span>
                </th>
                <th onClick={() => handleSort('firstSignUpDate')} className="sortable-th">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    Joined {sortBy === 'firstSignUpDate' && (sortDir === 'asc' ? <IconArrowUp width={12} height={12} /> : <IconArrowDown width={12} height={12} />)}
                  </span>
                </th>
                <th>Subscription</th>
                <th onClick={() => handleSort('lastActive')} className="sortable-th">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    Last Active {sortBy === 'lastActive' && (sortDir === 'asc' ? <IconArrowUp width={12} height={12} /> : <IconArrowDown width={12} height={12} />)}
                  </span>
                </th>
                <th>Version</th>
                <th>Platform</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="8" style={{ textAlign: 'center', padding: '40px' }}>
                    <div style={{ color: 'var(--admin-text-muted)', fontSize: 13 }}>Loading user records...</div>
                  </td>
                </tr>
              ) : listError ? (
                <tr>
                  <td colSpan="8" style={{ textAlign: "center", padding: "40px" }}>
                    <span className="text-warning">{listError}</span>{" "}
                    <button className="link-button" onClick={fetchUsers}>Retry</button>
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan="8" style={{ textAlign: 'center', padding: '40px', color: 'var(--admin-text-muted)' }}>
                    No users found matching current filters.
                  </td>
                </tr>
              ) : (
                users.map(u => (
                  <tr
                    key={u.uid}
                    className={`user-row ${selectedUser?.uid === u.uid ? 'row-selected' : ''}`}
                    onClick={() => setSelectedUser(u)}
                  >
                    <td>
                      <div className="user-cell">
                        <div className={`user-avatar-sm ${getAvatarGradient(u.username)}`}>
                          {u.username ? u.username[0].toUpperCase() : 'U'}
                        </div>
                        <span className="user-name-text">{u.username || 'Anonymous'}</span>
                      </div>
                    </td>
                    <td className="email-cell">{u.email || 'No email registered'}</td>
                    <td>
                      <span className={`method-pill ${u.signUpMethod?.includes('Google') ? 'method-google' : 'method-email'}`}>
                        {u.signUpMethod?.includes('Google') ? 'Google' : 'Email'}
                      </span>
                    </td>
                    <td>
                      {u.firstSignUpDate
                        ? new Date(u.firstSignUpDate).toLocaleDateString()
                        : (u.createdAt ? new Date(u.createdAt).toLocaleDateString() : 'N/A')}
                    </td>
                    <td>
                      {u.isPremium ? (
                        <span className="badge-pill badge-premium">
                          <IconCrown width={11} height={11} /> {u.premiumPlanTier ? u.premiumPlanTier.toUpperCase() : 'PREMIUM'}
                        </span>
                      ) : (
                        <span className="badge-pill badge-free">Free</span>
                      )}
                    </td>
                    <td>
                      {u.lastActive ? new Date(u.lastActive).toLocaleDateString() : 'Never'}
                    </td>
                    <td>
                      <span className="version-pill">{u.appVersion ? `v${u.appVersion}` : '—'}</span>
                    </td>
                    <td>
                      <span className="platform-tag">
                        {u.platform === 'android' ? (
                          <><IconSmartphone width={13} height={13} /> Android</>
                        ) : (
                          <><IconGlobe width={13} height={13} /> Web</>
                        )}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="pagination-footer">
          <span className="pagination-info">
            Showing Page {pagination.page} of {pagination.totalPages} ({pagination.totalUsers} total users)
          </span>
          <div className="pagination-buttons">
            <button
              className="admin-btn admin-btn-secondary"
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
            >
              Previous
            </button>
            <button
              className="admin-btn admin-btn-secondary"
              onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))}
              disabled={page >= pagination.totalPages || loading}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Slide-out User Detail Panel */}
      {selectedUser && (
        <div className="user-detail-overlay" onClick={() => { setSelectedUser(null); setPremiumMessage({ text: '', type: '' }); }}>
          <div className="user-detail-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-header">
              <h3>User Profile</h3>
              <button className="close-drawer" onClick={() => { setSelectedUser(null); setPremiumMessage({ text: '', type: '' }); }}>✕</button>
            </div>

            <div className="drawer-body">
              <div className="drawer-avatar-section">
                <div className="drawer-avatar">
                  {selectedUser.username ? selectedUser.username[0].toUpperCase() : 'U'}
                </div>
                <h4 style={{ margin: '0 0 4px 0', fontSize: 16 }}>{selectedUser.username || 'Anonymous'}</h4>
                <p className="drawer-email">{selectedUser.email}</p>
                <div className="drawer-badges">
                  {selectedUser.isPremium ? (
                    <span className="badge-pill badge-premium"><IconCrown width={11} height={11} /> Premium Member</span>
                  ) : (
                    <span className="badge-pill badge-free">Free User</span>
                  )}
                  {selectedUser.role === 'admin' && (
                    <span className="badge-pill badge-admin"><IconShield width={11} height={11} /> Administrator</span>
                  )}
                </div>
              </div>

              <div className="drawer-field-group">
                <div className="drawer-field">
                  <span className="field-label">User UID</span>
                  <span className="field-value mono">{selectedUser.uid}</span>
                </div>
                <div className="drawer-field">
                  <span className="field-label">Sign-up Method</span>
                  <span className="field-value">{selectedUser.signUpMethod || 'Email/Password'}</span>
                </div>
                <div className="drawer-field">
                  <span className="field-label">First Sign-up Date</span>
                  <span className="field-value">
                    {selectedUser.firstSignUpDate ? new Date(selectedUser.firstSignUpDate).toLocaleString() : 'N/A'}
                  </span>
                </div>
                <div className="drawer-field">
                  <span className="field-label">Last Active</span>
                  <span className="field-value">
                    {selectedUser.lastActive ? new Date(selectedUser.lastActive).toLocaleString() : 'N/A'}
                  </span>
                </div>
                <div className="drawer-field">
                  <span className="field-label">Installed App Version</span>
                  <span className="field-value">{selectedUser.appVersion ? `v${selectedUser.appVersion}${selectedUser.appBuildCode ? ` (Build ${selectedUser.appBuildCode})` : ''}` : 'Unknown'}</span>
                </div>
                <div className="drawer-field">
                  <span className="field-label">Platform</span>
                  <span className="field-value">{selectedUser.platform || 'Unknown'}</span>
                </div>
                <div className="drawer-field">
                  <span className="field-label">Push Notification Delivery</span>
                  <span className="field-value">
                    {selectedUser.hasFcmToken ? (
                      <span style={{ color: 'var(--admin-success)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <IconCheck width={14} height={14} /> Ready (FCM Registered)
                      </span>
                    ) : (
                      <span style={{ color: 'var(--admin-text-muted)' }}>In-app alerts only</span>
                    )}
                  </span>
                </div>
                {selectedUser.isPremium && (
                  <>
                    <div className="drawer-field">
                      <span className="field-label">Plan Tier</span>
                      <span className="field-value text-gold">{selectedUser.premiumPlanTier || 'Unspecified'}</span>
                    </div>
                    <div className="drawer-field">
                      <span className="field-label">Subscription Status</span>
                      <span className="field-value">
                        {selectedUser.subscriptionStatus || 'Active'}
                        {selectedUser.cancelAtCycleEnd ? ' · ends at renewal' : ''}
                      </span>
                    </div>
                    <div className="drawer-field">
                      <span className="field-label">Paid Through</span>
                      <span className="field-value">
                        {{ google_play: 'Google Play', razorpay: 'Razorpay (web)', manual: 'Complimentary (admin)' }[selectedUser.paymentProvider] || 'Unknown'}
                      </span>
                    </div>
                    {selectedUser.playExpiryTime && (
                      <div className="drawer-field">
                        <span className="field-label">Play Renews / Expires</span>
                        <span className="field-value">{new Date(selectedUser.playExpiryTime).toLocaleString()}</span>
                      </div>
                    )}
                  </>
                )}
                {!selectedUser.isPremium && selectedUser.trialActivationDate && (
                  <div className="drawer-field">
                    <span className="field-label">Trial Started</span>
                    <span className="field-value">{new Date(selectedUser.trialActivationDate).toLocaleString()}</span>
                  </div>
                )}
              </div>

              <div className="drawer-actions">
                <div className="field-label" style={{ marginBottom: 8 }}>Premium access</div>
                {isPaidSubscription(selectedUser) ? (
                  <p className="drawer-note">
                    This is a paid {selectedUser.paymentProvider === 'google_play' ? 'Google Play' : 'Razorpay'} subscription.
                    Refunds and cancellations are done in {selectedUser.paymentProvider === 'google_play' ? 'Play Console → Order management' : 'the Razorpay dashboard'}.
                  </p>
                ) : selectedUser.isPremium ? (
                  <button className="admin-btn admin-btn-secondary" disabled={premiumBusy} onClick={() => handlePremiumAction('revoke')}>
                    {premiumBusy ? 'Working…' : 'Remove complimentary Premium'}
                  </button>
                ) : (
                  <button className="admin-btn admin-btn-primary" disabled={premiumBusy} onClick={() => handlePremiumAction('grant')}>
                    <IconCrown width={14} height={14} /> {premiumBusy ? 'Working…' : 'Grant complimentary Premium'}
                  </button>
                )}
                {premiumMessage.text && (
                  <p className={`drawer-note ${premiumMessage.type === 'error' ? 'text-warning' : 'positive'}`} role="status">{premiumMessage.text}</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
