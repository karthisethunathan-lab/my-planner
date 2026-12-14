import { useEffect, useRef, useState } from 'react';
import './SidebarMenu.css';
import { reminderSupported, getReminderSettings, setReminderSettings } from './services/dailyReminder';
import { WATER_INTERVALS, getWaterSettings, setWaterSettings, waterSlots } from './services/waterReminder';
import PlayStoreBadge from './PlayStoreBadge';

// Small stroke icons (24px grid, currentColor) so the menu reads cleanly in both themes.
const Icon = ({ d, children }) => (
  <svg className="sb-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d ? <path d={d} /> : children}
  </svg>
);
const icons = {
  matrix: <Icon><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></Icon>,
  habits: <Icon><path d="M12 21c-4.4-2.6-8-6-8-10.2A4.8 4.8 0 0 1 12 8a4.8 4.8 0 0 1 8 2.8C20 15 16.4 18.4 12 21z" /><path d="M12 8V3M9.5 5.5 12 3l2.5 2.5" /></Icon>,
  badges: <Icon><circle cx="12" cy="9" r="6" /><path d="M8.5 14.5 7 22l5-3 5 3-1.5-7.5" /></Icon>,
  tasks: <Icon><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" /></Icon>,
  crown: <Icon d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5L3 7z" />,
  water: <Icon><path d="M12 2.7 6.3 8.9a7.6 7.6 0 1 0 11.4 0z" /><path d="M8.5 14a3.5 3.5 0 0 0 3.5 3.5" /></Icon>,
  bell: <Icon><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></Icon>,
  moon: <Icon d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  admin: <Icon><path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-4z" /><path d="M9 12l2 2 4-4" /></Icon>,
  privacy: <Icon><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></Icon>,
  terms: <Icon><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></Icon>,
  help: <Icon><circle cx="12" cy="12" r="10" /><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" /></Icon>,
  logout: <Icon><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5M21 12H9" /></Icon>,
  login: <Icon><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="M10 17l5-5-5-5M15 12H3" /></Icon>,
  about: <Icon><circle cx="12" cy="12" r="10" /><path d="M12 16v-5M12 8h.01" /></Icon>,
  close: <Icon d="M18 6 6 18M6 6l12 12" />,
  chevron: <Icon d="M9 18l6-6-6-6" />,
  lock: <Icon><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Icon>,
};

function Item({ icon, label, onClick, active, trailing, tone }) {
  return (
    <button type="button" className={`sb-item ${active ? 'active' : ''} ${tone ? `tone-${tone}` : ''}`} onClick={onClick} aria-current={active ? 'page' : undefined}>
      <span className="sb-item-icon">{icon}</span>
      <span className="sb-item-label">{label}</span>
      {trailing}
    </button>
  );
}

// "8:00 PM" style label for an "HH:MM" time
const timeLabel = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

/**
 * A reminder's on/off switch, with a down arrow that shows or hides its time settings
 * (folded by default so the menu stays short).
 */
function ReminderHeader({ icon, label, enabled, onToggle, open, onToggleOpen, settingsId }) {
  return (
    <div className="sb-reminder-row">
      <button type="button" className="sb-item sb-theme-toggle" role="switch" aria-checked={enabled} onClick={onToggle}>
        <span className="sb-item-icon">{icon}</span>
        <span className="sb-item-label">{label}</span>
        <span className={`sb-switch ${enabled ? 'on' : ''}`} aria-hidden="true"><span className="sb-switch-knob" /></span>
      </button>
      {enabled && (
        <button type="button" className={`sb-reminder-expand ${open ? 'open' : ''}`} onClick={onToggleOpen}
          aria-expanded={open} aria-controls={settingsId} aria-label={`${open ? 'Hide' : 'Show'} ${label.toLowerCase()} settings`}>
          {icons.chevron}
        </button>
      )}
    </div>
  );
}

/** Daily reminder switch and time (Android only). Settings live on the phone. */
function ReminderSetting() {
  const [settings, setSettings] = useState(getReminderSettings);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const update = async (next) => {
    const saved = await setReminderSettings(next).catch(() => null);
    if (!saved) { setNote('Could not update the reminder. Please try again.'); return; }
    setSettings(saved);
    setNote(next.enabled && !saved.enabled ? 'Allow notifications for Monthly Planner in your phone settings to get reminders.' : '');
  };
  return (
    <div className="sb-reminder">
      <ReminderHeader icon={icons.bell} label="Daily Reminder" enabled={settings.enabled} onToggle={() => update({ enabled: !settings.enabled })}
        open={open} onToggleOpen={() => setOpen((o) => !o)} settingsId="sb-daily-reminder-settings" />
      {settings.enabled && open && (
        <label className="sb-reminder-time" id="sb-daily-reminder-settings">
          <span>Remind me at</span>
          <span className="sb-reminder-time-value">{timeLabel(settings.time)}</span>
          <input type="time" value={settings.time} onChange={(e) => e.target.value && update({ time: e.target.value })} aria-label="Reminder time" />
        </label>
      )}
      {note && <p className="sb-reminder-note" role="status">{note}</p>}
    </div>
  );
}

const intervalLabel = (m) => (m < 60 ? `${m} min` : `${m / 60} hr${m === 60 ? '' : 's'}`);

/** Water reminder switch, how often, and the hours it runs (Android only). Settings live on the phone. */
function WaterReminderSetting() {
  const [settings, setSettings] = useState(getWaterSettings);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const update = async (next) => {
    const saved = await setWaterSettings(next).catch(() => null);
    if (!saved) { setNote('Could not update the water reminder. Please try again.'); return; }
    setSettings(saved);
    setNote(next.enabled && !saved.enabled ? 'Allow notifications for Monthly Planner in your phone settings to get reminders.' : '');
  };
  const count = waterSlots(settings).length;
  return (
    <div className="sb-reminder">
      <ReminderHeader icon={icons.water} label="Water Reminder" enabled={settings.enabled} onToggle={() => update({ enabled: !settings.enabled })}
        open={open} onToggleOpen={() => setOpen((o) => !o)} settingsId="sb-water-reminder-settings" />
      {settings.enabled && open && (
        <div id="sb-water-reminder-settings">
          <label className="sb-reminder-time">
            <span>Remind me every</span>
            <span className="sb-reminder-time-value">{intervalLabel(settings.interval)}</span>
            <select value={settings.interval} onChange={(e) => update({ interval: Number(e.target.value) })} aria-label="Water reminder interval">
              {WATER_INTERVALS.map((m) => <option key={m} value={m}>{intervalLabel(m)}</option>)}
            </select>
          </label>
          <label className="sb-reminder-time">
            <span>From</span>
            <span className="sb-reminder-time-value">{timeLabel(settings.start)}</span>
            <input type="time" value={settings.start} onChange={(e) => e.target.value && update({ start: e.target.value })} aria-label="Water reminders start at" />
          </label>
          <label className="sb-reminder-time">
            <span>Until</span>
            <span className="sb-reminder-time-value">{timeLabel(settings.end)}</span>
            <input type="time" value={settings.end} onChange={(e) => e.target.value && update({ end: e.target.value })} aria-label="Water reminders end at" />
          </label>
          <p className="sb-reminder-note">{count} reminder{count === 1 ? '' : 's'} a day</p>
        </div>
      )}
      {note && <p className="sb-reminder-note" role="status">{note}</p>}
    </div>
  );
}

/**
 * Slide-in sidebar: profile header, main navigation, "More" (legal & help), Log Out at the bottom.
 */
export default function SidebarMenu({
  isOpen, onClose, isDarkMode,
  profile, isGuest, isPremium, level, xp,
  activeView, onNavigate,
  dailyTaskCount, onDailyTasks,
  onManageSubscription, onGoPremium,
  onToggleTheme,
  isAdmin, onOpenAdmin,
  onOpenInfo, onOpenProfile, onLogout,
  showPlayStore = false,
}) {
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onCloseRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className={`sb-root ${isDarkMode ? 'dark' : ''}`}>
      <div className="sb-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="sb-panel" role="dialog" aria-modal="true" aria-label="Main menu">
        <header className="sb-header">
          <button type="button" className="sb-close" onClick={onClose} aria-label="Close menu">{icons.close}</button>
          <button type="button" className="sb-profile" onClick={onOpenProfile} aria-label="Open Personal Information">
            <img src="/logo.png" alt="" className="sb-avatar" />
            <div className="sb-profile-text">
              <h2 className="sb-name" title={profile.name}>{profile.name || 'User'}</h2>
              {profile.email && !isGuest && <div className="sb-email" title={profile.email}>{profile.email}</div>}
            </div>
          </button>
          <div className="sb-chips">
            {isGuest
              ? <span className="sb-chip">Guest</span>
              : isPremium
                ? <span className="sb-chip sb-chip-premium">👑 Premium</span>
                : <span className="sb-chip">Free plan</span>}
            <span className="sb-chip">Level {level} · {xp} XP</span>
          </div>
        </header>

        <nav className="sb-scroll">
          <div className="sb-section-label">Menu</div>
          <Item icon={icons.matrix} label="My Matrix" active={activeView === 'matrix'} onClick={() => onNavigate('matrix')} />
          <Item icon={icons.habits} label="My Habits" active={activeView === 'habits'} onClick={() => onNavigate('habits')} />
          <Item icon={icons.badges} label="My Badges" active={activeView === 'badges'} onClick={() => onNavigate('badges')} />
          <Item
            icon={icons.tasks}
            label="Daily Tasks"
            active={activeView === 'dailyTasks'}
            onClick={onDailyTasks}
            trailing={!isPremium
              ? <span className="sb-trailing-lock">{icons.lock}</span>
              : dailyTaskCount > 0 ? <span className="sb-count">{dailyTaskCount}</span> : null}
          />
          {isPremium
            ? <Item icon={icons.crown} label="Manage Subscription" tone="gold" onClick={onManageSubscription} />
            : <Item icon={icons.crown} label="Go Premium" tone="premium-cta" onClick={onGoPremium} trailing={<span className="sb-cta-pill">Upgrade</span>} />}

          {isAdmin && <Item icon={icons.admin} label="Admin Dashboard" tone="admin" onClick={onOpenAdmin} trailing={<span className="sb-chevron">{icons.chevron}</span>} />}

          <div className="sb-section-label">More</div>
          <Item icon={icons.privacy} label="Privacy Policy" onClick={() => onOpenInfo('privacy')} trailing={<span className="sb-chevron">{icons.chevron}</span>} />
          <Item icon={icons.terms} label="Terms & Conditions" onClick={() => onOpenInfo('terms')} trailing={<span className="sb-chevron">{icons.chevron}</span>} />
          <Item icon={icons.help} label="Help Center" onClick={() => onOpenInfo('help')} trailing={<span className="sb-chevron">{icons.chevron}</span>} />
          <Item icon={icons.about} label="About" onClick={() => onOpenInfo('about')} trailing={<span className="sb-chevron">{icons.chevron}</span>} />

          {showPlayStore && (
            <div className="sb-play-card">
              <div className="sb-play-text">
                <strong>Monthly Planner for Android</strong>
                <span>Track your habits on the go.</span>
              </div>
              <PlayStoreBadge compact />
            </div>
          )}
        </nav>

        <footer className="sb-footer">
          {reminderSupported() && <ReminderSetting />}
          {reminderSupported() && <WaterReminderSetting />}
          <button type="button" className="sb-item sb-theme-toggle" role="switch" aria-checked={isDarkMode} onClick={onToggleTheme}>
            <span className="sb-item-icon">{icons.moon}</span>
            <span className="sb-item-label">Dark Mode</span>
            {!isPremium && <span className="sb-trailing-lock">{icons.lock}</span>}
            <span className={`sb-switch ${isDarkMode ? 'on' : ''}`} aria-hidden="true"><span className="sb-switch-knob" /></span>
          </button>
          <button type="button" className={`sb-logout ${isGuest ? 'guest' : ''}`} onClick={onLogout}>
            {isGuest ? icons.login : icons.logout}
            <span>{isGuest ? 'Sign In / Register' : 'Log Out'}</span>
          </button>
        </footer>
      </aside>
    </div>
  );
}
