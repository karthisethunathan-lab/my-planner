import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../adminApi';
import { ADMIN_CONFIG } from '../adminConfig';
import { IconExternalLink, IconSend } from '../icons';
import { CHART } from '../chartTheme';

const cmp = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 4; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};

const STATUS = { completed: 'Live', inProgress: 'Rolling out', halted: 'Halted', draft: 'Draft', inactive: 'Empty' };

export default function VersionsPage({ onOpen, isDarkMode }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const fetchData = useCallback(() => adminApi.getVersions()
    .then((d) => { setData(d); setError(''); })
    .catch((e) => setError(e.message || 'Could not load versions.')), []);
  useEffect(() => { fetchData(); }, [fetchData]);

  if (error && !data) return <div className="ad-notice ad-notice-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={fetchData}>Retry</button></div>;
  if (!data) return <div className="ad-loading">Loading…</div>;

  const theme = isDarkMode ? CHART.dark : CHART.light;
  const prod = data.tracks.find((t) => t.track === 'production' && t.versionName);
  const latest = prod?.versionName || ADMIN_CONFIG.appVersion;
  const behind = data.versions.filter((v) => v.version !== 'unknown' && cmp(v.version, latest) < 0);
  const behindUsers = behind.reduce((n, v) => n + v.users, 0);
  const onLatest = data.versions.find((v) => v.version === latest)?.users || 0;
  const max = Math.max(1, ...data.versions.map((v) => v.users));

  const sendUpdate = () => {
    sessionStorage.setItem('ad_notify_kind', 'update');
    onOpen('engage', 'notifications');
  };

  return (
    <div className="ad-stack">
      <section className="ad-kpis" aria-label="Versions">
        <div className="ad-kpi"><span className="ad-kpi-label">On Google Play</span><span className="ad-kpi-value">{latest}</span><span className="ad-kpi-sub">{prod ? `production · build ${prod.versionCode}` : 'production not found'}</span></div>
        <div className="ad-kpi"><span className="ad-kpi-label">On latest</span><span className="ad-kpi-value">{data.androidActive30d ? Math.round((onLatest / data.androidActive30d) * 100) : 0}%</span><span className="ad-kpi-sub">{onLatest} of {data.androidActive30d} Android users</span></div>
        <div className="ad-kpi"><span className="ad-kpi-label">On older versions</span><span className="ad-kpi-value">{behindUsers}</span><span className="ad-kpi-sub">active in last 30 days</span></div>
      </section>

      <div className="ad-two">
        <section className="ad-card">
          <div className="ad-card-head"><h3>Android users by version</h3><span className="ad-muted">active in last 30 days</span></div>
          {data.versions.length === 0 ? <p className="ad-empty">No active Android users yet.</p> : (
            <ul className="ad-split ad-split-wide">
              {data.versions.map((v) => (
                <li key={v.version}>
                  <span className="ad-split-label">{v.version}{v.version === latest ? " (latest)" : ""}</span>
                  <span className="ad-split-bar" aria-hidden="true"><span style={{ width: `${(v.users / max) * 100}%`, background: v.version === latest ? theme.s1 : theme.s2 }} /></span>
                  <span className="ad-split-val">{v.users} · {v.share}%</span>
                </li>
              ))}
            </ul>
          )}
          {behindUsers > 0 && (
            <div className="ad-card-foot">
              <span className="ad-muted ad-small">{behindUsers} user{behindUsers === 1 ? ' is' : 's are'} on an older version.</span>
              <button className="ad-btn" onClick={sendUpdate}><IconSend width={14} height={14} />Send update reminder</button>
            </div>
          )}
        </section>

        <section className="ad-card">
          <div className="ad-card-head">
            <h3>Google Play tracks</h3>
            <a className="ad-btn ad-btn-sm" href={ADMIN_CONFIG.playConsoleReleaseUrl} target="_blank" rel="noopener noreferrer">Play Console <IconExternalLink width={12} height={12} /></a>
          </div>
          {!data.playConfigured || data.tracks.length === 0 ? <p className="ad-empty">Play tracks are only available on the live server.</p> : (
            <table className="ad-table ad-table-compact ad-table-wrapfirst">
              <thead><tr><th>Track</th><th>Version</th><th>Status</th></tr></thead>
              <tbody>
                {data.tracks.map((t) => (
                  <tr key={t.track}>
                    <td><strong>{t.label}</strong><br /><span className="ad-muted ad-small">{t.audience}</span></td>
                    <td>{t.versionName ? `${t.versionName} (${t.versionCode})` : '—'}</td>
                    <td>{STATUS[t.status] || t.status}{t.userFraction ? ` · ${Math.round(t.userFraction * 100)}%` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
      <p className="ad-footnote">Version counts come from each user's last app open. Website users always get the latest version.</p>
    </div>
  );
}
