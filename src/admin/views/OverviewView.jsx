import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import {
  IconUsers,
  IconStar,
  IconMessage,
  IconShield,
  IconVersions,
  IconCrown,
  IconArrowUpRight,
  IconZap,
  IconPackage,
  IconChevronRight,
  IconActivity,
  IconAlert,
  IconCrash,
  IconSparkles,
  IconCheckCircle,
} from '../icons';

// Validated categorical slots 1 & 2 (dataviz reference palette), stepped per theme.
const SERIES = {
  light: { primary: '#257de0', secondary: '#f47230', grid: '#e2e8f0', axis: '#64748b' },
  dark: { primary: '#338ced', secondary: '#e76624', grid: 'rgba(255,255,255,0.08)', axis: '#94a3b8' },
};

const fmtNum = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString());
const fmtPct = (v) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(2)}%`);
const fmtDay = (iso) => {
  const d = new Date(`${iso}T00:00:00`);
  return isNaN(d) ? iso : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

function AttentionCard({ icon, label, value, detail, onClick }) {
  const unknown = value === null || value === undefined;
  const needsAction = !unknown && value > 0;
  return (
    <button type="button" className={`attention-card ${unknown ? '' : needsAction ? 'needs-action' : 'all-clear'}`} onClick={onClick}>
      <span className="attention-icon" aria-hidden="true">{needsAction || unknown ? icon : <IconCheckCircle width={18} height={18} />}</span>
      <span className="attention-text">
        <span className="attention-value">{unknown ? '—' : value}</span>
        <span className="attention-label">{label}</span>
        <span className="attention-detail">{unknown ? 'Not available' : needsAction ? detail : 'All clear'}</span>
      </span>
      <IconChevronRight width={16} height={16} />
    </button>
  );
}

function BreakdownBar({ title, rows }) {
  const total = rows.reduce((s, r) => s + r.value, 0);
  return (
    <div className="breakdown-block">
      <div className="breakdown-title">{title}</div>
      {rows.map(r => (
        <div className="breakdown-row" key={r.label}>
          <span className="breakdown-label">{r.label}</span>
          <span className="breakdown-track" aria-hidden="true">
            <span className="breakdown-fill" style={{ width: total ? `${(r.value / total) * 100}%` : '0%' }} />
          </span>
          <span className="breakdown-value">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function OverviewView({ data, loading, onSync, syncing, onNavigate, dateRange = 30, isDarkMode = false }) {
  if (loading && !data) {
    return (
      <div className="admin-loading-state">
        <div className="admin-skeleton card-skeleton" style={{ height: 140 }} />
        <div className="admin-skeleton card-skeleton" style={{ height: 140 }} />
        <div className="admin-skeleton card-skeleton" style={{ height: 140 }} />
      </div>
    );
  }
  if (!data) return null;

  const colors = isDarkMode ? SERIES.dark : SERIES.light;
  const playStats = data.playStats || {};
  const overview = playStats.overview || {};
  const vitals = playStats.vitals || {};
  const summary = data.analytics?.summary || {};
  const subs = data.subscriptions || {};
  const attention = data.attention || {};
  const signupTrend = data.analytics?.charts?.signupTrend || [];
  const vitalsDaily = (vitals.daily || []).filter(d => d.crashRate !== null || d.anrRate !== null);
  const hasVitalsTrend = vitalsDaily.length > 1;

  const mauRate = summary.totalUsers ? Math.round(((summary.mau || 0) / summary.totalUsers) * 100) : 0;
  const lastSynced = playStats.lastSynced ? new Date(playStats.lastSynced) : null;
  // Tracks are read live from Google Play on every dashboard load.
  const liveTracks = (data.tracksInfo?.tracks || []).filter(t => t.versionCode);
  const liveProd = liveTracks.find(t => t.track === 'production');

  const tooltipStyle = {
    backgroundColor: 'var(--admin-card-bg)',
    borderColor: 'var(--admin-border)',
    color: 'var(--admin-text-main)',
    borderRadius: 10,
    fontSize: 12,
  };

  return (
    <div className="admin-view overview-view">
      {/* Needs attention */}
      <div className="attention-row">
        <AttentionCard
          icon={<IconMessage width={18} height={18} />}
          label="Reviews without a reply"
          value={data.attention ? (attention.unansweredReviews ?? 0) : null}
          detail="Replying lifts ratings"
          onClick={() => onNavigate('reviews')}
        />
        <AttentionCard
          icon={<IconCrash width={18} height={18} />}
          label="Unresolved errors (7 days)"
          value={data.attention ? (attention.unresolvedErrors ?? 0) : null}
          detail={`${attention.errorsLast7Days ?? 0} reported this week`}
          onClick={() => onNavigate('crashes')}
        />
        <AttentionCard
          icon={<IconAlert width={18} height={18} />}
          label="Payment errors (7 days)"
          value={data.attention ? (attention.billingErrorsLast7Days ?? 0) : null}
          detail="Users may have paid without Premium"
          onClick={() => onNavigate('crashes')}
        />
      </div>

      {/* Users & revenue KPIs (all from your own database) */}
      <div className="admin-kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Registered users</span>
            <div className="kpi-icon-wrapper"><IconUsers width={16} height={16} /></div>
          </div>
          <div className="kpi-value">{fmtNum(summary.totalUsers)}</div>
          <div className="kpi-sub positive">+{summary.signups7Days || 0} this week · +{summary.signups30Days || 0} in 30 days</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Monthly active (MAU)</span>
            <div className="kpi-icon-wrapper"><IconActivity width={16} height={16} /></div>
          </div>
          <div className="kpi-value">{fmtNum(summary.mau)}</div>
          <div className="kpi-sub text-muted">{mauRate}% of users · DAU {summary.dau || 0} · WAU {summary.wau || 0}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Premium subscribers</span>
            <div className="kpi-icon-wrapper"><IconCrown width={16} height={16} /></div>
          </div>
          <div className="kpi-value text-gold">{fmtNum(summary.premiumUsers)}</div>
          <div className="kpi-sub text-gold">{summary.conversionRate || '0%'} of users</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Active trials</span>
            <div className="kpi-icon-wrapper"><IconSparkles width={16} height={16} /></div>
          </div>
          <div className="kpi-value">{fmtNum(subs.activeTrials)}</div>
          <div className="kpi-sub text-muted">3-day trials running now</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">New Premium ({dateRange}d)</span>
            <div className="kpi-icon-wrapper"><IconArrowUpRight width={16} height={16} /></div>
          </div>
          <div className="kpi-value positive">{fmtNum(subs.newPremiumInRange)}</div>
          <div className="kpi-sub text-muted">Started or restored in this period</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Cancellations ({dateRange}d)</span>
            <div className="kpi-icon-wrapper"><IconAlert width={16} height={16} /></div>
          </div>
          <div className="kpi-value">{fmtNum(subs.cancelledInRange)}</div>
          <div className="kpi-sub text-muted">{subs.cancelAtPeriodEnd || 0} more set to end at renewal</div>
        </div>
      </div>

      {/* Subscription mix */}
      <div className="admin-chart-card">
        <div className="chart-header">
          <div>
            <h3 className="chart-title">Premium subscription mix</h3>
            <p className="chart-subtitle">Who is paying, on which plan and through which store</p>
          </div>
          <button className="link-button" onClick={() => onNavigate('users')}>
            Manage users <IconArrowUpRight width={13} height={13} />
          </button>
        </div>
        <div className="breakdown-grid">
          <BreakdownBar title="By plan" rows={[
            { label: 'Monthly', value: subs.byPlan?.monthly || 0 },
            { label: 'Yearly', value: subs.byPlan?.yearly || 0 },
            ...(subs.byPlan?.other ? [{ label: 'Unspecified', value: subs.byPlan.other }] : []),
          ]} />
          <BreakdownBar title="By store" rows={[
            { label: 'Google Play', value: subs.byProvider?.google_play || 0 },
            { label: 'Razorpay (web)', value: subs.byProvider?.razorpay || 0 },
            { label: 'Complimentary', value: subs.byProvider?.manual || 0 },
            ...(subs.byProvider?.other ? [{ label: 'Unknown', value: subs.byProvider.other }] : []),
          ]} />
        </div>
      </div>

      {/* Google Play health */}
      <div className="admin-banner-card">
        <div className="banner-left">
          <div className="banner-badge-row">
            <span className={`status-pill ${playStats.isConfigured ? 'status-live' : 'status-demo'}`}>
              <span className="dot" />
              {playStats.isConfigured ? 'Google Play connected' : 'Google Play not connected'}
            </span>
            <span className="package-pill">
              <IconPackage width={13} height={13} />
              {playStats.packageName || 'com.fireapps.monthlyplanner'}
            </span>
          </div>
          <h2 className="banner-title">Google Play health</h2>
          <p className="banner-subtitle">
            {lastSynced
              ? `Last synced ${lastSynced.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. Syncs daily at 02:00 UTC.`
              : 'Not synced yet.'}
          </p>
        </div>
        <div className="banner-actions">
          <button className="admin-btn admin-btn-primary" onClick={onSync} disabled={syncing}>
            <IconZap width={14} height={14} />
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
        </div>
      </div>

      <div className="admin-kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Average rating</span>
            <div className="kpi-icon-wrapper"><IconStar width={16} height={16} /></div>
          </div>
          <div className="kpi-value rating-val">
            {overview.averageRating ? <>{Number(overview.averageRating).toFixed(1)} <span className="star-highlight">★</span></> : '—'}
          </div>
          <div className="kpi-sub text-muted">
            {overview.totalRatings ? `From ${overview.totalRatings} archived review${overview.totalRatings === 1 ? '' : 's'}` : 'No reviews yet'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Crash rate (28 days)</span>
            <div className="kpi-icon-wrapper"><IconShield width={16} height={16} /></div>
          </div>
          <div className="kpi-value">{fmtPct(overview.crashRatePercent)}</div>
          <div className="kpi-sub text-muted">
            {overview.crashRatePercent === null || overview.crashRatePercent === undefined
              ? 'Not enough users for Play to report yet'
              : 'User-perceived · Play flags above 1.09%'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">ANR rate (28 days)</span>
            <div className="kpi-icon-wrapper"><IconActivity width={16} height={16} /></div>
          </div>
          <div className="kpi-value">{fmtPct(overview.anrRatePercent)}</div>
          <div className="kpi-sub text-muted">
            {overview.anrRatePercent === null || overview.anrRatePercent === undefined
              ? 'Not enough users for Play to report yet'
              : 'User-perceived · Play flags above 0.47%'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Production release</span>
            <div className="kpi-icon-wrapper"><IconVersions width={16} height={16} /></div>
          </div>
          <div className="kpi-value version-val">{liveProd?.versionName || overview.currentProductionVersion || '—'}</div>
          <div className="kpi-sub">
            <button className="link-button" onClick={() => onNavigate('versions')}>
              All tracks <IconArrowUpRight width={13} height={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Live release per Play track */}
      {liveTracks.length > 0 && (
        <div className="admin-chart-card">
          <div className="chart-header">
            <div>
              <h3 className="chart-title">Releases on Google Play</h3>
              <p className="chart-subtitle">Live from Play Console, updated every time this page loads</p>
            </div>
          </div>
          <div className="release-strip">
            {liveTracks.map(t => (
              <div className="release-tile" key={t.track}>
                <span className={`track-pill track-${t.track}`}>{t.label || t.track}</span>
                <span className="release-version">v{t.versionName}</span>
                <span className="release-meta">
                  Build {t.versionCode} · {t.status === 'inProgress'
                    ? `rolling out${t.userFraction ? ` to ${Math.round(t.userFraction * 100)}%` : ''}`
                    : t.status === 'completed' ? 'live' : t.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Trend chart: Play vitals when available, otherwise sign-ups vs new Premium */}
      <div className="admin-chart-card">
        <div className="chart-header">
          <div>
            <h3 className="chart-title">{hasVitalsTrend ? 'Crash and ANR rate, daily' : `Sign-ups and new Premium, last ${dateRange} days`}</h3>
            <p className="chart-subtitle">
              {hasVitalsTrend ? 'Percent of daily users who hit a crash or ANR (Google Play vitals)' : 'New accounts and Premium activations per day'}
            </p>
          </div>
        </div>
        <div className="chart-container" style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={hasVitalsTrend ? vitalsDaily : signupTrend} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={colors.grid} vertical={false} />
              <XAxis dataKey="date" tickFormatter={fmtDay} tick={{ fontSize: 11, fill: colors.axis }} stroke={colors.grid} minTickGap={24} />
              <YAxis
                tick={{ fontSize: 11, fill: colors.axis }}
                stroke={colors.grid}
                allowDecimals={hasVitalsTrend}
                tickFormatter={hasVitalsTrend ? (v) => `${v}%` : undefined}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                labelFormatter={fmtDay}
                formatter={(value, name) => [hasVitalsTrend ? fmtPct(value) : value, name]}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} iconType="plainline" />
              {hasVitalsTrend ? (
                <>
                  <Line type="linear" dataKey="crashRate" name="Crash rate" stroke={colors.primary} strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls />
                  <Line type="linear" dataKey="anrRate" name="ANR rate" stroke={colors.secondary} strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls />
                </>
              ) : (
                <>
                  <Line type="linear" dataKey="signups" name="Sign-ups" stroke={colors.primary} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                  <Line type="linear" dataKey="conversions" name="New Premium" stroke={colors.secondary} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                </>
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Quick actions */}
      <div className="quick-actions-bar">
        <button className="quick-action-btn" onClick={() => onNavigate('users')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconUsers width={17} height={17} /> Manage users & subscriptions
          </span>
          <IconChevronRight width={16} height={16} />
        </button>
        <button className="quick-action-btn" onClick={() => onNavigate('notifications')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconZap width={17} height={17} /> Send a notification
          </span>
          <IconChevronRight width={16} height={16} />
        </button>
        <button className="quick-action-btn" onClick={() => onNavigate('versions')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconVersions width={17} height={17} /> Versions & releases
          </span>
          <IconChevronRight width={16} height={16} />
        </button>
      </div>
    </div>
  );
}
