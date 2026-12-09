import { useState, useEffect } from 'react';
import { adminApi } from '../adminApi';
import { ADMIN_CONFIG } from '../adminConfig';
import {
  IconExternalLink,
  IconPackage,
  IconRefresh,
  IconCheck,
  IconSparkles,
} from '../icons';

export default function VersionsView({ tracksInfo = {}, analytics = {} }) {
  const [builds, setBuilds] = useState([]);
  const [loadingBuilds, setLoadingBuilds] = useState(true);

  const loadBuilds = async () => {
    setLoadingBuilds(true);
    try {
      const list = await adminApi.getBuilds();
      setBuilds(list || []);
    } catch (err) {
      console.error('Failed to load builds:', err);
    } finally {
      setLoadingBuilds(false);
    }
  };

  useEffect(() => {
    loadBuilds();
  }, []);

  // Only real data from Play; an empty list means Play is not connected or nothing is released.
  const tracks = tracksInfo.tracks || [];
  const prodTrack = tracks.find(t => t.track === 'production' && t.versionCode) || { versionName: null, versionCode: 0, status: null };
  const latestLocalBuild = builds[0] || {
    versionName: ADMIN_CONFIG.appVersion,
    versionCode: ADMIN_CONFIG.appBuildCode,
    fileName: 'app-release.aab',
    fileSize: null,
    timestamp: new Date().toISOString()
  };

  // Compare if local build is newer than production track
  const isNewBuildReady = (latestLocalBuild.versionCode > (prodTrack.versionCode || 0)) ||
    (latestLocalBuild.versionName !== prodTrack.versionName && latestLocalBuild.versionCode >= (prodTrack.versionCode || 0));

  const versionDistribution = analytics.charts?.versionDistribution || [];
  // Newest version on any Play track (production may be empty during testing).
  const newestTrack = [...tracks].filter(t => t.versionCode).sort((a, b) => Number(b.versionCode) - Number(a.versionCode))[0];
  const latestVersion = newestTrack?.versionName || ADMIN_CONFIG.appVersion;

  const handleOpenPlayConsole = () => {
    window.open(ADMIN_CONFIG.playConsoleReleaseUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="admin-view versions-view">
      <div className="view-header">
        <div>
          <h2 className="view-title">App Version & Build Tracking</h2>
          <p className="view-subtitle">
            Play Console track releases, local CI/CD builds, and active user version adoption.
          </p>
        </div>

        <button className="admin-btn admin-btn-primary" onClick={handleOpenPlayConsole}>
          <IconExternalLink width={14} height={14} /> Upload to Play Console
        </button>
      </div>

      {/* New Build Ready Alert Banner */}
      {isNewBuildReady && (
        <div className="new-build-alert-card">
          <div className="alert-icon">
            <IconSparkles width={28} height={28} color="#f59e0b" />
          </div>
          <div className="alert-content">
            <h3 className="alert-heading">New build ready — pending production release</h3>
            <p>
              Local build <strong>v{latestLocalBuild.versionName} (Build {latestLocalBuild.versionCode})</strong> is newer than {prodTrack.versionName ? <>Google Play production <strong>v{prodTrack.versionName} (Build {prodTrack.versionCode})</strong></> : "anything in production"}.
            </p>
          </div>
          <button className="admin-btn admin-btn-primary" onClick={handleOpenPlayConsole}>
            Open Play Console Releases
          </button>
        </div>
      )}

      {/* Current Version Comparison Grid */}
      <div className="version-comparison-grid">
        <div className="comparison-card local-card">
          <div className="card-tag">Local Build Artifact</div>
          <div className="version-large">v{latestLocalBuild.versionName}</div>
          <div className="version-sub">Build Code {latestLocalBuild.versionCode}</div>
          <div className="version-meta">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <IconPackage width={14} height={14} /> {latestLocalBuild.fileName || 'app-release.aab'}
            </span>
            <span>Size: {latestLocalBuild.fileSize || 'N/A'}</span>
            <span>Built: {latestLocalBuild.timestamp ? new Date(latestLocalBuild.timestamp).toLocaleDateString() : 'Recent'}</span>
          </div>
        </div>

        <div className="comparison-card play-card">
          <div className="card-tag">Play Console Production Track</div>
          <div className="version-large">{prodTrack.versionName ? `v${prodTrack.versionName}` : 'Not released'}</div>
          <div className="version-sub">{prodTrack.versionCode ? `Build Code ${prodTrack.versionCode}` : 'No production release yet'}</div>
          <div className="version-meta">
            <span>Status: <strong style={{ color: 'var(--admin-success)' }}>{prodTrack.status || '—'}</strong></span>
            <span>Package: {ADMIN_CONFIG.packageName}</span>
          </div>
        </div>
      </div>

      {/* Play Console Track Matrix */}
      <div className="admin-table-card">
        <h3 className="card-heading">Google Play Tracks</h3>
        <div className="admin-table-container">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Track Name</th>
                <th>Version Name</th>
                <th>Version Code</th>
                <th>Release Status</th>
                <th>Target Audience</th>
              </tr>
            </thead>
            <tbody>
              {tracks.map((t) => (
                <tr key={t.track}>
                  <td>
                    <span className={`track-pill track-${t.track}`}>
                      {t.label || t.track}
                    </span>
                  </td>
                  <td><strong>{t.versionName ? `v${t.versionName}` : '—'}</strong></td>
                  <td>{t.versionCode || '—'}</td>
                  <td>
                    <span className={`badge-pill ${t.status === 'completed' || t.status === 'inProgress' ? 'badge-live' : 'badge-outdated'}`}>
                      {t.status === 'completed' && <><IconCheck width={11} height={11} /> Live</>}
                      {t.status === 'inProgress' && <>Rolling out{t.userFraction ? ` to ${Math.round(t.userFraction * 100)}%` : ''}</>}
                      {t.status !== 'completed' && t.status !== 'inProgress' && (t.status || 'Inactive')}
                    </span>
                  </td>
                  <td>
                    {t.audience || ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Users by App Version Table */}
      <div className="admin-table-card">
        <h3 className="card-heading">Active Users on Each Version</h3>
        <div className="admin-table-container">
          <table className="admin-table">
            <thead>
              <tr>
                <th>App Version</th>
                <th>Active Users</th>
                <th>Status</th>
                <th>Recommendation</th>
              </tr>
            </thead>
            <tbody>
              {versionDistribution.length === 0 ? (
                <tr>
                  <td colSpan="4" style={{ textAlign: "center", padding: 24, color: "var(--admin-text-muted)" }}>No version data from users yet.</td>
                </tr>
              ) : (
                versionDistribution.map((item) => (
                  <tr key={item.version}>
                    <td>
                      <strong>v{item.version}</strong>
                    </td>
                    <td>{item.count} users</td>
                    <td>
                      {item.version === latestVersion ? (
                        <span className="badge-pill badge-live">Latest{newestTrack ? ` (${newestTrack.track})` : ""}</span>
                      ) : (
                        <span className="badge-pill badge-outdated">Older version</span>
                      )}
                    </td>
                    <td>
                      {item.version === latestVersion
                        ? 'No action required'
                        : 'Send push notification reminder to update app'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Build History Table */}
      <div className="admin-table-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h3 className="card-heading" style={{ margin: 0 }}>Release Builds Archive</h3>
          <button className="admin-btn admin-btn-secondary" onClick={loadBuilds} disabled={loadingBuilds}>
            <IconRefresh width={13} height={13} />
            {loadingBuilds ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        <div className="admin-table-container">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Date / Time</th>
                <th>Version</th>
                <th>Code</th>
                <th>Artifact File</th>
                <th>Size</th>
                <th>Release Notes</th>
              </tr>
            </thead>
            <tbody>
              {loadingBuilds ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '30px', color: 'var(--admin-text-muted)' }}>Loading builds...</td>
                </tr>
              ) : builds.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '30px', color: 'var(--admin-text-muted)' }}>
                    No builds logged yet. Run <code>npm run register-build "Notes"</code> after compiling a release.
                  </td>
                </tr>
              ) : (
                builds.map((b) => (
                  <tr key={b.id || b.versionCode}>
                    <td>{b.timestamp ? new Date(b.timestamp).toLocaleString() : 'N/A'}</td>
                    <td><strong>v{b.versionName}</strong></td>
                    <td>{b.versionCode}</td>
                    <td><span className="version-pill">{b.fileName || 'app-release.aab'}</span></td>
                    <td>{b.fileSize || 'N/A'}</td>
                    <td>{b.notes || 'Routine update'}</td>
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
