// Where did this user come from? Reads the invite code / campaign once and keeps it so it can
// be saved on the user's profile at sign-in. Sources:
//  - Android: the Google Play install referrer (Play link with &referrer=utm_source%3D...)
//  - Web: an invite link https://monthlyplanner.fireapps.in/i/CODE or any page with ?ref=CODE
//    (index.html stores it in localStorage before the app loads)
import { Capacitor, registerPlugin } from '@capacitor/core';

const InstallReferrer = registerPlugin('InstallReferrer');
const STORE_KEY = 'mp_referral';
export const INVITE_CODE_RE = /^[A-Z0-9]{4,12}$/;

function parseReferrerString(raw) {
  const out = {};
  String(raw || '').split('&').forEach(pair => {
    const [k, v] = pair.split('=');
    if (k) {
      try { out[decodeURIComponent(k)] = decodeURIComponent((v || '').replace(/\+/g, ' ')); } catch { /* bad encoding */ }
    }
  });
  return out;
}

function readStored() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch { return null; }
}

// Tells the server once that this Android install came from an invite, so the admin's
// Friends & family list shows "Installed" before the friend signs in.
function reportInstallOnce(info) {
  if (!info?.code || info.platform !== 'android' || info.installReported) return;
  fetch(`https://monthlyplanner.web.app/i/${info.code}/installed`, { method: 'POST', mode: 'no-cors', keepalive: true })
    .then(() => {
      const s = readStored();
      if (s && s.code === info.code) localStorage.setItem(STORE_KEY, JSON.stringify({ ...s, installReported: true }));
    })
    .catch(() => { /* offline: tried again on the next start */ });
}

// Returns { code, source, medium, campaign, raw, platform, capturedAt } or null. Safe to call often.
export async function getReferral() {
  const stored = readStored();
  if (stored) { reportInstallOnce(stored); return stored; }

  let info = null;
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      const { referrer } = await InstallReferrer.getReferrer();
      if (referrer) {
        const p = parseReferrerString(referrer);
        // Play fills in "(not set)" when the link had no campaign
        Object.keys(p).forEach(k => { if (p[k] === '(not set)') p[k] = ''; });
        const code = String(p.utm_content || p.ref || '').toUpperCase();
        info = {
          code: INVITE_CODE_RE.test(code) ? code : null,
          source: p.utm_source || null,
          medium: p.utm_medium || null,
          campaign: p.utm_campaign || null,
          raw: referrer.slice(0, 300),
        };
      }
    } catch { /* plugin missing on old builds or Play unavailable */ }
  } else {
    try {
      const web = JSON.parse(localStorage.getItem('mp_invite') || 'null');
      if (web?.code || web?.source) {
        const code = String(web.code || '').toUpperCase();
        info = { code: INVITE_CODE_RE.test(code) ? code : null, source: web.source || 'invite_link', medium: web.medium || 'link', campaign: web.campaign || null, raw: null };
      }
    } catch { /* ignore */ }
  }
  if (!info) info = { code: null, source: null, medium: null, campaign: null, raw: null };
  info.platform = Capacitor.isNativePlatform() ? Capacitor.getPlatform() : 'web';
  info.capturedAt = new Date().toISOString();
  // Only remember a real result, so a web visit before clicking an invite can still pick one up later
  if (info.code || info.source || info.platform !== 'web') localStorage.setItem(STORE_KEY, JSON.stringify(info));
  reportInstallOnce(info);
  return info;
}
