// Water reminder (Android only), scheduled on the phone with local notifications.
// - Off until the user turns it on. Default: every 1 hour from 8:00 AM to 10:00 PM.
// - One repeating notification per time slot ("every day at 09:00", "every day at 10:00", ...),
//   so it keeps going every day without the app being opened.
// - Uses normal (inexact) alarms like the daily reminder: no extra permission, may shift a few minutes.
import { LocalNotifications } from '@capacitor/local-notifications';
import { reminderSupported } from './dailyReminder';

const SETTINGS_KEY = 'mp_water_reminder';
const CHANNEL_ID = 'water_reminder';
const BASE_ID = 7200;
const MAX_SLOTS = 60;
export const WATER_INTERVALS = [30, 45, 60, 90, 120, 180, 240];
const DEFAULTS = { enabled: false, interval: 60, start: '08:00', end: '22:00' };

const MESSAGES = [
  ['Time for a glass of water', 'A quick sip keeps your energy and focus up.'],
  ['Stay hydrated', 'Take a moment to drink some water.'],
  ['Water break', 'Your body will thank you. Have a glass of water now.'],
  ['Hydration check', 'Have you had water recently? Now is a good time.'],
  ['Refill and refresh', 'Drink a glass of water and keep going strong.'],
];

const isTime = (t) => typeof t === 'string' && /^\d{2}:\d{2}$/.test(t);
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

export function getWaterSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (s && typeof s.enabled === 'boolean' && WATER_INTERVALS.includes(s.interval) && isTime(s.start) && isTime(s.end)) return s;
  } catch { /* fall back to defaults */ }
  return { ...DEFAULTS };
}

/** Clock times (minutes after midnight) the reminder goes off, from start to end inclusive. */
export function waterSlots({ interval, start, end }) {
  const from = toMin(start);
  let to = toMin(end);
  if (to <= from) to += 24 * 60; // e.g. 18:00 to 02:00 runs past midnight
  const slots = [];
  for (let t = from; t <= to && slots.length < MAX_SLOTS; t += interval) slots.push(t % (24 * 60));
  return slots;
}

let channelReady = null;
let queue = Promise.resolve();

export function scheduleWaterReminders() {
  if (!reminderSupported()) return Promise.resolve();
  queue = queue.then(plan).catch((e) => console.warn('Water reminder not scheduled:', e?.message || e));
  return queue;
}

/** Saves the setting; turning it on asks for notification permission. Returns the saved settings. */
export async function setWaterSettings(next) {
  const s = { ...getWaterSettings(), ...next };
  if (s.enabled && reminderSupported()) {
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') s.enabled = false;
  }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  await scheduleWaterReminders();
  return s;
}

async function plan() {
  const pending = (await LocalNotifications.getPending()).notifications || [];
  const ours = pending.filter((n) => n.id >= BASE_ID && n.id < BASE_ID + MAX_SLOTS);
  if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });

  const settings = getWaterSettings();
  if (!settings.enabled) return;
  const perm = await LocalNotifications.checkPermissions();
  if (perm.display !== 'granted') return;

  channelReady = channelReady || LocalNotifications.createChannel({
    id: CHANNEL_ID,
    name: 'Water reminder',
    description: 'Reminders to drink water through the day',
    importance: 3,
    visibility: 1,
    vibration: true,
  });
  await channelReady;

  const notifications = waterSlots(settings).map((t, i) => {
    const [title, body] = MESSAGES[i % MESSAGES.length];
    return {
      id: BASE_ID + i,
      title,
      body,
      schedule: { on: { hour: Math.floor(t / 60), minute: t % 60 }, allowWhileIdle: true },
      isExactNotification: false,
      channelId: CHANNEL_ID,
      smallIcon: 'ic_stat_planner',
      iconColor: '#207585',
      autoCancel: true,
    };
  });
  if (notifications.length) await LocalNotifications.schedule({ notifications });
}
