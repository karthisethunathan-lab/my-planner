// Daily habit reminder (Android only), scheduled on the phone itself with local notifications,
// so it works offline and needs no server.
// - One reminder a day at the user's chosen time (default 8:00 PM), for the next 14 days.
//   Every app start, resume and habit tick re-plans the window, so it keeps rolling forward.
// - Today's reminder is skipped once all of today's daily habits are ticked, and names how many
//   are left when some are not.
// - Uses normal (inexact) alarms: no "Alarms & reminders" permission, delivery may shift a few minutes.
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

const SETTINGS_KEY = 'mp_daily_reminder';
const CHANNEL_ID = 'daily_reminder';
const BASE_ID = 7100;
const DAYS_AHEAD = 14;
const DEFAULTS = { enabled: true, time: '20:00' };

const MESSAGES = [
  ['Time for your daily check-in', "Take a moment to tick off today's habits in Monthly Planner."],
  ['Keep your streak going', 'Your habits for today are waiting. Mark them done before the day ends.'],
  ['Small steps, every day', "Review today's habits and record your progress."],
  ['Stay on track this month', 'A quick check-in now keeps your monthly goals on course.'],
  ['Consistency builds results', "Log what you completed today and see your progress grow."],
  ['End the day strong', "Update today's habits and keep your momentum."],
  ['A minute for your goals', "It only takes a minute to update today's habits."],
];

export const reminderSupported = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export function getReminderSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (s && typeof s.enabled === 'boolean' && /^\d{2}:\d{2}$/.test(s.time)) return s;
  } catch { /* fall back to defaults */ }
  return { ...DEFAULTS };
}

const dateKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
let today = { key: null, remaining: null };
let channelReady = null;
let queue = Promise.resolve();

/**
 * Re-plans the reminders. remainingToday: number of today's daily habits still open
 * (0 = all done, skip today's reminder); leave it out when unknown.
 */
export function scheduleDailyReminders({ remainingToday } = {}) {
  if (!reminderSupported()) return Promise.resolve();
  if (remainingToday !== undefined) today = { key: dateKey(), remaining: remainingToday };
  queue = queue.then(plan).catch((e) => console.warn('Daily reminder not scheduled:', e?.message || e));
  return queue;
}

/** Saves the setting; turning it on asks for notification permission. Returns the saved settings. */
export async function setReminderSettings(next) {
  const s = { ...getReminderSettings(), ...next };
  if (s.enabled && reminderSupported()) {
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') s.enabled = false;
  }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  await scheduleDailyReminders();
  return s;
}

async function plan() {
  const pending = (await LocalNotifications.getPending()).notifications || [];
  const ours = pending.filter((n) => n.id >= BASE_ID && n.id < BASE_ID + DAYS_AHEAD);
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });

  const settings = getReminderSettings();
  if (!settings.enabled) return;
  const perm = await LocalNotifications.checkPermissions();
  if (perm.display !== 'granted') return;

  channelReady = channelReady || LocalNotifications.createChannel({
    id: CHANNEL_ID,
    name: 'Daily reminder',
    description: 'A daily reminder to check in on your habits',
    importance: 4,
    visibility: 1,
    vibration: true,
  });
  await channelReady;

  const [hh, mm] = settings.time.split(':').map(Number);
  const now = new Date();
  const remaining = today.key === dateKey(now) ? today.remaining : null;
  const notifications = [];
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hh, mm, 0, 0);
    if (at <= now) continue;
    if (i === 0 && remaining === 0) continue;
    let [title, body] = MESSAGES[Math.floor(at.getTime() / 86400000) % MESSAGES.length];
    if (i === 0 && remaining > 0) {
      title = 'Finish today strong';
      body = `You have ${remaining} habit${remaining === 1 ? '' : 's'} left for today. Tick ${remaining === 1 ? 'it' : 'them'} off before the day ends.`;
    }
    notifications.push({
      id: BASE_ID + i,
      title,
      body,
      schedule: { at, allowWhileIdle: true },
      isExactNotification: false,
      channelId: CHANNEL_ID,
      smallIcon: 'ic_stat_planner',
      iconColor: '#207585',
      autoCancel: true,
    });
  }
  if (notifications.length) await LocalNotifications.schedule({ notifications });
}
