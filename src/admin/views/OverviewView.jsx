import React from 'react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import {
  IconUsers,
  IconSmartphone,
  IconTrash,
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
} from '../icons';

export default function OverviewView({ data, loading, onSync, syncing, onNavigate }) {
  if (loading) {
    return (
      <div className="admin-loading-state">
        <div className="admin-skeleton card-skeleton" style={{ height: 140 }} />
        <div className="admin-skeleton card-skeleton" style={{ height: 140 }} />
        <div className="admin-skeleton card-skeleton" style={{ height: 140 }} />
        <div className="admin-skeleton card-skeleton" style={{ height: 140 }} />
      </div>
    );
  }

  const playStats = data?.playStats || {};
  const overview = playStats.overview || {};
  const trends = playStats.trends || [];
  const tracks = data?.tracksInfo?.tracks || [];
  const prodTrack = tracks.find(t => t.track === 'production');

  return (
    <div className="admin-view overview-view">
      {/* Top Banner / Sync Status */}
      <div className="admin-banner-card">
        <div className="banner-left">
          <div className="banner-badge-row">
            <span className={`status-pill ${playStats.isConfigured ? 'status-live' : 'status-demo'}`}>
              <span className="dot" />
              {playStats.isConfigured ? 'Play Console Live Sync Active' : 'Play API Standalone Mode'}
            </span>
            <span className="package-pill">
              <IconPackage width={13} height={13} />
              {playStats.packageName || 'com.fireapps.monthlyplanner'}
            </span>
          </div>
          <h2 className="banner-title">Google Play Store & App Health</h2>
          <p className="banner-subtitle">
            {playStats.isConfigured 
              ? `Synced with Google Play Developer API. Last updated: ${new Date(playStats.lastSynced).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : 'Showing verified Firebase user & telemetry data. Click Sync Play Console to refresh live Play Console track and review metrics.'
            }
          </p>
        </div>
        <div className="banner-actions">
          <button 
            className="admin-btn admin-btn-primary" 
            onClick={onSync} 
            disabled={syncing}
          >
            <IconZap width={14} height={14} />
            {syncing ? 'Syncing Play Data...' : 'Sync Play Console'}
          </button>
        </div>
      </div>

      {/* Primary KPI Metrics Grid */}
      <div className="admin-kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Total Registered</span>
            <div className="kpi-icon-wrapper">
              <IconUsers width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{(overview.totalInstalls ?? data?.analytics?.summary?.totalUsers ?? 0).toLocaleString()}</div>
          <div className="kpi-sub positive">Verified account profiles</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Active Users (MAU)</span>
            <div className="kpi-icon-wrapper">
              <IconActivity width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{(overview.activeInstalls ?? data?.analytics?.summary?.mau ?? 0).toLocaleString()}</div>
          <div className="kpi-sub text-muted">
            {data?.analytics?.summary?.totalUsers 
              ? `${Math.round(((data.analytics.summary.mau || 0) / data.analytics.summary.totalUsers) * 100)}% monthly active rate`
              : 'Active user activity'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Play Uninstalls</span>
            <div className="kpi-icon-wrapper">
              <IconTrash width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{(overview.uninstalls ?? 0).toLocaleString()}</div>
          <div className="kpi-sub text-muted">Play Console reported</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Avg Play Rating</span>
            <div className="kpi-icon-wrapper">
              <IconStar width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value rating-val">
            {(overview.averageRating ?? 0.0).toFixed(1)} <span className="star-highlight">★</span>
          </div>
          <div className="kpi-sub text-muted">
            {overview.totalRatings ? `Based on ${overview.totalRatings} ratings` : 'No ratings on Play Store yet'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">New Reviews</span>
            <div className="kpi-icon-wrapper">
              <IconMessage width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{overview.newReviewsCount ?? 0}</div>
          <div className="kpi-sub">
            <button className="link-button" onClick={() => onNavigate('reviews')}>
              {(overview.newReviewsCount ?? 0) > 0 ? 'Review and reply' : 'View all reviews'} <IconArrowUpRight width={13} height={13} />
            </button>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Crash / ANR Rate</span>
            <div className="kpi-icon-wrapper">
              <IconShield width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value health-good">
            {(overview.crashRatePercent ?? 0.0)}%
          </div>
          <div className="kpi-sub">
            <button className="link-button" onClick={() => onNavigate('crashes')}>
              {(overview.crashRatePercent ?? 0) === 0 ? 'View error telemetry' : 'Review crash logs'} <IconArrowUpRight width={13} height={13} />
            </button>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Production Track</span>
            <div className="kpi-icon-wrapper">
              <IconVersions width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value version-val">
            v{overview.currentProductionVersion || (prodTrack ? prodTrack.versionName : '1.0.4')}
          </div>
          <div className="kpi-sub text-muted">
            Build Code {overview.currentProductionVersionCode || (prodTrack ? prodTrack.versionCode : 5)}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Premium Subscribers</span>
            <div className="kpi-icon-wrapper">
              <IconCrown width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value text-gold">
            {data?.analytics?.summary?.premiumUsers || 0}
          </div>
          <div className="kpi-sub text-gold">
            {data?.analytics?.summary?.conversionRate || '0%'} conversion rate
          </div>
        </div>
      </div>

      {/* Installs & Uninstalls Trend Chart */}
      <div className="admin-chart-card">
        <div className="chart-header">
          <div>
            <h3 className="chart-title">Google Play Installs vs Uninstalls (Recent Trend)</h3>
            <p className="chart-subtitle">Daily download and uninstall velocity</p>
          </div>
        </div>
        <div className="chart-container" style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trends} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="installGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="uninstallGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" opacity={0.08} />
              <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#94a3b8' }} stroke="rgba(255,255,255,0.08)" />
              <YAxis tick={{ fontSize: 12, fill: '#94a3b8' }} stroke="rgba(255,255,255,0.08)" />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'var(--admin-card-bg)', 
                  borderColor: 'var(--admin-border)',
                  color: 'var(--admin-text-main)',
                  borderRadius: 10,
                  boxShadow: 'var(--admin-shadow-md)',
                  fontSize: 12
                }} 
              />
              <Area 
                type="monotone" 
                dataKey="installs" 
                stroke="#6366f1" 
                strokeWidth={2.5} 
                fillOpacity={1} 
                fill="url(#installGrad)" 
                name="Installs" 
              />
              <Area 
                type="monotone" 
                dataKey="uninstalls" 
                stroke="#f43f5e" 
                strokeWidth={2.5} 
                fillOpacity={1} 
                fill="url(#uninstallGrad)" 
                name="Uninstalls" 
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Quick Launch Shortcuts */}
      <div className="quick-actions-bar">
        <button className="quick-action-btn" onClick={() => onNavigate('users')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconUsers width={17} height={17} />
            Manage Users & Subscriptions
          </span>
          <IconChevronRight width={16} height={16} />
        </button>
        <button className="quick-action-btn" onClick={() => onNavigate('notifications')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconZap width={17} height={17} />
            Broadcast Push Notifications
          </span>
          <IconChevronRight width={16} height={16} />
        </button>
        <button className="quick-action-btn" onClick={() => onNavigate('versions')}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconVersions width={17} height={17} />
            View App Versions & Releases
          </span>
          <IconChevronRight width={16} height={16} />
        </button>
      </div>
    </div>
  );
}
