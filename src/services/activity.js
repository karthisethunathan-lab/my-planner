import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';

/**
 * Daily activity: one small entry per signed-in user per day, activity/{YYYY-MM-DD}_{uid}.
 * The admin dashboard's nightly summary counts these for daily/weekly/monthly active users
 * and retention. It holds no habit content: only the day, platform and app version.
 * Written at most once a day per device (remembered in localStorage), on launch and
 * whenever the app comes back to the foreground on a new day.
 */

const STORAGE_KEY = 'mp_active_day';
let tracked = null; // { uid, platform, version }
let listening = false;

function localDay(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function recordToday() {
  if (!tracked) return;
  const { uid, platform, version } = tracked;
  if (auth.currentUser?.uid !== uid) return; // signed out or switched account
  const day = localDay();
  const key = `${day}_${uid}`;
  try { if (localStorage.getItem(STORAGE_KEY) === key) return; } catch { /* storage blocked */ }
  try {
    await setDoc(doc(db, 'activity', key), { uid, date: day, platform, version, at: serverTimestamp() });
    try { localStorage.setItem(STORAGE_KEY, key); } catch { /* storage blocked */ }
  } catch (err) {
    console.warn('activity: could not record today', err?.code || err);
  }
}

export function startActivityTracking(uid, { platform, version }) {
  if (!uid) return;
  tracked = { uid, platform: platform || 'web', version: String(version || '') };
  recordToday();
  if (!listening && typeof document !== 'undefined') {
    listening = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') recordToday();
    });
  }
}
