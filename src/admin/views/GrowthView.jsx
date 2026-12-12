import { useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { IconRefresh } from '../icons';
import { CHART } from '../chartTheme';
import ChartTip from './ChartTip';
import LandingFunnel from './LandingFunnel';

const fmtDay = (k) => new Date(k + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fmtWeek = (k) => `Week of ${fmtDay(k)}`;

function DailyBars({ data, dataKey, color, theme, label }) {
  return (
    <div className="ad-chart" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="18%">
          <CartesianGrid vertical={false} stroke={theme.grid} />
          <XAxis dataKey="date" tickFormatter={fmtDay} tick={{ fontSize: 11, fill: theme.axis }} axisLine={false} tickLine={false} minTickGap={24} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: theme.axis }} axisLine={false} tickLine={false} width={44} />
          <Tooltip cursor={{ fill: theme.grid }} content={<ChartTip labels={{ [dataKey]: label }} />} />
          <Bar dataKey={dataKey} fill={color} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function retentionCell(c, i) {
  if (c.state === 'untracked') return <td key={i} className="ad-ret-na" title="Before activity tracking started">—</td>;
  if (c.state === 'pending') return <td key={i} className="ad-ret-na" title="This week hasn't started yet for everyone">…</td>;
  const v = c.value ?? 0;
  return (
    <td key={i} className={c.state === 'partial' ? 'is-partial' : ''} style={{ '--ret': Math.min(1, v / 100) }} title={c.state === 'partial' ? 'Week still in progress' : undefined}>
      {v}%{c.state === 'partial' ? '*' : ''}
    </td>
  );
}

export default function GrowthView({ summary, loading, error, onRecalculate, isDarkMode }) {
  const [range, setRange] = useState(30);
  const theme = isDarkMode ? CHART.dark : CHART.light;
  const series = useMemo(() => (summary?.series || []).slice(-range), [summary, range]);
  const hasActivity = series.some(d => d.dau !== null);

  if (error && !summary) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={onRecalculate}>Retry</button></div>;
  if (!summary) return <div className="ad-loading">Loading…</div>;

  const a = summary.active;
  const f = summary.funnel || {};
  const steps = [
    { label: 'Signed up', value: f.signedUp || 0 },
    { label: 'Set up habits', value: f.setUpHabits || 0 },
    { label: 'Came back another day', value: f.cameBack || 0 },
    { label: 'Went Premium', value: f.premium || 0 },
  ];
  const top = Math.max(1, steps[0].value);
  const trackingDate = summary.trackingStart ? fmtDay(summary.trackingStart) : null;

  return (
    <div className={`ad-stack ${loading ? 'is-refreshing' : ''}`}>
      <div className="ad-row-between">
        <p className="ad-muted ad-m0">Updated {new Date(summary.generatedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · rebuilt every night</p>
        <button className="ad-btn" onClick={onRecalculate} disabled={loading}><IconRefresh width={14} height={14} className={loading ? 'animate-spin' : ''} />{loading ? 'Recalculating…' : 'Recalculate now'}</button>
      </div>
      {error && <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span></div>}

      <section className="ad-kpis" aria-label="Active users">
        {[
          { label: 'Daily active', value: a?.dau, sub: 'yesterday' },
          { label: 'Weekly active', value: a?.wau, sub: 'last 7 days' },
          { label: 'Monthly active', value: a && a.daysTracked >= 30 ? a.mau : null, sub: a && a.daysTracked < 30 ? `full month from ${fmtDay(new Date(Date.parse(summary.trackingStart) + 29 * 864e5).toISOString().slice(0, 10))}` : 'last 30 days' },
          { label: 'Stickiness', value: a && a.daysTracked >= 30 && a.stickiness !== null ? `${a.stickiness}%` : null, sub: 'daily ÷ monthly active · 20%+ is healthy' },
        ].map(k => (
          <div key={k.label} className="ad-kpi">
            <span className="ad-kpi-label">{k.label}</span>
            <span className="ad-kpi-value">{k.value ?? '—'}</span>
            <span className="ad-kpi-sub">{a ? k.sub : 'Starts once the app update is out'}</span>
          </div>
        ))}
      </section>

      <div className="ad-tabs ad-tabs-inline" role="tablist" aria-label="Chart range">
        {[30, 90].map(r => <button key={r} role="tab" aria-selected={range === r} className={`ad-tab ${range === r ? 'is-active' : ''}`} onClick={() => setRange(r)}>Last {r} days</button>)}
      </div>

      <div className="ad-two">
        <section className="ad-card">
          <div className="ad-card-head"><h3>Active users per day</h3><span className="ad-muted">{trackingDate ? `Tracked since ${trackingDate}` : 'Not tracked yet'}</span></div>
          {hasActivity
            ? <DailyBars data={series} dataKey="dau" color={theme.s1} theme={theme} label="Active users" />
            : <p className="ad-empty">Daily activity starts recording with app 1.0.17 and on the website once it's deployed. This chart fills in from then.</p>}
        </section>
        <section className="ad-card">
          <div className="ad-card-head"><h3>New sign-ups per day</h3><span className="ad-muted">{series.reduce((n, d) => n + d.signups, 0)} in {range} days</span></div>
          <DailyBars data={series} dataKey="signups" color={theme.s1} theme={theme} label="Sign-ups" />
        </section>
      </div>

      <div className="ad-two">
        <section className="ad-card">
          <div className="ad-card-head"><h3>Funnel</h3><span className="ad-muted">{f.window}</span></div>
          <ol className="ad-funnel">
            {steps.map((s, i) => (
              <li key={s.label}>
                <div className="ad-funnel-top"><span>{s.label}</span><strong>{s.value}</strong></div>
                <div className="ad-funnel-bar"><span style={{ width: `${(s.value / top) * 100}%`, background: theme.s1 }} /></div>
                {i > 0 && <span className="ad-funnel-rate">{steps[i - 1].value ? Math.round((s.value / steps[i - 1].value) * 100) : 0}% of the step before</span>}
              </li>
            ))}
          </ol>
        </section>

        <section className="ad-card">
          <div className="ad-card-head"><h3>Where users come from</h3><span className="ad-muted">All users</span></div>
          <div className="ad-table-wrap">
            <table className="ad-table">
              <thead><tr><th scope="col">Source</th><th scope="col">Users</th><th scope="col">Active 7d</th><th scope="col">Premium</th></tr></thead>
              <tbody>
                {(summary.sources || []).map(s => (
                  <tr key={s.source}><th scope="row">{s.source}</th><td>{s.users}</td><td>{s.active7d}</td><td>{s.premium}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <LandingFunnel />

      <section className="ad-card">
        <div className="ad-card-head"><h3>Retention by sign-up week</h3><span className="ad-muted">% who used the app in each week after signing up</span></div>
        {(summary.retention || []).length === 0 ? <p className="ad-empty">No sign-ups in the last 8 weeks.</p> : (
          <div className="ad-table-wrap">
            <table className="ad-table ad-ret">
              <thead><tr><th scope="col">Signed up</th><th scope="col">Users</th><th scope="col">Week 1</th><th scope="col">Week 2</th><th scope="col">Week 3</th><th scope="col">Week 4</th></tr></thead>
              <tbody>
                {summary.retention.map(r => (
                  <tr key={r.week}><th scope="row">{fmtWeek(r.week)}</th><td>{r.size}</td>{r.weeks.map((c, i) => retentionCell(c, i))}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="ad-footnote">— before activity tracking started · … week not reached yet · * week still in progress. A good habit app keeps 20–30% in week 4.</p>
      </section>
    </div>
  );
}
