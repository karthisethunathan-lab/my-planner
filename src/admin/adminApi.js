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

async function callAdminEndpoint(endpoint, options = {}) {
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
    throw new Error(body?.error || body?.message || `Server error (${response.status})`);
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
  /** Overview, analytics, subscriptions, attention counters, tracks and builds */
  getDashboardData(days = 30) {
    return callAdminEndpoint(`/dashboard?days=${days}`);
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

  getUsers({ tab = 'all', search = '', sortBy = 'createdAt', sortDir = 'desc', page = 1, pageSize = 20, exportCsv = false }) {
    return post('/users', { tab, search, sortBy, sortDir, page, pageSize, exportCsv });
  },

  /** Grant or revoke complimentary Premium (not for paid subscriptions) */
  setUserPremium(uid, action, { planTier = 'yearly', reason = '' } = {}) {
    return post('/users/premium', { uid, action, planTier, reason });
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
  },

  async getBuilds() {
    const res = await callAdminEndpoint('/builds');
    return res.builds || [];
  }
};
