import React, { useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend
} from 'recharts';
import {
  IconActivity,
  IconCalendar,
  IconGlobe,
  IconZap,
} from '../icons';

const PIE_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899'];

export default function TrafficView({ analytics = {}, dateRange: propDateRange, onDateRangeChange }) {
  const [localDateRange, setLocalDateRange] = useState(30);
  const dateRange = propDateRange ?? localDateRange;

  const summary = analytics.summary || {};
  const charts = analytics.charts || {};
  const signupTrend = charts.signupTrend || [];
  const versionDist = charts.versionDistribution || [];
  const methodSplit = charts.signupMethodSplit || [];

  const handleRange = (days) => {
    setLocalDateRange(days);
    if (onDateRangeChange) onDateRangeChange(days);
  };

  return (
    <div className="admin-view traffic-view">
      <div className="view-header">
        <div>
          <h2 className="view-title">Traffic & User Engagement Analytics</h2>
          <p className="view-subtitle">
            User telemetry, signup velocity, conversion funnels, and app version adoption.
          </p>
        </div>

        {/* Date Range Selector */}
        <div className="date-range-buttons">
          {[7, 30, 90].map(days => (
            <button
              key={days}
              className={`range-btn ${dateRange === days ? 'active' : ''}`}
              onClick={() => handleRange(days)}
            >
              {days} Days
            </button>
          ))}
        </div>
      </div>

      {/* Engagement KPI Summary */}
      <div className="admin-kpi-grid">
        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Daily Active Users (DAU)</span>
            <div className="kpi-icon-wrapper">
              <IconZap width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{summary.dau || 0}</div>
          <div className="kpi-sub positive">Users active in the last 24h</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Weekly Active Users (WAU)</span>
            <div className="kpi-icon-wrapper">
              <IconCalendar width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{summary.wau || 0}</div>
          <div className="kpi-sub positive">Users active in the last 7 days</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">Monthly Active Users (MAU)</span>
            <div className="kpi-icon-wrapper">
              <IconGlobe width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">{summary.mau || 0}</div>
          <div className="kpi-sub positive">Users active in the last 30 days</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-header">
            <span className="kpi-label">DAU / MAU Stickiness</span>
            <div className="kpi-icon-wrapper">
              <IconActivity width={16} height={16} />
            </div>
          </div>
          <div className="kpi-value">
            {summary.mau ? `${Math.round(((summary.dau || 0) / summary.mau) * 100)}%` : '0%'}
          </div>
          <div className="kpi-sub text-muted">Habitual engagement ratio</div>
        </div>
      </div>

      {/* Primary Chart: New Signups & Premium Conversions */}
      <div className="admin-chart-card">
        <div className="chart-header">
          <div>
            <h3 className="chart-title">New Signups & Premium Conversions ({dateRange} Days)</h3>
            <p className="chart-subtitle">Account registration volume vs paid upgrades</p>
          </div>
        </div>
        <div className="chart-container" style={{ width: '100%', height: 280 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={signupTrend} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="colorSignups" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#6366f1" stopOpacity={0.45} />
                  <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="colorConversions" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.5} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.0} />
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
              <Legend />
              <Area
                type="monotone"
                dataKey="signups"
                stroke="#6366f1"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#colorSignups)"
                name="New Signups"
              />
              <Area
                type="monotone"
                dataKey="conversions"
                stroke="#f59e0b"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#colorConversions)"
                name="Premium Conversions"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Two Column Row: Donut & Bar Chart */}
      <div className="charts-two-col">
        {/* Donut Chart: Signup Methods */}
        <div className="admin-chart-card">
          <div className="chart-header">
            <div>
              <h3 className="chart-title">Sign-Up Method Distribution</h3>
              <p className="chart-subtitle">Google 1-Tap vs Email/Password</p>
            </div>
          </div>
          <div className="chart-container" style={{ width: '100%', height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={methodSplit}
                  cx="50%"
                  cy="45%"
                  innerRadius={54}
                  outerRadius={82}
                  paddingAngle={4}
                  dataKey="value"
                >
                  {methodSplit.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Legend verticalAlign="bottom" height={36} />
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
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Bar Chart: Users by App Version */}
        <div className="admin-chart-card">
          <div className="chart-header">
            <div>
              <h3 className="chart-title">Active Devices by Version</h3>
              <p className="chart-subtitle">Adoption rate of recent mobile releases</p>
            </div>
          </div>
          <div className="chart-container" style={{ width: '100%', height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={versionDist} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.08} />
                <XAxis dataKey="version" tick={{ fontSize: 12, fill: '#94a3b8' }} stroke="rgba(255,255,255,0.08)" />
                <YAxis tick={{ fontSize: 12, fill: '#94a3b8' }} stroke="rgba(255,255,255,0.08)" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(17, 24, 39, 0.95)',
                    borderColor: 'rgba(255, 255, 255, 0.12)',
                    borderRadius: 10,
                    boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
                    fontSize: 12
                  }}
                />
                <Bar dataKey="count" fill="#10b981" radius={[6, 6, 0, 0]} name="Active Devices" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
