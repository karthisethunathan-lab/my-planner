import { auth, db } from '../firebase';
import { collection, getDocs, doc, getDoc, setDoc, updateDoc, arrayUnion, query, orderBy, limit, addDoc } from 'firebase/firestore';

/**
 * Gets the current admin user's Firebase Auth ID token.
 */
async function getAuthHeader() {
  if (!auth.currentUser) {
    throw new Error('Not authenticated');
  }
  const token = await auth.currentUser.getIdToken(true);
  return {
    'Authorization': `Bearer ${token}`,
    'Content-Type': 'application/json'
  };
}

/**
 * Calls an admin API endpoint on the backend.
 * Falls back gracefully to Firestore if backend functions are not reachable in local dev.
 */
async function callAdminEndpoint(endpoint, options = {}) {
  try {
    const headers = await getAuthHeader();
    const response = await fetch(`/api/admin${endpoint}`, {
      ...options,
      headers: {
        ...headers,
        ...(options.headers || {})
      }
    });

    if (response.ok) {
      return await response.json();
    }

    if (response.status === 400 || response.status === 401 || response.status === 403 || response.status === 429) {
      const errBody = await response.json().catch(() => ({}));
      const apiErr = new Error(errBody.error || errBody.message || `Request rejected (${response.status})`);
      apiErr.isApiError = true;
      throw apiErr;
    }

    throw new Error(`Server returned ${response.status}`);
  } catch (err) {
    if (err.isApiError) {
      throw err;
    }
    // If backend endpoint is unavailable (e.g. running local Vite dev without functions emulator),
    // we use direct Firestore client queries as a fallback so the UI never breaks.
    console.warn(`Admin API /api/admin${endpoint} failed, checking direct Firestore fallback:`, err.message);
    return null;
  }
}

export const adminApi = {
  /**
   * Fetch Dashboard Overview and Traffic Analytics
   */
  async getDashboardData(days = 30) {
    const apiResult = await callAdminEndpoint(`/dashboard?days=${days}`);
    if (apiResult) return apiResult;

    // Real data computation directly from Firestore users collection
    const usersSnap = await getDocs(collection(db, 'users'));
    const users = usersSnap.docs.map(d => ({ uid: d.id, ...d.data() }));

    const totalUsers = users.length;
    let premiumUsers = 0;
    let freeUsers = 0;
    let googleCount = 0;
    let emailCount = 0;
    const versionMap = {};
    const platformCounts = { android: 0, web: 0, ios: 0 };

    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    let signupsToday = 0;
    let signups7Days = 0;
    let signups30Days = 0;
    let dau = 0;
    let wau = 0;
    let mau = 0;

    // Initialize real date buckets for selected range
    const signupsByDate = {};
    const conversionsByDate = {};
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const dateKey = d.toISOString().split('T')[0];
      signupsByDate[dateKey] = 0;
      conversionsByDate[dateKey] = 0;
    }

    users.forEach(u => {
      if (u.isPremium) premiumUsers++;
      else freeUsers++;

      const method = (u.signUpMethod || '').toLowerCase();
      if (method.includes('google')) googleCount++;
      else emailCount++;

      const ver = u.appVersion || '1.0.4';
      versionMap[ver] = (versionMap[ver] || 0) + 1;

      const plat = (u.platform || 'android').toLowerCase();
      if (plat === 'android') platformCounts.android++;
      else if (plat === 'ios') platformCounts.ios++;
      else platformCounts.web++;

      const signupTimeStr = u.firstSignUpDate || u.createdAt;
      if (signupTimeStr) {
        const signupDate = new Date(signupTimeStr);
        const dateKey = signupTimeStr.split('T')[0];

        if (dateKey === todayStr) signupsToday++;
        if (signupDate >= sevenDaysAgo) signups7Days++;
        if (signupDate >= thirtyDaysAgo) signups30Days++;

        if (signupsByDate[dateKey] !== undefined) {
          signupsByDate[dateKey]++;
        }
      }

      if (u.isPremium && u.premiumActivationDate) {
        const convDate = u.premiumActivationDate.split('T')[0];
        if (conversionsByDate[convDate] !== undefined) {
          conversionsByDate[convDate]++;
        }
      }

      const lastActiveStr = u.lastActive || u.createdAt;
      if (lastActiveStr) {
        const activeDate = new Date(lastActiveStr);
        if (activeDate >= oneDayAgo) dau++;
        if (activeDate >= sevenDaysAgo) wau++;
        if (activeDate >= thirtyDaysAgo) mau++;
      }
    });

    const realSignupTrend = Object.keys(signupsByDate).map(date => ({
      date,
      signups: signupsByDate[date],
      conversions: conversionsByDate[date] || 0
    }));

    // Real play stats
    const playDoc = await getDoc(doc(db, 'play_stats', 'latest'));
    let playStats = playDoc.exists() ? playDoc.data() : {
      isConfigured: false,
      lastSynced: new Date().toISOString(),
      overview: {
        totalInstalls: totalUsers,
        activeInstalls: mau || totalUsers,
        uninstalls: 0,
        averageRating: 0.0,
        totalRatings: 0,
        newReviewsCount: 0,
        crashRatePercent: 0.0,
        anrRatePercent: 0.0,
        currentProductionVersion: '1.0.4',
        currentProductionVersionCode: 5
      },
      trends: realSignupTrend.map(t => ({
        date: t.date,
        installs: t.signups,
        uninstalls: 0,
        active: mau || totalUsers,
        crashes: 0
      }))
    };

    const buildsSnap = await getDocs(query(collection(db, 'builds'), limit(20)));
    const builds = buildsSnap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.versionCode || 0) - (a.versionCode || 0));

    return {
      adminUser: {
        email: auth.currentUser?.email,
        uid: auth.currentUser?.uid
      },
      playStats,
      tracksInfo: {
        configured: false,
        tracks: [
          { track: 'production', versionName: '1.0.4', versionCode: 5, status: 'completed' },
          { track: 'open', versionName: '1.0.4', versionCode: 5, status: 'completed' },
          { track: 'closed', versionName: '1.0.4', versionCode: 5, status: 'completed' },
          { track: 'internal', versionName: '1.0.4', versionCode: 5, status: 'completed' }
        ]
      },
      builds,
      analytics: {
        summary: {
          totalUsers,
          premiumUsers,
          freeUsers,
          conversionRate: totalUsers > 0 ? `${((premiumUsers / totalUsers) * 100).toFixed(1)}%` : '0%',
          signupsToday,
          signups7Days,
          signups30Days,
          dau,
          wau,
          mau,
          googleAuthCount: googleCount,
          emailPasswordCount: emailCount
        },
        charts: {
          signupTrend: realSignupTrend,
          versionDistribution: Object.keys(versionMap).map(k => ({ version: k, count: versionMap[k] })),
          signupMethodSplit: [
            { name: 'Google OAuth', value: googleCount },
            { name: 'Email/Password', value: emailCount }
          ],
          platformCounts,
          playTrends: playStats.trends || realSignupTrend
        }
      }
    };
  },

  /**
   * Sync Google Play data on demand
   */
  async syncPlayData() {
    const res = await callAdminEndpoint('/play/sync', { method: 'POST' });
    if (res) return res;
    return { success: true, message: 'Simulated sync complete (direct mode)' };
  },

  /**
   * Fetch reviews
   */
  async getReviews() {
    const res = await callAdminEndpoint('/reviews');
    if (res?.reviews) return res.reviews;

    const snap = await getDocs(query(collection(db, 'reviews'), limit(50)));
    return snap.docs.map(d => {
      const data = d.data();
      return { id: d.id, reviewId: data.reviewId || d.id, ...data };
    });
  },

  /**
   * Reply to a review
   */
  async replyToReview(reviewId, replyText) {
    const res = await callAdminEndpoint('/play/reply', {
      method: 'POST',
      body: JSON.stringify({ reviewId, replyText })
    });
    if (res) return res;

    // Fallback: update in Firestore directly
    await setDoc(doc(db, 'reviews', reviewId), {
      reply: {
        text: replyText,
        lastModified: new Date().toISOString()
      }
    }, { merge: true });

    return { success: true, message: 'Reply saved directly to Firestore' };
  },

  /**
   * Fetch users with search, tab, and sorting
   */
  async getUsers({ tab = 'all', search = '', sortBy = 'createdAt', sortDir = 'desc', page = 1, pageSize = 20, exportCsv = false }) {
    const res = await callAdminEndpoint('/users', {
      method: 'POST',
      body: JSON.stringify({ tab, search, sortBy, sortDir, page, pageSize, exportCsv })
    });
    if (res) return res;

    // Direct Firestore fallback
    const snap = await getDocs(collection(db, 'users'));
    let users = snap.docs.map(d => {
      const data = d.data();
      return {
        uid: d.id,
        email: data.email || '',
        username: data.username || data.displayName || 'User',
        signUpMethod: data.signUpMethod || (data.email ? 'Email/Password' : 'Google OAuth'),
        firstSignUpDate: data.firstSignUpDate || data.createdAt || '',
        createdAt: data.createdAt || '',
        isPremium: data.isPremium === true,
        premiumPlanTier: data.premiumPlanTier || '',
        subscriptionStatus: data.subscriptionStatus || '',
        premiumActivationDate: data.premiumActivationDate || '',
        lastActive: data.lastActive || data.createdAt || '',
        appVersion: data.appVersion || '1.0.4',
        appBuildCode: data.appBuildCode || 5,
        platform: data.platform || 'android',
        role: data.role || 'user',
        hasFcmToken: !!data.fcmToken
      };
    });

    if (tab === 'premium') users = users.filter(u => u.isPremium);
    if (tab === 'free') users = users.filter(u => !u.isPremium);

    if (search.trim()) {
      const s = search.toLowerCase();
      users = users.filter(u =>
        u.email.toLowerCase().includes(s) ||
        u.username.toLowerCase().includes(s) ||
        u.uid.toLowerCase().includes(s)
      );
    }

    users.sort((a, b) => {
      let valA = a[sortBy] || '';
      let valB = b[sortBy] || '';
      if (typeof valA === 'string') valA = valA.toLowerCase();
      if (typeof valB === 'string') valB = valB.toLowerCase();
      if (valA < valB) return sortDir === 'asc' ? -1 : 1;
      if (valA > valB) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });

    if (exportCsv) return { users };

    const total = users.length;
    const paginated = users.slice((page - 1) * pageSize, page * pageSize);

    return {
      users: paginated,
      pagination: {
        page,
        pageSize,
        totalUsers: total,
        totalPages: Math.ceil(total / pageSize) || 1
      }
    };
  },

  /**
   * Estimate notification recipients
   */
  async estimateNotificationRecipients(filter) {
    const res = await callAdminEndpoint('/notifications/estimate', {
      method: 'POST',
      body: JSON.stringify(filter)
    });
    if (res) return res;

    const snap = await getDocs(collection(db, 'users'));
    let count = 0;
    let pushCount = 0;
    snap.docs.forEach(d => {
      const u = d.data();
      let match = true;
      if (filter.audience === 'premium' && !u.isPremium) match = false;
      if (filter.audience === 'free' && u.isPremium) match = false;
      if (filter.audience === 'version' && u.appVersion !== filter.versionFilter) match = false;
      if (filter.audience === 'specific') {
        const target = (filter.targetUserId || '').trim().toLowerCase();
        if (!target || (d.id.toLowerCase() !== target && (u.email || '').toLowerCase() !== target)) {
          match = false;
        }
      }
      if (match) {
        count++;
        if (u.fcmToken) pushCount++;
      }
    });

    return { totalRecipients: count, nativePushRecipients: pushCount, inAppRecipients: count };
  },

  /**
   * Send notification
   */
  async sendNotification(payload) {
    // 1. Try backend endpoint first (handles FCM push + systemAlertLogs + history + rate limiting)
    const backendRes = await callAdminEndpoint('/notifications/send', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (backendRes) return backendRes;

    // 2. Fallback when backend endpoint is unreachable (local dev)
    const snap = await getDocs(collection(db, 'users'));
    const inAppAlert = {
      id: "admin-alert-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
      text: `📢 ${payload.title}: ${payload.body}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      deepLink: payload.deepLink || '',
      sentAt: new Date().toISOString()
    };

    let deliveredCount = 0;
    const targetUsers = [];
    snap.docs.forEach(d => {
      const u = d.data();
      let match = true;
      if (payload.audience === 'premium' && !u.isPremium) match = false;
      if (payload.audience === 'free' && u.isPremium) match = false;
      if (payload.audience === 'version' && u.appVersion !== payload.versionFilter) match = false;
      if (payload.audience === 'specific') {
        const target = (payload.targetUserId || '').trim().toLowerCase();
        if (!target || (d.id.toLowerCase() !== target && (u.email || '').toLowerCase() !== target)) {
          match = false;
        }
      }
      if (match) {
        targetUsers.push({ id: d.id, ...u });
      }
    });

    const isScheduled = Boolean(payload.scheduledFor);
    if (!isScheduled) {
      for (const tu of targetUsers) {
        try {
          const uRef = doc(db, 'users', tu.id);
          await updateDoc(uRef, {
            systemAlertLogs: arrayUnion(inAppAlert)
          });
          deliveredCount++;
        } catch (err) {
          console.warn('Failed to update systemAlertLogs for user', tu.id, err);
        }
      }
    }

    let historyId = 'hist_' + Date.now();
    try {
      const historyRef = await addDoc(collection(db, 'notifications_history'), {
        ...payload,
        sentAt: new Date().toISOString(),
        sentBy: auth.currentUser?.email || 'Admin',
        status: isScheduled ? 'scheduled' : 'delivered',
        deliveredCount,
        totalTargeted: targetUsers.length
      });
      historyId = historyRef.id;
    } catch (err) {
      console.warn('Could not write to notifications_history:', err.message);
    }

    return {
      success: true,
      deliveredCount,
      notification: { id: historyId, ...payload, deliveredCount }
    };
  },

  /**
   * Get notification history
   */
  async getNotificationHistory() {
    const res = await callAdminEndpoint('/notifications/history');
    if (res?.history) return res.history;

    const snap = await getDocs(query(collection(db, 'notifications_history'), limit(50)));
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => new Date(b.sentAt || 0) - new Date(a.sentAt || 0));
  },

  /**
   * Fetch builds
   */
  async getBuilds() {
    const res = await callAdminEndpoint('/builds');
    if (res?.builds) return res.builds;

    const snap = await getDocs(query(collection(db, 'builds'), limit(50)));
    return snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.versionCode || 0) - (a.versionCode || 0));
  }
};
