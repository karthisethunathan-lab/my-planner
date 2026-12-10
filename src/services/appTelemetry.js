import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { PushNotifications } from '@capacitor/push-notifications';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { PLAY_STORE_URL } from '../appLinks';
import { getReferral } from './referral';

// Opens the app's Google Play page (used by "update available" notifications)
export function openPlayStoreListing() {
  window.open(PLAY_STORE_URL, '_blank', 'noopener,noreferrer');
}

/**
 * Initializes app telemetry & push notifications on user login/launch.
 * Updates user document with:
 * - platform: 'android' | 'ios' | 'web'
 * - appVersion: e.g. "1.0.4"
 * - appBuildCode: e.g. 5
 * - lastActive: ISO string
 * - signUpMethod: derived if missing
 * - firstSignUpDate: derived if missing
 * - fcmToken: FCM registration token (if granted on native device)
 */
export async function initializeUserTelemetry(user) {
  if (!user || !user.uid) return;

  try {
    const isNative = Capacitor.isNativePlatform();
    const platform = isNative ? Capacitor.getPlatform() : 'web';
    let appVersion = '1.0.16';
    let appBuildCode = 17;

    if (isNative) {
      try {
        const appInfo = await App.getInfo();
        if (appInfo.version) appVersion = appInfo.version;
        if (appInfo.build) appBuildCode = parseInt(appInfo.build, 10) || appInfo.build;
      } catch (err) {
        console.warn('Could not read native App.getInfo():', err);
      }
    }

    const userRef = doc(db, 'users', user.uid);
    // On a brand-new sign-up this runs as soon as Firebase signs the user in, which can be before
    // the sign-up screen has written the profile. Wait for it (up to ~12s) instead of skipping.
    let userDocSnap = await getDoc(userRef);
    for (let i = 0; i < 8 && !userDocSnap.exists(); i++) {
      await new Promise(r => setTimeout(r, 1500));
      userDocSnap = await getDoc(userRef);
    }

    const updatePayload = {
      lastActive: new Date().toISOString(),
      platform: platform,
      appVersion: appVersion,
      appBuildCode: appBuildCode
    };

    if (userDocSnap.exists()) {
      const data = userDocSnap.data();

      // Where this install came from (invite code, campaign or organic Play install).
      // An invite code always wins: an existing user who reinstalls from a friend's invite link
      // replaces an earlier record that had no code. The first record is kept as firstReferral.
      try {
        const r = await getReferral();
        const old = data.referral || null;
        const hasNewCode = !!r?.code && r.code !== old?.code;
        if (r && (hasNewCode || (!old && (r.code || r.source)))) {
          updatePayload.referral = r;
          if (old && !data.firstReferral) updatePayload.firstReferral = old;
        }
        // Raw install referrer of this install, kept for troubleshooting invite tracking
        if (r?.raw && r.raw !== data.lastInstallReferrer) updatePayload.lastInstallReferrer = r.raw;
      } catch { /* never block sign-in on this */ }

      // Ensure firstSignUpDate exists
      if (!data.firstSignUpDate) {
        updatePayload.firstSignUpDate = user.metadata?.creationTime
          ? new Date(user.metadata.creationTime).toISOString()
          : data.createdAt || new Date().toISOString();
      }

      // Ensure signUpMethod exists
      if (!data.signUpMethod) {
        const providerId = user.providerData?.[0]?.providerId;
        if (providerId === 'google.com') {
          updatePayload.signUpMethod = 'Google OAuth';
        } else if (providerId === 'password') {
          updatePayload.signUpMethod = 'Email/Password';
        } else {
          updatePayload.signUpMethod = providerId ? `OAuth (${providerId})` : 'Email/Password';
        }
      }

      // Check if admin email and set role to admin if not already
      const adminEmails = ['karthisethunathan@gmail.com', 'admin@fireapps.in'];
      if (user.emailVerified && adminEmails.includes(user.email?.toLowerCase()) && data.role !== 'admin') {
        updatePayload.role = 'admin';
      }

      await updateDoc(userRef, updatePayload);
    }

    // Register push notifications on native devices
    if (isNative) {
      registerNativePushNotifications(user.uid);
    }
  } catch (err) {
    console.warn('initializeUserTelemetry error:', err);
  }
}

/**
 * Request notification permissions and register token for FCM
 */
async function registerNativePushNotifications(uid) {
  try {
    let permStatus = await PushNotifications.checkPermissions();

    if (permStatus.receive === 'prompt') {
      permStatus = await PushNotifications.requestPermissions();
    }

    if (permStatus.receive !== 'granted') {
      console.log('Push notification permission was not granted:', permStatus.receive);
      return;
    }

    // The server sends to this channel; without it Android falls back to a low-priority default channel.
    try {
      await PushNotifications.createChannel({
        id: 'planner_announcements',
        name: 'Announcements & updates',
        description: 'News and app updates from Monthly Planner',
        importance: 4,
        visibility: 1,
        sound: 'default',
        vibration: true,
      });
    } catch (e) {
      console.warn('Could not create notification channel:', e);
    }

    // Register with FCM
    await PushNotifications.register();

    // Listeners
    PushNotifications.addListener('registration', async (token) => {
      console.log('Push registration success, token:', token.value);
      try {
        const userRef = doc(db, 'users', uid);
        await updateDoc(userRef, {
          fcmToken: token.value,
          fcmTokenUpdatedAt: new Date().toISOString()
        });
      } catch (e) {
        console.error('Failed to update user doc with FCM token:', e);
      }
    });

    PushNotifications.addListener('registrationError', (error) => {
      console.error('Push notification registration error:', error);
    });

    PushNotifications.addListener('pushNotificationReceived', (notification) => {
      console.log('Push notification received in foreground:', notification);
    });

    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      console.log('Push notification action performed:', action);
      const data = action.notification?.data;
      if (data?.screen === 'update') {
        openPlayStoreListing();
      } else if (data?.screen) {
        // Optional deep link navigation logic
        window.location.hash = data.screen;
      }
    });
  } catch (err) {
    console.error('Push notification setup error:', err);
  }
}
