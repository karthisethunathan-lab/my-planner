import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../adminApi';
import { ADMIN_CONFIG } from '../adminConfig';
import { fmtDateTime } from '../format';
import { IconSend, IconCalendar } from '../icons';

const AUDIENCES = [
  ['all', 'Everyone'], ['premium', 'Premium'], ['free', 'Free'], ['version', 'One version'], ['specific', 'One person'],
];
const AUDIENCE_LABEL = { all: 'Everyone', premium: 'Premium', free: 'Free', version: 'Version', specific: 'One person', outdated: 'Older versions' };
const STATUS = {
  delivered: ['Sent', 'is-ok'], sent: ['Sent', 'is-ok'], scheduled: ['Scheduled', 'is-trial'], sending: ['Sending', 'is-trial'],
  failed: ['Failed', 'is-bad'], cancelled: ['Cancelled', ''],
};

const blank = { kind: 'announcement', audience: 'all', target: '', version: ADMIN_CONFIG.appVersion, title: '', body: '', imageUrl: '', deepLink: '', scheduled: false, when: '' };

function updateDraft() {
  return {
    ...blank, kind: 'update', audience: 'outdated', deepLink: 'update',
    title: 'A new update is ready',
    body: `Monthly Planner ${ADMIN_CONFIG.appVersion} is on Google Play with new features and fixes. Tap to update.`,
  };
}

/** A user page or the Versions page can hand over a target before opening this page. */
function initialDraft() {
  const target = sessionStorage.getItem('ad_notify_target');
  const kind = sessionStorage.getItem('ad_notify_kind');
  sessionStorage.removeItem('ad_notify_target');
  sessionStorage.removeItem('ad_notify_kind');
  if (kind === 'update') return updateDraft();
  if (target) return { ...blank, audience: 'specific', target };
  return blank;
}

export default function NotificationsPage() {
  const [f, setF] = useState(initialDraft);
  const [history, setHistory] = useState(null);
  const [histError, setHistError] = useState('');
  const [confirm, setConfirm] = useState(null); // { estimate, loading }
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(null); // { ok, text }

  const set = (patch) => setF((prev) => ({ ...prev, ...patch }));

  const fetchHistory = useCallback(() => adminApi.getNotificationHistory()
    .then((list) => { setHistory(list); setHistError(''); })
    .catch((e) => setHistError(e.message || 'Could not load history.')), []);
  useEffect(() => { fetchHistory(); }, [fetchHistory]);

  const filter = () => ({ audience: f.audience, targetUserId: f.target.trim(), versionFilter: f.version.trim() });

  const review = async (e) => {
    e.preventDefault();
    setNotice(null);
    setConfirm({ loading: true });
    try {
      setConfirm({ loading: false, estimate: await adminApi.estimateNotificationRecipients(filter()) });
    } catch (err) {
      setConfirm({ loading: false, error: err.message });
    }
  };

  const send = async () => {
    setSending(true);
    try {
      await adminApi.sendNotification({
        title: f.title.trim(), body: f.body.trim(),
        imageUrl: f.imageUrl.trim() || null, deepLink: f.deepLink.trim() || null,
        audience: f.audience, targetUserId: f.target.trim() || null, versionFilter: f.version.trim() || null,
        // datetime-local has no time zone: convert with this browser's zone
        scheduledFor: f.scheduled && f.when ? new Date(f.when).toISOString() : null,
      });
      setNotice({ ok: true, text: f.scheduled ? 'Scheduled.' : 'Sent.' });
      setF(blank);
    } catch (err) {
      setNotice({ ok: false, text: `Not sent: ${err.message}` });
    } finally {
      setConfirm(null);
      setSending(false);
      fetchHistory(); // the server may have stored it even if the reply was lost
    }
  };

  const cancelScheduled = async (item) => {
    if (!window.confirm(`Cancel the scheduled notification "${item.title}"?`)) return;
    try { await adminApi.cancelScheduledNotification(item.id); setNotice({ ok: true, text: 'Scheduled notification cancelled.' }); }
    catch (err) { setNotice({ ok: false, text: `Could not cancel: ${err.message}` }); }
    fetchHistory();
  };

  const audienceText = f.kind === 'update' ? `app users older than ${f.version}`
    : f.audience === 'specific' ? f.target || 'one person'
      : f.audience === 'version' ? `version ${f.version}` : AUDIENCE_LABEL[f.audience].toLowerCase();

  return (
    <div className="ad-stack">
      {notice && <div className={`ad-notice ${notice.ok ? 'ad-notice-ok' : 'ad-notice-error'}`} role="status"><span>{notice.text}</span></div>}

      <div className="ad-two ad-two-wide">
        <section className="ad-card">
          <div className="ad-card-head"><h3>New notification</h3></div>
          <form className="ad-form" onSubmit={review}>
            <div className="ad-filter-chips" role="group" aria-label="Type">
              <button type="button" className={`ad-fchip ${f.kind === 'announcement' ? 'is-active' : ''}`} aria-pressed={f.kind === 'announcement'} onClick={() => set({ kind: 'announcement', audience: 'all', deepLink: '' })}>Announcement</button>
              <button type="button" className={`ad-fchip ${f.kind === 'update' ? 'is-active' : ''}`} aria-pressed={f.kind === 'update'} onClick={() => setF((prev) => { const u = updateDraft(); return { ...u, title: prev.title || u.title, body: prev.body || u.body, imageUrl: prev.imageUrl }; })}>Update reminder</button>
            </div>

            {f.kind === 'update' ? (
              <label className="ad-field"><span>Users on versions older than</span>
                <input className="ad-input" value={f.version} onChange={(e) => set({ version: e.target.value })} required />
                <small className="ad-muted">Tapping it opens Google Play.</small>
              </label>
            ) : (
              <div className="ad-field"><span>Send to</span>
                <div className="ad-filter-chips" role="group" aria-label="Audience">
                  {AUDIENCES.map(([id, l]) => <button type="button" key={id} className={`ad-fchip ${f.audience === id ? 'is-active' : ''}`} aria-pressed={f.audience === id} onClick={() => set({ audience: id })}>{l}</button>)}
                </div>
              </div>
            )}
            {f.kind !== 'update' && f.audience === 'specific' && (
              <label className="ad-field"><span>Email or user ID</span><input className="ad-input" value={f.target} onChange={(e) => set({ target: e.target.value })} required /></label>
            )}
            {f.kind !== 'update' && f.audience === 'version' && (
              <label className="ad-field"><span>App version</span><input className="ad-input" value={f.version} onChange={(e) => set({ version: e.target.value })} placeholder="e.g. 1.0.16" required /></label>
            )}

            <label className="ad-field"><span>Title <em className="ad-muted">{f.title.length}/80</em></span>
              <input className="ad-input" value={f.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} required />
            </label>
            <label className="ad-field"><span>Message <em className="ad-muted">{f.body.length}/240</em></span>
              <textarea className="ad-input" rows={3} value={f.body} maxLength={240} onChange={(e) => set({ body: e.target.value })} required />
            </label>
            <details className="ad-details">
              <summary>More options</summary>
              <label className="ad-field"><span>Image URL</span><input className="ad-input" type="url" value={f.imageUrl} onChange={(e) => set({ imageUrl: e.target.value })} placeholder="https://…" /></label>
              <label className="ad-field"><span>Open screen</span><input className="ad-input" value={f.deepLink} disabled={f.kind === 'update'} onChange={(e) => set({ deepLink: e.target.value })} placeholder="e.g. habits, matrix, workout" /></label>
            </details>
            <label className="ad-check"><input type="checkbox" checked={f.scheduled} onChange={(e) => set({ scheduled: e.target.checked })} />Schedule for later</label>
            {f.scheduled && <input className="ad-input" type="datetime-local" value={f.when} onChange={(e) => set({ when: e.target.value })} required aria-label="Send at" />}
            <div className="ad-form-row"><button type="submit" className="ad-btn ad-btn-primary"><IconSend width={14} height={14} />Review and send</button></div>
          </form>
        </section>

        <section className="ad-card">
          <div className="ad-card-head"><h3>Preview</h3><span className="ad-muted">Android</span></div>
          <div className="ad-phone">
            <div className="ad-push">
              <div className="ad-push-app"><img src="/favicon.png" alt="" width="16" height="16" />Monthly Planner · now</div>
              <strong>{f.title || 'Title'}</strong>
              <p>{f.body || 'Your message appears here.'}</p>
              {f.imageUrl && <img className="ad-push-img" src={f.imageUrl} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
            </div>
          </div>
          <p className="ad-muted ad-small">Website users and people without push see it inside the app.</p>
        </section>
      </div>

      <section className="ad-card ad-card-flush">
        <div className="ad-card-head ad-pad"><h3>Sent and scheduled</h3></div>
        {histError && <div className="ad-notice ad-notice-error"><span>{histError}</span></div>}
        {!history ? <div className="ad-loading">Loading…</div> : history.length === 0 ? <p className="ad-empty">Nothing sent yet.</p> : (
          <ul className="ad-hlist">
            {history.map((h) => {
              const [label, cls] = STATUS[h.status || 'delivered'] || [h.status, ''];
              const pending = h.status === 'scheduled' || h.status === 'sending' || h.status === 'cancelled';
              return (
                <li key={h.id}>
                  <div className="ad-hlist-main">
                    <strong>{h.title}</strong>
                    <span className="ad-muted ad-small">{h.body}</span>
                  </div>
                  <div className="ad-hlist-meta">
                    <span className="ad-chips"><span className={`ad-chip ${cls}`}>{h.status === 'scheduled' && <IconCalendar width={11} height={11} />}{label}</span><span className="ad-chip">{AUDIENCE_LABEL[h.audience] || h.audience}</span></span>
                    <span className="ad-muted ad-small">
                      {h.status === 'scheduled' ? `for ${fmtDateTime(h.scheduledFor)}` : fmtDateTime(h.sentAt || h.createdAt)}
                      {!pending && ` · ${h.deliveredCount ?? 0} push${h.inAppDelivered !== undefined ? ` · ${h.inAppDelivered} in-app` : ''}`}
                    </span>
                    {h.errorSummary && <span className="ad-small ad-warn-text">{h.errorSummary}</span>}
                    {h.status === 'scheduled' && <button className="ad-btn ad-btn-sm" onClick={() => cancelScheduled(h)}>Cancel</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {confirm && (
        <div className="ad-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ad-send-title">
          <div className="ad-modal">
            <h2 id="ad-send-title">{f.scheduled ? 'Schedule this notification?' : 'Send this notification?'}</h2>
            <p><strong>{f.title}</strong><br />{f.body}</p>
            <p className="ad-muted">To {audienceText}{f.scheduled && f.when ? `, on ${fmtDateTime(f.when)}` : ''}.</p>
            {confirm.loading ? <p className="ad-muted">Counting recipients…</p>
              : confirm.error ? <p className="ad-modal-error">{confirm.error}</p>
                : <p className="ad-callout">{confirm.estimate.totalRecipients} people · {confirm.estimate.nativePushRecipients} by push, the rest in the app</p>}
            <div className="ad-modal-actions">
              <button className="ad-btn" onClick={() => setConfirm(null)} disabled={sending}>Cancel</button>
              <button className="ad-btn ad-btn-primary" onClick={send} disabled={sending || confirm.loading || !!confirm.error || !confirm.estimate?.totalRecipients}>
                {sending ? 'Sending…' : f.scheduled ? 'Schedule' : `Send to ${confirm.estimate?.totalRecipients ?? ''}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
