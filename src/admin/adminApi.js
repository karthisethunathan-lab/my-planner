import { Capacitor } from '@capacitor/core';
import { auth } from '../firebase';

/**
 * All admin data goes through the authenticated Cloud Functions admin API.
 * There is deliberately no client-side fallback: a failed request is shown as an error
 * instead of quietly showing different numbers or pretending a write succeeded.
 *
 * The Android app (https://localhost) and the local Vite dev server have no /api proxy,
 * so they call the hosted API directly (its CORS list allows both origins).
 */
const API_BASE = (Capacitor.isNativePlatform() || import.meta.env.DEV) ? 'https://monthlyplanner.web.app' : '';

async function getAuthHeader() {
  // On a fresh page load Firebase restores the session asynchronously.
  if (!auth.currentUser) await auth.authStateReady();
  if (!auth.currentUser) {
    throw new Error('Not signed in.');
  }
  const token = await auth.currentUser.getIdToken();
  return {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  };
}

// Risky actions need a recent sign-in. The dashboard registers a handler that asks the
// admin to confirm with Google (a dialog, so the Google popup opens from a real click).
let reauthHandler = null;
export function setReauthHandler(fn) { reauthHandler = fn; }

async function callAdminEndpoint(endpoint, options = {}, retried = false) {
  const headers = await getAuthHeader();
  let response;
  try {
    response = await fetch(`${API_BASE}/api/admin${endpoint}`, {
      ...options,
      headers: { ...headers, ...(options.headers || {}) }
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    if (body?.code === 'reauth_required' && !retried && reauthHandler) {
      const confirmed = await reauthHandler();
      if (confirmed) return callAdminEndpoint(endpoint, options, true);
      const cancelled = new Error('Not done: confirm with Google to continue.');
      cancelled.code = 'reauth_cancelled';
      throw cancelled;
    }
    const err = new Error(body?.error || body?.message || `Server error (${response.status})`);
    err.code = body?.code;
    throw err;
  }
  if (body === null) {
    throw new Error('The server returned an unexpected response.');
  }
  return body;
}

const post = (endpoint, payload) => callAdminEndpoint(endpoint, {
  method: 'POST',
  body: JSON.stringify(payload || {})
});

export const adminApi = {
  /** Today page: needs attention, key numbers, recent activity */
  getToday() {
    return callAdminEndpoint('/today');
  },

  /** Growth & revenue summary (nightly); refresh=true recalculates now */
  getSummary(refresh = false) {
    return callAdminEndpoint(`/summary${refresh ? "?refresh=1" : ""}`);
  },

  /** Latest admin actions (server-written log) */
  async getAuditLog() {
    const res = await callAdminEndpoint('/audit');
    return res.entries || [];
  },

  /** Pull fresh Play data (tracks, reviews, vitals) */
  syncPlayData() {
    return post('/play/sync');
  },

  async getReviews() {
    const res = await callAdminEndpoint('/reviews');
    return res.reviews || [];
  },

  /** Sends the reply to Google Play; throws if Play rejects it */
  replyToReview(reviewId, replyText) {
    return post('/play/reply', { reviewId, replyText });
  },

  /** Grant or revoke complimentary Premium (not for paid subscriptions) */
  setUserPremium(uid, action, { planTier = 'yearly', reason = '' } = {}) {
    return post('/users/premium', { uid, action, planTier, reason });
  },

  /** All users (list fields only) for the Users page */
  async getAllUsers() {
    const res = await post('/users', { exportCsv: true });
    return res.users || [];
  },

  /** One user's account facts for the side panel (no habit content) */
  getUserDetail(uid) {
    return callAdminEndpoint(`/users/detail?uid=${encodeURIComponent(uid)}`);
  },

  async getErrors() {
    const res = await callAdminEndpoint('/errors');
    return res.errors || [];
  },

  /** action: resolve | reopen | delete */
  updateErrors(ids, action, message = '') {
    return post('/errors/update', { ids, action, message });
  },

  getVersions() {
    return callAdminEndpoint('/versions');
  },

  /** Money received, fees, expenses and profit per month, plus the expense list */
  getFinance(months = 12) {
    return callAdminEndpoint(`/finance?months=${encodeURIComponent(months)}`);
  },

  async addExpense(expense) {
    return (await post("/finance/expense/add", { expense })).expense;
  },

  async updateExpense(id, expense) {
    return (await post("/finance/expense/update", { id, expense })).expense;
  },

  deleteExpense(id) {
    return post("/finance/expense/delete", { id });
  },

  /** settings: limit, GST, income tax %, Play reports bucket, billing table, Meta account (+ token, write-only) */
  async saveFinanceSettings(settings) {
    return (await post("/finance/settings", { settings })).settings;
  },

  /** Imports Play earnings, Cloud bill and Meta ad spend now */
  syncFinance() {
    return post("/finance/sync");
  },

  /** Social page: latest Instagram, Facebook and YouTube numbers, daily history and growth */
  getSocial() {
    return callAdminEndpoint('/social');
  },

  /** Reads fresh numbers from the platforms now; returns the same shape as getSocial */
  syncSocial() {
    return post('/social/sync');
  },

  /** settings: fbPageId, igUserId, ytChannel (+ metaToken, ytApiKey, write-only; "" removes) */
  async saveSocialSettings(settings) {
    return (await post('/social/settings', { settings })).settings;
  },

  /** Sends last month's profit summary to the signed-in admin's phone */
  sendFinanceSummaryTest() {
    return post("/finance/summary-test");
  },

  /** Lifetime Premium sales, founding seats left, recent sales */
  getLifetime() {
    return callAdminEndpoint('/lifetime');
  },

  /** /premium landing page funnel by source and campaign, last 30 days */
  getLanding() {
    return callAdminEndpoint('/landing');
  },

  /** Invite contacts + saved message; sync=true also checks who has joined */
  getPromo(sync = true) {
    return callAdminEndpoint(`/promo${sync ? '' : '?sync=0'}`);
  },

  addPromoContacts(entries, countryCode) {
    return post('/promo/add', { entries, countryCode });
  },

  /** change: { status } | { note } | { group } | { inviteSent: true } */
  async updatePromoContact(code, change) {
    const res = await post('/promo/update', { code, change });
    return res.contact;
  },

  deletePromoContact(code) {
    return post('/promo/delete', { code });
  },

  async savePromoConfig(inviteTemplate, countryCode) {
    const res = await post('/promo/config', { inviteTemplate, countryCode });
    return res.config;
  },

  /** Phone alert settings for the signed-in admin */
  getAlertSettings() {
    return callAdminEndpoint('/alerts');
  },

  /** kinds: { errors, reviews, subscribers } booleans */
  saveAlertSettings(kinds) {
    return post('/alerts/settings', { kinds });
  },

  sendTestAlert() {
    return post('/alerts/test');
  },

  estimateNotificationRecipients(filter) {
    return post('/notifications/estimate', filter);
  },

  sendNotification(payload) {
    return post('/notifications/send', payload);
  },

  cancelScheduledNotification(id) {
    return post('/notifications/cancel', { id });
  },

  async getNotificationHistory() {
    const res = await callAdminEndpoint('/notifications/history');
    return res.history || [];
  }
};
