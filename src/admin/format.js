/** Small display helpers shared by the admin pages. */

/** Accepts ISO strings, Firestore Timestamps (live or JSON) and Dates. */
export function toDate(v) {
  if (!v) return null;
  if (v instanceof Date) return isNaN(v) ? null : v;
  if (typeof v.toDate === 'function') return v.toDate();
  if (typeof v === 'object' && typeof (v._seconds ?? v.seconds) === 'number') return new Date((v._seconds ?? v.seconds) * 1000);
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

export function timeAgo(v) {
  const d = toDate(v);
  if (!d) return '—';
  const m = Math.round((Date.now() - d.getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 45) return `${days} day${days === 1 ? '' : 's'} ago`;
  return fmtDate(d);
}

export function fmtDate(v, withYear = true) {
  const d = toDate(v);
  if (!d) return '—';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
}

export function fmtDateTime(v) {
  const d = toDate(v);
  if (!d) return '—';
  return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export const daysSince = (v) => { const d = toDate(v); return d ? (Date.now() - d.getTime()) / 86400000 : Infinity; };

const CHANNELS = {
  whatsapp_status: 'WhatsApp status', instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn',
  youtube: 'YouTube', telegram: 'Telegram', reddit: 'Reddit', email: 'Email', fireapps: 'fireapps.in',
};

/** Same grouping as the server's Growth "Where users come from" table. */
export function sourceOf(u) {
  const r = u.referral || {};
  const src = String(r.source || '').toLowerCase();
  const med = String(r.medium || '').toLowerCase();
  if (med === 'invite' || r.code) return 'Friends & family invite';
  if (CHANNELS[src]) return `Share link: ${CHANNELS[src]}`;
  if (src === 'google-play' || med === 'organic') return 'Google Play (search & browse)';
  if (u.platform === 'android') return 'Google Play (other)';
  if (u.platform === 'web') return 'Website';
  return 'Before source tracking';
}

export const PROVIDERS = { google_play: 'Google Play', razorpay: 'Razorpay', manual: 'Complimentary' };
export const platformLabel = (p) => (p === 'android' ? 'Android' : p === 'web' ? 'Web' : p === 'ios' ? 'iPhone' : 'Unknown');

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
