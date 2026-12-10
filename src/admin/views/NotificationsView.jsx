import { useState, useEffect } from 'react';
import { adminApi } from '../adminApi';
import { ADMIN_CONFIG } from '../adminConfig';
import {
  IconSend,
  IconRefresh,
  IconCrown,
  IconUsers,
  IconCalendar,
  IconCheck,
  IconAlert,
} from '../icons';

export default function NotificationsView() {
  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  // Form states
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [deepLink, setDeepLink] = useState('');
  const [audience, setAudience] = useState('all'); // all | premium | free | specific | version | outdated
  const [messageKind, setMessageKind] = useState('announcement'); // announcement | update

  // "App update": goes to app users on an older version, and tapping it opens the Google Play page
  const switchKind = (kind) => {
    setMessageKind(kind);
    if (kind === 'update') {
      setAudience('outdated');
      setVersionFilter(ADMIN_CONFIG.appVersion);
      setDeepLink('update');
      if (!title.trim()) setTitle('A new update is ready');
      if (!body.trim()) setBody(`Monthly Planner ${ADMIN_CONFIG.appVersion} is on Google Play with new features and fixes. Tap to update.`);
    } else {
      setAudience('all');
      setDeepLink('');
    }
  };
  const [targetUserId, setTargetUserId] = useState('');
  const [versionFilter, setVersionFilter] = useState(ADMIN_CONFIG.appVersion);
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');

  // Confirmation modal states
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [recipientEstimate, setRecipientEstimate] = useState(null);
  const [estimating, setEstimating] = useState(false);
  const [sending, setSending] = useState(false);
  const [toastMessage, setToastMessage] = useState({ text: '', type: '' });

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const list = await adminApi.getNotificationHistory();
      setHistory(list || []);
    } catch (err) {
      console.error('Failed to load notification history:', err);
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const handleCancelScheduled = async (item) => {
    if (!window.confirm(`Cancel the scheduled notification "${item.title}"?`)) return;
    try {
      await adminApi.cancelScheduledNotification(item.id);
      setToastMessage({ text: 'Scheduled notification cancelled.', type: 'success' });
    } catch (err) {
      setToastMessage({ text: `Could not cancel: ${err.message}`, type: 'error' });
    }
    loadHistory();
  };

  const handleOpenConfirm = async (e) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      setToastMessage({ text: 'Please fill in both title and body.', type: 'error' });
      return;
    }

    setEstimating(true);
    setShowConfirmModal(true);
    try {
      const estimate = await adminApi.estimateNotificationRecipients({
        audience,
        targetUserId: targetUserId.trim(),
        versionFilter: versionFilter.trim()
      });
      setRecipientEstimate(estimate);
    } catch (err) {
      console.error('Error estimating recipients:', err);
      setRecipientEstimate({ totalRecipients: '?', nativePushRecipients: '?', inAppRecipients: '?' });
    } finally {
      setEstimating(false);
    }
  };

  const handleExecuteSend = async () => {
    setSending(true);
    setToastMessage({ text: '', type: '' });
    try {
      await adminApi.sendNotification({
        title: title.trim(),
        body: body.trim(),
        imageUrl: imageUrl.trim() || null,
        deepLink: deepLink.trim() || null,
        audience,
        targetUserId: targetUserId.trim() || null,
        versionFilter: versionFilter.trim() || null,
        // datetime-local has no time zone; convert using this browser's zone before sending.
        scheduledFor: isScheduled && scheduledFor ? new Date(scheduledFor).toISOString() : null
      });

      setToastMessage({
        text: isScheduled ? 'Notification scheduled successfully!' : 'Notification dispatched to devices!',
        type: 'success'
      });

      // Reset form
      setTitle('');
      setBody('');
      setImageUrl('');
      setDeepLink('');
      setMessageKind('announcement');
      setAudience('all');
      setIsScheduled(false);
      setScheduledFor('');
      setShowConfirmModal(false);

      // Refresh history
      loadHistory();
    } catch (err) {
      setToastMessage({ text: `Failed to send: ${err.message}`, type: 'error' });
      setShowConfirmModal(false);
      // The server may have stored it even if the response was lost; show the real state.
      loadHistory();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="admin-view notifications-view">
      <div className="view-header">
        <div>
          <h2 className="view-title">Push Notification Dispatcher</h2>
          <p className="view-subtitle">
            Send real-time native FCM notifications and in-app alerts to Android and Web users.
          </p>
        </div>
      </div>

      {toastMessage.text && (
        <div className={`status-toast ${toastMessage.type}`}>
          {toastMessage.type === 'success' ? <IconCheck width={16} height={16} /> : <IconAlert width={16} height={16} />}
          <span>{toastMessage.text}</span>
        </div>
      )}

      <div className="notifications-grid">
        {/* Compose Form */}
        <div className="compose-card">
          <h3 className="card-heading">Compose Announcement</h3>
          <form onSubmit={handleOpenConfirm}>
            <div className="form-group">
              <label>Message Type</label>
              <div className="audience-pill-selector">
                {[
                  { id: 'announcement', label: 'Announcement' },
                  { id: 'update', label: 'App update' }
                ].map(opt => (
                  <button key={opt.id} type="button" className={`audience-pill ${messageKind === opt.id ? 'active' : ''}`} onClick={() => switchKind(opt.id)}>
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
              {messageKind === 'update' && (
                <p style={{ fontSize: 12, color: 'var(--admin-text-muted)', margin: '8px 0 0' }}>
                  Sent to app users whose installed version is older than the version below. Tapping the notification (or “Update now” in the app) opens the Google Play page.
                </p>
              )}
            </div>

            {messageKind === 'update' ? (
              <div className="form-group">
                <label>Latest Version</label>
                <input type="text" placeholder="e.g. 1.0.13" value={versionFilter} onChange={(e) => setVersionFilter(e.target.value)} required />
              </div>
            ) : (
            <div className="form-group">
              <label>Audience Target</label>
              <div className="audience-pill-selector">
                {[
                  { id: 'all', label: 'All Users', icon: <IconUsers width={13} height={13} /> },
                  { id: 'premium', label: 'Premium Only', icon: <IconCrown width={13} height={13} /> },
                  { id: 'free', label: 'Free Users Only' },
                  { id: 'version', label: 'By Version' },
                  { id: 'specific', label: 'Specific User' }
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`audience-pill ${audience === opt.id ? 'active' : ''}`}
                    onClick={() => setAudience(opt.id)}
                  >
                    {opt.icon}
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
            )}

            {audience === 'specific' && (
              <div className="form-group">
                <label>User Email or UID</label>
                <input
                  type="text"
                  placeholder="e.g. user@example.com or uid123"
                  value={targetUserId}
                  onChange={(e) => setTargetUserId(e.target.value)}
                  required
                />
              </div>
            )}

            {audience === 'version' && (
              <div className="form-group">
                <label>Target App Version</label>
                <input
                  type="text"
                  placeholder="e.g. 1.0.4"
                  value={versionFilter}
                  onChange={(e) => setVersionFilter(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="form-group">
              <label>Notification Title</label>
              <input
                type="text"
                placeholder="e.g. New Habit Tracker Update Available!"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                required
              />
            </div>

            <div className="form-group">
              <label>Notification Body</label>
              <textarea
                rows={3}
                placeholder="e.g. Check out the updated monthly matrix, brand-new habit streak badges, and performance fixes."
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={240}
                required
              />
            </div>

            <div className="form-row-two">
              <div className="form-group">
                <label>Optional Image URL</label>
                <input
                  type="url"
                  placeholder="https://example.com/banner.png"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>Deep Link Screen</label>
                <input
                  disabled={messageKind === 'update'}
                  type="text"
                  placeholder="e.g. habits, matrix, workout"
                  value={deepLink}
                  onChange={(e) => setDeepLink(e.target.value)}
                />
              </div>
            </div>

            <div className="form-group schedule-toggle-row">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={isScheduled}
                  onChange={(e) => setIsScheduled(e.target.checked)}
                />
                Schedule for future delivery
              </label>

              {isScheduled && (
                <input
                  type="datetime-local"
                  value={scheduledFor}
                  onChange={(e) => setScheduledFor(e.target.value)}
                  required
                />
              )}
            </div>

            <div className="form-actions" style={{ marginTop: 18 }}>
              <button type="submit" className="admin-btn admin-btn-primary">
                <IconSend width={14} height={14} /> Review & Dispatch
              </button>
            </div>
          </form>
        </div>

        {/* Live Device Preview */}
        <div className="preview-card">
          <h3 className="card-heading">Device Notification Preview</h3>
          <div className="device-mockup">
            <div className="device-screen">
              <div className="notification-banner">
                <div className="banner-app-info">
                  <span className="app-icon-mini">
                    <IconCalendar width={11} height={11} />
                  </span>
                  <span style={{ fontWeight: 600, color: '#f4f4f5' }}>Monthly Planner</span>
                  <span style={{ opacity: 0.4 }}>•</span>
                  <span>just now</span>
                </div>
                <div className="banner-content">
                  <h4 className="banner-title">{title || 'Notification Title Preview'}</h4>
                  <p className="banner-body">{body || 'Notification message text will render here with full typography styling.'}</p>
                </div>
                {imageUrl && (
                  <div className="banner-image-preview">
                    <img key={imageUrl} src={imageUrl} alt="preview" onError={(e) => { e.target.style.display = 'none'; }} />
                  </div>
                )}
              </div>
            </div>
          </div>
          <p className="preview-caption">
            Simulated Android 13+ native Heads-Up notification banner.
          </p>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="admin-modal-overlay">
          <div className="admin-modal-card">
            <h3>Confirm Broadcast Dispatch</h3>
            <p style={{ color: 'var(--admin-text-muted)', fontSize: 13, marginTop: 4 }}>
              You are about to broadcast the following notification to users:
            </p>

            <div className="confirm-summary-box">
              <div>
                <strong>Audience:</strong> {audience.toUpperCase()}
                {audience === 'version' && versionFilter ? ` (v${versionFilter})` : ''}
                {audience === 'outdated' && versionFilter ? ` (older than v${versionFilter})` : ''}
                {audience === 'specific' && targetUserId ? ` (${targetUserId})` : ''}
              </div>
              <div><strong>Title:</strong> {title}</div>
              <div><strong>Body:</strong> {body}</div>
              {estimating ? (
                <div style={{ color: 'var(--admin-text-muted)' }}>Calculating target recipients...</div>
              ) : (
                <div className="recipient-count-callout">
                  Target: {recipientEstimate?.totalRecipients || 0} users ({recipientEstimate?.nativePushRecipients || 0} native Android push tokens)
                </div>
              )}
            </div>

            <p className="rate-limit-notice">
              Broadcasts are protected with rate-limiting cooldown to prevent accidental duplicate sends.
            </p>

            <div className="modal-actions">
              <button
                className="admin-btn admin-btn-secondary"
                onClick={() => setShowConfirmModal(false)}
                disabled={sending}
              >
                Cancel
              </button>
              <button
                className="admin-btn admin-btn-primary"
                onClick={handleExecuteSend}
                disabled={sending || estimating}
              >
                {sending ? 'Dispatching...' : `Confirm & Send to ${recipientEstimate?.totalRecipients || ''} Users`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sent Notifications History Table */}
      <div className="admin-table-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h3 className="card-heading" style={{ margin: 0 }}>Sent Notification History</h3>
          <button className="admin-btn admin-btn-secondary" onClick={loadHistory} disabled={loadingHistory}>
            <IconRefresh width={13} height={13} />
            {loadingHistory ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        <div className="admin-table-container">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Date / Time</th>
                <th>Title & Message</th>
                <th>Audience</th>
                <th>Delivered</th>
                <th>Status</th>
                <th>Sent By</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {loadingHistory ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '30px', color: 'var(--admin-text-muted)' }}>
                    Loading history records...
                  </td>
                </tr>
              ) : history.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '30px', color: 'var(--admin-text-muted)' }}>
                    No notifications sent yet.
                  </td>
                </tr>
              ) : (
                history.map((item) => (
                  <tr key={item.id}>
                    <td>
                      {item.status === 'scheduled' && item.scheduledFor
                        ? <>Scheduled for<br />{new Date(item.scheduledFor).toLocaleString()}</>
                        : new Date(item.sentAt || item.createdAt).toLocaleString()}
                    </td>
                    <td>
                      <div>
                        <strong style={{ color: 'var(--admin-text-main)' }}>{item.title}</strong>
                        <p style={{ margin: '2px 0 0 0', fontSize: 12, color: 'var(--admin-text-muted)' }}>{item.body}</p>
                      </div>
                    </td>
                    <td>
                      <span className="badge-pill badge-free">{item.audience}</span>
                    </td>
                    <td>
                      {item.status === 'scheduled' || item.status === 'sending' || item.status === 'cancelled' ? '—' : (
                        <span title={item.errorSummary || ''}>
                          {item.deliveredCount ?? 0} push{item.fcmTokensCount ? ` / ${item.fcmTokensCount}` : ''}
                          {item.inAppDelivered !== undefined && <><br /><span style={{ fontSize: 11, color: 'var(--admin-text-muted)' }}>{item.inAppDelivered} in-app</span></>}
                          {item.deadTokensRemoved > 0 && <><br /><span style={{ fontSize: 11, color: 'var(--admin-text-muted)' }}>{item.deadTokensRemoved} stale devices removed</span></>}
                        </span>
                      )}
                    </td>
                    <td>
                      {(() => {
                        const st = item.status || 'delivered';
                        const pending = st === 'scheduled' || st === 'sending';
                        const bad = st === 'failed' || st === 'cancelled';
                        return (
                          <span className={`badge-pill ${pending ? 'badge-scheduled' : bad ? 'badge-outdated' : 'badge-live'}`} title={item.errorSummary || ''}>
                            {pending ? <IconCalendar width={11} height={11} /> : bad ? null : <IconCheck width={11} height={11} />}
                            {st}
                          </span>
                        );
                      })()}
                    </td>
                    <td>{item.sentBy || 'Admin'}</td>
                    <td>
                      {item.status === 'scheduled' && (
                        <button className="link-button" onClick={() => handleCancelScheduled(item)}>Cancel</button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
