import { useCallback, useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { adminApi } from '../adminApi';
import { timeAgo, fmtDate } from '../format';
import { IconRefresh } from '../icons';
import { CHART } from '../chartTheme';
import ChartTip from './ChartTip';
import BioLinks from './BioLinks';

const PLATFORMS = [
  { id: 'instagram', name: 'Instagram', visits: 'Profile visits' },
  { id: 'facebook', name: 'Facebook Page', visits: 'Page visits' },
  { id: 'youtube', name: 'YouTube', visits: null },
];
const NAME = Object.fromEntries(PLATFORMS.map((p) => [p.id, p.name]));
const STATE_TEXT = { ok: 'Connected', error: 'Problem', off: 'Not connected' };

const fmtNum = (v) => (v == null ? '—' : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : String(v));
const fmtDelta = (v) => (v == null ? '' : v > 0 ? `+${fmtNum(v)}` : v < 0 ? `−${fmtNum(-v)}` : '±0');
const istDay = (iso) => (iso ? new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10) : '');
const fmtDay = (k) => new Date(k + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function Stat({ label, value, delta, title }) {
  return (
    <div className="ad-soc-stat" title={title}>
      <span className="ad-kpi-label">{label}</span>
      <span className="ad-soc-num">{fmtNum(value)}</span>
      {delta != null && delta !== '' && <span className="ad-kpi-sub">{delta}</span>}
    </div>
  );
}

function PlatformCard({ p, data, status, growth, span }) {
  const acc = data?.account;
  const g = growth?.[span]?.[p.id] || {};
  const range = span === 7 ? acc?.last7 : acc?.last30;
  const st = status || { state: 'off' };
  const sinceText = growth?.[span]?.from ? `since ${fmtDay(growth[span].from)}` : 'growth shows after 2 days of history';
  return (
    <section className="ad-card ad-soc-card" aria-label={p.name}>
      <div className="ad-soc-head">
        <span className={`ad-conn-dot is-${st.state}`} aria-hidden="true" />
        <div className="ad-soc-title">
          <strong>{acc?.url ? <a href={acc.url} target="_blank" rel="noreferrer">{p.name}</a> : p.name}</strong>
          <span className="ad-muted ad-small">{acc?.handle || acc?.name || ''}{acc && st.at ? ' · ' : ''}{st.at ? timeAgo(st.at) : ''}</span>
        </div>
        <span className="ad-small ad-muted">{STATE_TEXT[st.state] || st.state}</span>
      </div>
      {st.state === 'error' && <p className="ad-form-error ad-small">{st.message}</p>}
      {st.state === 'off' && !acc && <p className="ad-muted ad-small">{st.message || 'Not connected yet.'} See Connections below.</p>}
      {acc && (
        <div className="ad-soc-stats">
          <Stat label={p.id === 'youtube' ? 'Subscribers' : 'Followers'} value={acc.followers} delta={g.followers != null ? `${fmtDelta(g.followers)} ${sinceText}` : ''} />
          <Stat label={`Views, ${span} days`} value={g.views ?? range?.views ?? null} title="Views gained on the tracked posts (or Meta's account views when history is short)" />
          <Stat label={`Likes, ${span} days`} value={g.likes} />
          <Stat label={`Comments, ${span} days`} value={g.comments} />
          {p.visits && <Stat label={`${p.visits}, ${span} days`} value={range?.profileVisits ?? null} />}
          {p.id === 'youtube' && <Stat label="All-time views" value={acc.totalViews} />}
        </div>
      )}
      {st.unavailable?.length > 0 && <p className="ad-footnote">Meta didn't share: {st.unavailable.join(', ')}.</p>}
    </section>
  );
}

function ViewsChart({ series, platform, theme }) {
  const data = useMemo(() => series.slice(1).map((r) => ({ date: r.date, gained: r[`${platform}Gained`] ?? null })), [series, platform]);
  if (data.length < 2) return <p className="ad-empty">The daily chart fills in after a few days of syncing.</p>;
  return (
    <div className="ad-chart" role="img" aria-label={`Views gained per day on ${NAME[platform]}`}>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="18%">
          <CartesianGrid vertical={false} stroke={theme.grid} />
          <XAxis dataKey="date" tickFormatter={fmtDay} tick={{ fontSize: 11, fill: theme.axis }} axisLine={false} tickLine={false} minTickGap={24} />
          <YAxis allowDecimals={false} tickFormatter={fmtNum} tick={{ fontSize: 11, fill: theme.axis }} axisLine={false} tickLine={false} width={44} />
          <Tooltip cursor={{ fill: theme.grid }} content={<ChartTip labels={{ gained: 'Views gained' }} />} />
          <Bar dataKey="gained" fill={theme.s1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function PostsTable({ posts }) {
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('new');
  const [showAll, setShowAll] = useState(false);
  const list = useMemo(() => {
    const l = posts.filter((p) => filter === 'all' || p.platform === filter);
    if (sort === 'views') l.sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
    else if (sort === 'eng') l.sort((a, b) => ((b.likes || 0) + (b.comments || 0) + (b.shares || 0)) - ((a.likes || 0) + (a.comments || 0) + (a.shares || 0)));
    else l.sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
    return l;
  }, [posts, filter, sort]);
  const shown = showAll ? list : list.slice(0, 20);
  return (
    <section className="ad-card ad-card-flush" aria-labelledby="ad-soc-posts">
      <div className="ad-card-head ad-pad">
        <h3 id="ad-soc-posts">Posts</h3>
        <span className="ad-muted ad-small">{list.length} posts</span>
      </div>
      <div className="ad-toolbar ad-pad">
        <div className="ad-filter-chips" role="group" aria-label="Platform">
          {[['all', 'All'], ...PLATFORMS.map((p) => [p.id, p.name.replace(' Page', '')])].map(([id, l]) => (
            <button key={id} className={`ad-fchip ${filter === id ? 'is-active' : ''}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>{l}</button>
          ))}
        </div>
        <div className="ad-filter-chips" role="group" aria-label="Sort">
          {[['new', 'Newest'], ['views', 'Most views'], ['eng', 'Most engagement']].map(([id, l]) => (
            <button key={id} className={`ad-fchip ${sort === id ? 'is-active' : ''}`} aria-pressed={sort === id} onClick={() => setSort(id)}>{l}</button>
          ))}
        </div>
      </div>
      {list.length === 0 ? <p className="ad-empty">No posts yet.</p> : (
        <div className="ad-table-wrap">
          <table className="ad-table ad-table-compact ad-soc-table">
            <thead><tr><th scope="col">Post</th><th scope="col">Views</th><th scope="col">Likes</th><th scope="col">Comments</th><th scope="col">Shares</th><th scope="col">Saves</th></tr></thead>
            <tbody>
              {shown.map((p) => (
                <tr key={`${p.platform}:${p.id}`}>
                  <td>
                    <a className="ad-soc-post" href={p.url} target="_blank" rel="noreferrer">
                      {p.thumb ? <img src={p.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="ad-soc-thumb-ph" aria-hidden="true" />}
                      <span>
                        <span className="ad-soc-post-title">{p.title || <em className="ad-muted">No caption</em>}</span>
                        <span className="ad-muted ad-small">{NAME[p.platform]} · {p.kind} · {p.publishedAt ? fmtDate(p.publishedAt, false) : ''}</span>
                      </span>
                    </a>
                  </td>
                  <td className="ad-strong">{fmtNum(p.views)}</td><td>{fmtNum(p.likes)}</td><td>{fmtNum(p.comments)}</td><td>{fmtNum(p.shares)}</td><td>{fmtNum(p.saves)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.length > 20 && <div className="ad-card-foot ad-pad"><button className="ad-btn ad-btn-sm" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show fewer' : `Show all ${list.length}`}</button></div>}
    </section>
  );
}

/** Posts published the same day (India time) on each platform, side by side. */
function SameDay({ posts }) {
  const rows = useMemo(() => {
    const byDay = {};
    for (const p of posts) {
      const d = istDay(p.publishedAt);
      if (!d) continue;
      const r = byDay[d] || (byDay[d] = { date: d, instagram: null, facebook: null, youtube: null, title: '' });
      const cur = r[p.platform];
      r[p.platform] = { views: (cur?.views || 0) + (p.views || 0), likes: (cur?.likes || 0) + (p.likes || 0), count: (cur?.count || 0) + 1, url: cur?.url || p.url };
      if (!r.title && p.title) r.title = p.title;
    }
    return Object.values(byDay).filter((r) => PLATFORMS.filter((p) => r[p.id]).length >= 2).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  }, [posts]);
  if (!rows.length) return null;
  const cell = (c) => (c ? <a href={c.url} target="_blank" rel="noreferrer">{fmtNum(c.views)} views · {fmtNum(c.likes)} likes{c.count > 1 ? ` · ${c.count} posts` : ''}</a> : <span className="ad-muted">—</span>);
  return (
    <section className="ad-card ad-card-flush" aria-labelledby="ad-soc-same">
      <div className="ad-card-head ad-pad"><h3 id="ad-soc-same">Same day on each platform</h3></div>
      <div className="ad-table-wrap">
        <table className="ad-table ad-table-compact">
          <thead><tr><th scope="col">Day</th>{PLATFORMS.map((p) => <th key={p.id} scope="col">{p.name.replace(' Page', '')}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.date}>
                <td><strong>{fmtDay(r.date)}</strong><br /><span className="ad-muted ad-small">{r.title.slice(0, 48)}</span></td>
                {PLATFORMS.map((p) => <td key={p.id}>{cell(r[p.id])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Connections({ settings, status, onSaved }) {
  const s = settings || {};
  const [open, setOpen] = useState(!s.metaTokenSaved && !s.ytKeySaved);
  const [form, setForm] = useState({ fbPageId: s.fbPageId || '', igUserId: s.igUserId || '', ytChannel: s.ytChannel || '@MonthlyPlannerApp', metaToken: '', ytApiKey: '' });
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const set = (p) => setForm((f) => ({ ...f, ...p }));

  const save = async (ev) => {
    ev.preventDefault();
    setBusy('save'); setMsg(null);
    try {
      const payload = { ...form };
      if (!form.metaToken) delete payload.metaToken;
      if (!form.ytApiKey) delete payload.ytApiKey;
      await adminApi.saveSocialSettings(payload);
      set({ metaToken: '', ytApiKey: '' });
      setMsg({ ok: true, text: 'Saved. Syncing now…' });
      await onSaved(true);
      setMsg({ ok: true, text: 'Saved and synced.' });
    } catch (e) {
      setMsg({ ok: false, text: e.message || 'Could not save.' });
    } finally { setBusy(''); }
  };
  const remove = async (key, label) => {
    if (!window.confirm(`Remove the saved ${label}? Its numbers stop updating.`)) return;
    setBusy(key);
    try { await adminApi.saveSocialSettings({ fbPageId: form.fbPageId, igUserId: form.igUserId, ytChannel: form.ytChannel, [key]: '' }); await onSaved(false); setMsg({ ok: true, text: `${label} removed.` }); }
    catch (e) { setMsg({ ok: false, text: e.message || 'Could not remove it.' }); }
    finally { setBusy(''); }
  };

  return (
    <section className="ad-card" aria-labelledby="ad-soc-conn">
      <div className="ad-card-head">
        <h3 id="ad-soc-conn">Connections</h3>
        <button type="button" className="ad-btn ad-btn-sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Close' : 'Open'}</button>
      </div>
      <ul className="ad-conn">
        {PLATFORMS.map((p) => {
          const st = status?.[p.id] || { state: 'off' };
          return (
            <li key={p.id}>
              <span className={`ad-conn-dot is-${st.state}`} aria-hidden="true" />
              <span className="ad-conn-name">{p.name}<em>{st.state === 'error' ? st.message : p.id === 'youtube' ? 'YouTube API key' : 'Meta token (read-only)'}</em></span>
              <span className="ad-conn-state">{STATE_TEXT[st.state] || st.state}{st.at ? ` · ${timeAgo(st.at)}` : ''}</span>
            </li>
          );
        })}
      </ul>
      {open && (
        <form className="ad-form" onSubmit={save} style={{ marginTop: 14 }}>
          <h4 className="ad-subhead">Instagram & Facebook (one Meta token)</h4>
          <ol className="ad-help ad-soc-steps">
            <li>Meta Business settings → <b>Users → System users</b>: add one (or reuse the one for ads), and under <b>Assign assets</b> give it the <b>Monthly Planner Page</b> and the <b>Instagram account</b> with view access.</li>
            <li>Click <b>Generate token</b>, choose your app, set it to <b>never expire</b>, and tick only: <b>pages_show_list</b>, <b>pages_read_engagement</b>, <b>read_insights</b>, <b>instagram_basic</b>, <b>instagram_manage_insights</b>.</li>
            <li>Paste it below. The Page and its Instagram account are found from the token; fill the IDs only if it picks the wrong ones.</li>
          </ol>
          <div className="ad-expense-grid">
            <label className="ad-field ad-expense-note"><span>Meta token {s.metaTokenSaved && <em className="ad-muted">saved, ends …{s.metaTokenEnd}</em>}</span>
              <input className="ad-input" type="password" autoComplete="off" value={form.metaToken} onChange={(e) => set({ metaToken: e.target.value.trim() })} placeholder={s.metaTokenSaved ? 'Leave empty to keep the saved token' : 'Paste the token'} />
            </label>
            <label className="ad-field"><span>Facebook Page ID <em className="ad-muted">optional</em></span><input className="ad-input" inputMode="numeric" value={form.fbPageId} onChange={(e) => set({ fbPageId: e.target.value.trim() })} placeholder="found from the token" /></label>
            <label className="ad-field"><span>Instagram account ID <em className="ad-muted">optional</em></span><input className="ad-input" inputMode="numeric" value={form.igUserId} onChange={(e) => set({ igUserId: e.target.value.trim() })} placeholder="found from the Page" /></label>
          </div>
          <h4 className="ad-subhead">YouTube (an API key)</h4>
          <ol className="ad-help ad-soc-steps">
            <li>Google Cloud console (project my-monthly-planner-ab3ab) → <b>APIs & Services → Library</b>: enable <b>YouTube Data API v3</b>.</li>
            <li><b>Credentials → Create credentials → API key</b>. Under <b>API restrictions</b>, allow only YouTube Data API v3. Paste it below.</li>
          </ol>
          <div className="ad-expense-grid">
            <label className="ad-field"><span>Channel</span><input className="ad-input" value={form.ytChannel} onChange={(e) => set({ ytChannel: e.target.value.trim() })} placeholder="@MonthlyPlannerApp" /></label>
            <label className="ad-field ad-expense-note"><span>API key {s.ytKeySaved && <em className="ad-muted">saved, ends …{s.ytKeyEnd}</em>}</span>
              <input className="ad-input" type="password" autoComplete="off" value={form.ytApiKey} onChange={(e) => set({ ytApiKey: e.target.value.trim() })} placeholder={s.ytKeySaved ? 'Leave empty to keep the saved key' : 'Paste the API key'} />
            </label>
          </div>
          {msg && <p className={msg.ok ? 'ad-form-ok' : 'ad-form-error'} role="status">{msg.text}</p>}
          <div className="ad-form-row">
            <button type="submit" className="ad-btn ad-btn-primary" disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save and sync'}</button>
            {s.metaTokenSaved && <button type="button" className="ad-btn ad-btn-danger-ghost" onClick={() => remove('metaToken', 'Meta token')} disabled={!!busy}>Remove Meta token</button>}
            {s.ytKeySaved && <button type="button" className="ad-btn ad-btn-danger-ghost" onClick={() => remove('ytApiKey', 'YouTube key')} disabled={!!busy}>Remove YouTube key</button>}
          </div>
          <p className="ad-footnote">Read-only: nothing is posted or changed on your accounts. Numbers refresh every 6 hours. The token and key are stored on the server only and never sent back to the browser.</p>
        </form>
      )}
      {!open && msg && <p className={msg.ok ? 'ad-form-ok' : 'ad-form-error'} role="status">{msg.text}</p>}
    </section>
  );
}

export default function SocialPage({ isDarkMode }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [span, setSpan] = useState(7);
  const [chartPlatform, setChartPlatform] = useState('instagram');
  const theme = isDarkMode ? CHART.dark : CHART.light;

  const load = useCallback(() => adminApi.getSocial().then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message || 'Could not load social numbers.')), []);
  useEffect(() => { load(); }, [load]);

  const sync = async () => {
    setSyncing(true); setError('');
    try { setData(await adminApi.syncSocial()); }
    catch (e) { setError(`Sync failed: ${e.message}`); }
    finally { setSyncing(false); }
  };
  const afterSave = async (doSync) => { if (doSync) await sync(); else await load(); };

  const latest = data?.latest;
  const posts = useMemo(() => Object.values(latest?.platforms || {}).flatMap((p) => p.posts || []), [latest]);

  if (error && !data) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={load}>Retry</button></div>;
  if (!data) return <div className="ad-loading">Loading…</div>;

  return (
    <div className="ad-stack">
      <div className="ad-toolbar">
        <div className="ad-filter-chips" role="group" aria-label="Period">
          {[7, 30].map((d) => <button key={d} className={`ad-fchip ${span === d ? 'is-active' : ''}`} aria-pressed={span === d} onClick={() => setSpan(d)}>Last {d} days</button>)}
        </div>
        <div className="ad-form-row">
          <span className="ad-muted ad-small">{latest?.updatedAt ? `Updated ${timeAgo(latest.updatedAt)}` : 'Not synced yet'}</span>
          <button className="ad-btn" onClick={sync} disabled={syncing}><IconRefresh width={14} height={14} className={syncing ? 'animate-spin' : ''} />{syncing ? 'Syncing…' : 'Sync now'}</button>
        </div>
      </div>
      {error && <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span></div>}

      <div className="ad-soc-grid">
        {PLATFORMS.map((p) => <PlatformCard key={p.id} p={p} data={latest?.platforms?.[p.id]} status={latest?.status?.[p.id]} growth={data.growth} span={span} />)}
      </div>

      <BioLinks span={span} />

      {posts.length > 0 && (
        <section className="ad-card" aria-labelledby="ad-soc-chart">
          <div className="ad-card-head">
            <h3 id="ad-soc-chart">Views gained per day</h3>
            <div className="ad-filter-chips" role="group" aria-label="Chart platform">
              {PLATFORMS.filter((p) => latest?.platforms?.[p.id]).map((p) => (
                <button key={p.id} className={`ad-fchip ${chartPlatform === p.id ? 'is-active' : ''}`} aria-pressed={chartPlatform === p.id} onClick={() => setChartPlatform(p.id)}>{p.name.replace(' Page', '')}</button>
              ))}
            </div>
          </div>
          <ViewsChart series={data.series || []} platform={chartPlatform} theme={theme} />
        </section>
      )}

      {posts.length > 0 && <PostsTable posts={posts} />}
      {posts.length > 0 && <SameDay posts={posts} />}

      <Connections key={`${data.settings?.metaTokenEnd}-${data.settings?.ytKeyEnd}`} settings={data.settings} status={latest?.status} onSaved={afterSave} />
      <p className="ad-footnote">Views, likes and comments for a period are what your posts gained in that time, from the copy saved each day{data.trackedSince ? ` (since ${fmtDay(data.trackedSince)})` : ''}. Profile visits come straight from Meta. YouTube has no profile-visit number.</p>
    </div>
  );
}
