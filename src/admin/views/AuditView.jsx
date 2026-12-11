import { useEffect, useState } from 'react';
import { adminApi } from '../adminApi';

const LABELS = {
  'admin.grant': 'Admin access granted',
  'admin.revoke': 'Admin access removed',
  'premium.grant': 'Complimentary Premium given',
  'premium.revoke': 'Complimentary Premium removed',
  grant_premium: 'Complimentary Premium given',
  revoke_premium: 'Complimentary Premium removed',
  'notification.send': 'Notification sent',
  'notification.schedule': 'Notification scheduled',
  'notification.cancel': 'Scheduled notification cancelled',
  'review.reply': 'Replied to a review',
  'build.register': 'Build registered',
};

function describe(e) {
  const d = e.details || {};
  if (e.action?.startsWith('notification.') && d.title) return `“${d.title}” · ${d.audience || 'all'}${d.delivered != null ? ` · ${d.delivered} delivered` : ''}`;
  if (e.action?.startsWith('premium.')) return [d.planTier, d.reason].filter(Boolean).join(' · ');
  if (e.action === 'build.register') return `${d.versionName} (${d.versionCode})`;
  if (e.reason) return e.reason;
  return '';
}

export default function AuditView({ currentUid }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi.getAuditLog().then(setEntries).catch(err => setError(err.message || 'Could not load the admin log.'));
  }, []);

  if (error) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span></div>;
  if (!entries) return <div className="ad-loading">Loading…</div>;

  return (
    <section className="ad-card">
      <div className="ad-card-head"><h3>Admin actions</h3><span className="ad-muted">Recorded by the server, can't be edited</span></div>
      {entries.length === 0 ? <p className="ad-empty">No admin actions recorded yet.</p> : (
        <ul className="ad-log">
          {entries.map(e => {
            const by = e.actor === 'cli' ? 'Command line' : (e.actor === currentUid || e.by ? 'You' : 'Another admin');
            return (
              <li key={e.id}>
                <div><strong>{LABELS[e.action] || e.action}</strong><span className="ad-muted">{describe(e)}</span></div>
                <div className="ad-log-meta"><span>{by}</span><time dateTime={e.at}>{new Date(e.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time></div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
