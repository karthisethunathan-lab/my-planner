import { IconAlert, IconCheckCircle, IconChevronRight, IconArrowUp, IconArrowDown, IconSend, IconRefresh, IconExternalLink, IconUsers } from '../icons';

const SEVERITY = {
  critical: { label: 'Urgent' },
  warning: { label: 'Check soon' },
  info: { label: 'For you' },
};

const FEED_LABEL = { signup: 'Sign-up', premium: 'Premium', cancel: 'Cancelled', invite: 'Invite', review: 'Review', crash: 'Error' };

function relTime(iso) {
  const t = new Date(iso).getTime();
  if (!t) return '';
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function Delta({ value, previous }) {
  if (previous === null || previous === undefined) return <span className="ad-kpi-delta is-none">Weekly comparison starts in 7 days</span>;
  const diff = value - previous;
  if (diff === 0) return <span className="ad-kpi-delta is-flat">Same as last week</span>;
  const up = diff > 0;
  return (
    <span className={`ad-kpi-delta ${up ? 'is-up' : 'is-down'}`}>
      {up ? <IconArrowUp width={13} height={13} /> : <IconArrowDown width={13} height={13} />}
      {up ? '+' : '−'}{Math.abs(diff)} vs last week
    </span>
  );
}

export default function TodayView({ data, loading, error, onRetry, onOpen, onSyncPlay, syncing, userName }) {
  const first = String(userName || '').split(' ')[0];
  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  if (error && !data) {
    return (
      <div className="ad-notice ad-notice-error" role="alert">
        <span>{error}</span>
        <button className="ad-btn" onClick={onRetry}>Retry</button>
      </div>
    );
  }
  if (!data) return <div className="ad-today"><div className="ad-skel ad-skel-hero" /><div className="ad-kpis">{[0, 1, 2, 3].map(i => <div key={i} className="ad-skel ad-skel-kpi" />)}</div><div className="ad-skel ad-skel-list" /></div>;

  const attention = Array.isArray(data.attention) ? data.attention : [];
  const urgent = attention.filter(a => a.severity !== 'info').length;

  return (
    <div className={`ad-today ${loading ? 'is-refreshing' : ''}`}>
      <section className="ad-hello">
        <div>
          <h2>{greeting()}{first ? `, ${first}` : ''}</h2>
          <p>{dateLabel} · {data.totals?.users ?? 0} users in total · updated {relTime(data.generatedAt)}</p>
        </div>
      </section>

      {error && <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={onRetry}>Retry</button></div>}

      <section className="ad-card ad-attention" aria-labelledby="ad-att-title">
        <div className="ad-card-head">
          <h3 id="ad-att-title">Needs attention</h3>
          <span className="ad-muted">{attention.length === 0 ? 'Nothing waiting' : urgent ? `${urgent} to check` : `${attention.length} for you`}</span>
        </div>
        {attention.length === 0 ? (
          <div className="ad-allclear"><IconCheckCircle width={22} height={22} /><div><strong>All clear</strong><span>No errors, reviews or payments waiting on you.</span></div></div>
        ) : (
          <ul className="ad-att-list">
            {attention.map(a => (
              <li key={a.id}>
                <button className={`ad-att-row sev-${a.severity}`} onClick={() => onOpen(a.section, a.tab)}>
                  <span className="ad-att-icon" aria-hidden="true">{a.severity === 'info' ? <IconUsers width={16} height={16} /> : <IconAlert width={16} height={16} />}</span>
                  <span className="ad-att-text">
                    <span className="ad-att-sev">{SEVERITY[a.severity]?.label}</span>
                    <strong>{a.title}</strong>
                    {a.detail && <span className="ad-att-detail">{a.detail}</span>}
                  </span>
                  <IconChevronRight width={16} height={16} className="ad-att-go" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ad-kpis" aria-label="Key numbers">
        {(Array.isArray(data.kpis) ? data.kpis : []).map(k => (
          <div key={k.id} className="ad-kpi">
            <span className="ad-kpi-label">{k.label}</span>
            <span className="ad-kpi-value">{k.value.toLocaleString()}</span>
            <span className="ad-kpi-sub">{k.sub}{k.ratio !== undefined ? ` · ${k.ratio}% of all users` : ''}</span>
            <Delta value={k.value} previous={k.previous} />
          </div>
        ))}
      </section>

      <div className="ad-today-grid">
        <section className="ad-card" aria-labelledby="ad-feed-title">
          <div className="ad-card-head"><h3 id="ad-feed-title">Recent activity</h3><span className="ad-muted">Last 14 days</span></div>
          {!Array.isArray(data.feed) || data.feed.length === 0 ? <p className="ad-empty">No activity in the last 14 days.</p> : (
            <ul className="ad-feed">
              {data.feed.map((f, i) => (
                <li key={i} className={`ad-feed-item t-${f.type}`}>
                  <span className="ad-feed-tag">{FEED_LABEL[f.type] || f.type}</span>
                  <span className="ad-feed-text">{f.text}{f.meta ? <em>{f.meta}</em> : null}</span>
                  <time dateTime={f.at}>{relTime(f.at)}</time>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="ad-card" aria-labelledby="ad-quick-title">
          <div className="ad-card-head"><h3 id="ad-quick-title">Quick actions</h3></div>
          <div className="ad-quick">
            <button className="ad-quick-btn" onClick={() => onOpen('engage', 'notifications')}><IconSend width={18} height={18} /><span>Send a notification</span></button>
            <button className="ad-quick-btn" onClick={() => onOpen('engage', 'promotion')}><IconUsers width={18} height={18} /><span>Invite friends &amp; family</span></button>
            <button className="ad-quick-btn" onClick={onSyncPlay} disabled={syncing}><IconRefresh width={18} height={18} className={syncing ? 'animate-spin' : ''} /><span>{syncing ? 'Syncing Google Play…' : 'Sync Google Play data'}</span></button>
            <a className="ad-quick-btn" href="https://play.google.com/console" target="_blank" rel="noopener noreferrer"><IconExternalLink width={18} height={18} /><span>Open Play Console</span></a>
          </div>
        </section>
      </div>
    </div>
  );
}
