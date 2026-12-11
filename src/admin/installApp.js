/**
 * Makes /admin installable as its own home-screen app ("MP Admin"): while the dashboard is
 * open the page points at the admin manifest instead of the planner's, and the browser's
 * install prompt is kept so the Alerts page can offer an Install button.
 */
let deferredPrompt = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    notify();
  });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; notify(); });
}

function swapLink(rel, href) {
  let el = document.querySelector(`link[rel="${rel}"]`);
  const previous = el?.getAttribute('href') ?? null;
  if (!el) { el = document.createElement('link'); el.rel = rel; document.head.appendChild(el); }
  el.setAttribute('href', href);
  return () => { if (previous === null) el.remove(); else el.setAttribute('href', previous); };
}

/** Call on dashboard mount; returns the cleanup for unmount. */
export function applyAdminManifest() {
  return swapLink('manifest', '/admin.webmanifest');
}

export const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
export const canPrompt = () => !!deferredPrompt;
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

export function onInstallChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export async function promptInstall() {
  if (!deferredPrompt) return false;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  notify();
  return outcome === 'accepted';
}
