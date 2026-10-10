import { Capacitor, registerPlugin } from '@capacitor/core';
import { doc, updateDoc } from 'firebase/firestore';

// Register the custom native HabitWidget plugin
const HabitWidget = registerPlugin('HabitWidget');

/**
 * Pushes the latest habits and progress into the Android home screen widget's
 * SharedPreferences storage so the widget on the home screen updates immediately.
 */
export const syncHabitsToNativeWidget = async (user, goals = [], progress = {}) => {
  if (!Capacitor.isNativePlatform()) return;

  try {
    let idToken = '';
    let refreshToken = '';
    let uid = '';

    if (user && user.uid && user.uid !== 'guest_user') {
      uid = user.uid;
      try {
        idToken = await user.getIdToken();
        refreshToken = user.refreshToken || user.stsTokenManager?.refreshToken || '';
      } catch (e) {
        console.warn('Could not extract user auth tokens for native widget:', e);
      }
    }

    const safeGoals = (goals || [])
      .filter(g => g && g.id)
      .map(g => ({
        id: String(g.id),
        name: String(g.name || 'Habit')
      }));

    await HabitWidget.updateWidgetData({
      uid: uid,
      idToken: idToken,
      refreshToken: refreshToken,
      apiKey: "AIzaSyDy2bpHvn3FBeJxJVjxL5gtQ0hEFVMtqXk",
      projectId: "my-monthly-planner-ab3ab",
      goals: safeGoals,
      progress: progress || {}
    });
  } catch (err) {
    console.error('Error syncing to native Android widget:', err);
  }
};

/**
 * Checks if the user checked/unchecked any habits directly on the Android home screen
 * widget while the app was in the background or closed.
 * Applies those pending toggles to Firebase Firestore and updates local state.
 */
export const checkAndSyncPendingWidgetToggles = async (user, db, onToggleApplied) => {
  if (!Capacitor.isNativePlatform() || !user || !user.uid || user.uid === 'guest_user') return;

  try {
    const res = await HabitWidget.getPendingToggles();
    const toggles = res?.toggles || [];

    if (toggles.length === 0) return;

    for (const toggle of toggles) {
      const { year, month, key, newState } = toggle;
      if (!key) continue;

      try {
        const { setDoc } = await import('firebase/firestore');
        const docRef = doc(db, 'users', user.uid, 'planner_data', `${year}-${month}`);
        await setDoc(docRef, {
          progress: {
            [key]: newState
          }
        }, { merge: true });

        if (typeof onToggleApplied === 'function') {
          onToggleApplied(key, newState);
        }
      } catch (e) {
        console.error('Failed to sync widget toggle to Firestore:', e);
      }
    }
  } catch (err) {
    console.error('Error reading pending widget toggles:', err);
  }
};

export default HabitWidget;
