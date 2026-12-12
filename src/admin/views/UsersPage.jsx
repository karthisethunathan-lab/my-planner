import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { adminApi } from '../adminApi';
import { toDate, timeAgo, fmtDate, daysSince, sourceOf, PROVIDERS, platformLabel } from '../format';
import { IconSearch, IconCrown, IconSend, IconRefresh } from '../icons';

const FILTERS = [
  ['all', 'All'], ['premium', 'Premium'], ['trial', 'On trial'], ['free', 'Free'],
  ['android', 'Android'], ['web', 'Web'], ['inactive', 'Inactive 30+ days'],
];
const SORTS = [['new', 'Newest first'], ['active', 'Recently active'], ['name', 'Name']];

const signedUpOf = (u) => toDate(u.firstSignUpDate || u.createdAt);
const onTrial = (u) => !u.isPremium && daysSince(u.trialActivationDate) < 3;

function matches(u, filter) {
  switch (filter) {
    case 'premium': return u.isPremium;
    case 'trial': return onTrial(u);
    case 'free': return !u.isPremium && !onTrial(u);
    case 'android': return u.platform === 'android';
    case 'web': return u.platform === 'web';
    case 'inactive': return daysSince(u.lastActive) >= 30;
    default: return true;
  }
}

function Chips({ u }) {
  return (
    <span className="ad-chips">
      {u.isPremium && <span className="ad-chip is-premium"><IconCrown width={11} height={11} />{u.premiumPlanTier === 'monthly' ? 'Monthly' : u.premiumPlanTier === 'yearly' ? 'Yearly' : u.premiumPlanTier === 'lifetime' ? 'Lifetime' : 'Premium'}</span>}
      {onTrial(u) && <span className="ad-chip is-trial">Trial</span>}
      {u.cancelAtCycleEnd && u.isPremium && <span className="ad-chip is-warn">Cancelling</span>}
      <span className="ad-chip">{platformLabel(u.platform)}{u.appVersion ? ` ${u.appVersion}` : ''}</span>
    </span>
  );
}

function Row({ label, children }) {
  return <div className="ad-dl-row"><dt>{label}</dt><dd>{children}</dd></div>;
}

function UserPanel({ user, onClose, onChanged, onNotify }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [plan, setPlan] = useState('yearly');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const closeRef = useRef(null);

  const load = useCallback(() => adminApi.getUserDetail(user.uid)
    .then((d) => { setDetail(d); setError(''); })
    .catch((e) => setError(e.message)), [user.uid]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const changePremium = async (action) => {
    setBusy(true); setError(''); setNotice('');
    try {
      await adminApi.setUserPremium(user.uid, action, { planTier: plan, reason: reason.trim() });
      setNotice(action === 'grant' ? 'Complimentary Premium given.' : 'Complimentary Premium removed.');
      setReason('');
      await load();
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const d = detail;
  const p = d?.premium;
  const paid = p?.isPremium && (p.provider === 'google_play' || p.provider === 'razorpay');

  return (
    <div className="ad-drawer-backdrop" onClick={onClose}>
      <aside className="ad-drawer" role="dialog" aria-modal="true" aria-labelledby="ad-user-title" onClick={(e) => e.stopPropagation()}>
        <header className="ad-drawer-head">
          <span className="ad-avatar" aria-hidden="true">{(user.username || user.email || '?')[0].toUpperCase()}</span>
          <div className="ad-drawer-title">
            <h2 id="ad-user-title">{user.username || 'User'}</h2>
            <span className="ad-muted">{user.email || 'No email'}</span>
          </div>
          <button ref={closeRef} className="ad-icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </header>

        <div className="ad-drawer-body">
          {error && <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span></div>}
          {notice && <div className="ad-notice ad-notice-ok" role="status"><span>{notice}</span></div>}
          {!d && !error && <div className="ad-loading">Loading…</div>}
          {d && (
            <>
              <section>
                <h3 className="ad-h3">Account</h3>
                <dl className="ad-dl">
                  <Row label="Signed up">{fmtDate(d.signedUp)}{d.signUpMethod ? ` · ${d.signUpMethod}` : ''}</Row>
                  <Row label="Last active">{timeAgo(d.lastActive)}</Row>
                  <Row label="Days active (30 d)">{d.activeDays30}</Row>
                  <Row label="Device">{platformLabel(d.platform)}{d.appVersion ? ` · ${d.appVersion}` : ''}</Row>
                  <Row label="Notifications">{d.hasPush ? 'Push on' : 'In-app only'}</Row>
                  <Row label="Set up habits">{d.setUpHabits ? 'Yes' : 'Not yet'}</Row>
                  <Row label="Came from">{sourceOf({ referral: d.referral, platform: d.platform })}{d.referral?.code ? ` (${d.referral.code})` : ''}</Row>
                  <Row label="Friends">{d.friends}</Row>
                </dl>
              </section>

              <section>
                <h3 className="ad-h3">Premium</h3>
                <dl className="ad-dl">
                  <Row label="Status">{p.isPremium ? `Active · ${p.plan || 'plan unknown'}` : (p.status === 'revoked' ? 'Removed' : 'Free')}</Row>
                  {p.provider && <Row label="Paid through">{PROVIDERS[p.provider] || p.provider}</Row>}
                  {p.since && <Row label="Since">{fmtDate(p.since)}</Row>}
                  {p.expires && <Row label="Renews / ends">{fmtDate(p.expires)}</Row>}
                  {p.cancelAtPeriodEnd && <Row label="Cancelling">At the end of the period</Row>}
                  {p.cancelled && <Row label="Cancelled">{fmtDate(p.cancelled)}</Row>}
                  {p.trialStarted && <Row label="Trial started">{fmtDate(p.trialStarted)}</Row>}
                </dl>
                {paid ? (
                  <p className="ad-muted ad-small">Paid subscription: cancel or refund it in {PROVIDERS[p.provider]}.</p>
                ) : p.isPremium ? (
                  <div className="ad-form-row">
                    <input className="ad-input" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
                    <button className="ad-btn ad-btn-danger" disabled={busy} onClick={() => changePremium('revoke')}>{busy ? 'Working…' : 'Remove Premium'}</button>
                  </div>
                ) : (
                  <div className="ad-form-row">
                    <select className="ad-input ad-input-sm" value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="Plan">
                      <option value="yearly">Yearly</option>
                      <option value="monthly">Monthly</option>
                      <option value="lifetime">Lifetime</option>
                    </select>
                    <input className="ad-input" placeholder="Reason, e.g. support case" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
                    <button className="ad-btn ad-btn-primary" disabled={busy} onClick={() => changePremium('grant')}>{busy ? 'Working…' : 'Give Premium'}</button>
                  </div>
                )}
                {!paid && <p className="ad-muted ad-small">Asks you to confirm with Google. Logged in the Admin log.</p>}
              </section>

              <section>
                <h3 className="ad-h3">Recent errors</h3>
                {d.errors.length === 0 ? <p className="ad-muted ad-small">None reported.</p> : (
                  <ul className="ad-mini-list">
                    {d.errors.map((e, i) => (
                      <li key={i}><strong>{e.message || e.type}</strong><span className="ad-muted">{timeAgo(e.at)}{e.version ? ` · ${e.version}` : ''}{e.status === 'resolved' ? ' · fixed' : ''}</span></li>
                    ))}
                  </ul>
                )}
              </section>

              <div className="ad-drawer-actions">
                <button className="ad-btn" onClick={() => onNotify(user)}><IconSend width={14} height={14} />Send a notification</button>
              </div>
              <p className="ad-muted ad-small">User ID {user.uid}. Habit content is private and not shown here.</p>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

export default function UsersPage({ onOpen, openUser, onOpenedUser }) {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('new');
  const [open, setOpen] = useState(openUser || null);
  // A person picked in Ctrl+K search while this page is already showing
  const [lastAsked, setLastAsked] = useState(openUser);
  if (openUser && openUser !== lastAsked) { setLastAsked(openUser); setOpen(openUser); }
  const [limit, setLimit] = useState(50);

  const fetchUsers = useCallback(() => adminApi.getAllUsers()
    .then((list) => { setUsers(list); setError(''); })
    .catch((e) => setError(e.message || 'Could not load users.'))
    .finally(() => setLoading(false)), []);
  const reload = () => { setLoading(true); fetchUsers(); };
  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const counts = useMemo(() => {
    const c = {};
    FILTERS.forEach(([id]) => { c[id] = (users || []).filter((u) => matches(u, id)).length; });
    return c;
  }, [users]);

  const visible = useMemo(() => {
    const s = search.trim().toLowerCase();
    const list = (users || []).filter((u) => matches(u, filter)).filter((u) => !s
      || u.username.toLowerCase().includes(s) || u.email.toLowerCase().includes(s) || u.uid.toLowerCase().includes(s)
      || (u.appVersion || '').includes(s) || sourceOf(u).toLowerCase().includes(s));
    const t = (v) => toDate(v)?.getTime() || 0;
    if (sort === 'active') list.sort((a, b) => t(b.lastActive) - t(a.lastActive));
    else if (sort === 'name') list.sort((a, b) => a.username.localeCompare(b.username));
    else list.sort((a, b) => (signedUpOf(b)?.getTime() || 0) - (signedUpOf(a)?.getTime() || 0));
    return list;
  }, [users, filter, search, sort]);

  const notify = (u) => {
    sessionStorage.setItem('ad_notify_target', u.email || u.uid);
    setOpen(null);
    onOpen('engage', 'notifications');
  };

  if (error && !users) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={reload}>Retry</button></div>;
  if (!users) return <div className="ad-loading">Loading…</div>;

  return (
    <div className={`ad-stack ${loading ? 'is-refreshing' : ''}`}>
      <div className="ad-toolbar">
        <label className="ad-search">
          <IconSearch width={15} height={15} />
          <input type="search" placeholder="Search name, email, version or source" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(50); }} aria-label="Search users" />
        </label>
        <select className="ad-input ad-input-sm" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
          {SORTS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        <button className="ad-btn" onClick={reload} disabled={loading}><IconRefresh width={14} height={14} className={loading ? 'animate-spin' : ''} /><span className="ad-hide-xs">Reload</span></button>
      </div>

      <div className="ad-filter-chips" role="group" aria-label="Filter users">
        {FILTERS.map(([id, label]) => (
          <button key={id} className={`ad-fchip ${filter === id ? 'is-active' : ''}`} aria-pressed={filter === id} onClick={() => { setFilter(id); setLimit(50); }}>
            {label}<span>{counts[id]}</span>
          </button>
        ))}
      </div>

      {error && <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span></div>}

      <section className="ad-card ad-card-flush">
        {visible.length === 0 ? <p className="ad-empty">No users match.</p> : (
          <ul className="ad-ulist">
            {visible.slice(0, limit).map((u) => (
              <li key={u.uid}>
                <button className="ad-urow" onClick={() => setOpen(u)}>
                  <span className="ad-avatar" aria-hidden="true">{(u.username || u.email || '?')[0].toUpperCase()}</span>
                  <span className="ad-urow-main">
                    <strong>{u.username}</strong>
                    <span className="ad-muted">{u.email || u.uid}</span>
                  </span>
                  <Chips u={u} />
                  <span className="ad-urow-when">
                    <span>{timeAgo(u.lastActive)}</span>
                    <span className="ad-muted">joined {fmtDate(signedUpOf(u), false)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {visible.length > limit && <div className="ad-more"><button className="ad-btn" onClick={() => setLimit((l) => l + 50)}>Show more ({visible.length - limit} left)</button></div>}
      </section>
      <p className="ad-footnote">{visible.length} of {users.length} users. Paid subscriptions are managed in Google Play or Razorpay; only complimentary Premium can be changed here.</p>

      {open && <UserPanel user={open} onClose={() => { setOpen(null); onOpenedUser?.(); }} onChanged={fetchUsers} onNotify={notify} />}
    </div>
  );
}
