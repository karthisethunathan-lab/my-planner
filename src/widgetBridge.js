import { Capacitor, registerPlugin } from '@capacitor/core';
import { doc } from 'firebase/firestore';

// Register the custom native HabitWidget plugin
const HabitWidget = registerPlugin('HabitWidget');

/** Habits a free user can tick in the planner; the rest are locked behind Premium. */
export const FREE_HABIT_LIMIT = 4;

/**
 * Pushes the latest habits and progress into the Android home screen widget's
 * SharedPreferences storage so the widget on the home screen updates immediately.
 * The widget shows only the habits the user can tick in the app (the first 4 without
 * Premium) and follows the app's light or dark theme.
 */
export const syncHabitsToNativeWidget = async (user, goals = [], progress = {}, { isPremium = false, isDarkMode = false } = {}) => {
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
      .slice(0, isPremium ? undefined : FREE_HABIT_LIMIT)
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
      progress: progress || {},
      darkMode: !!isDarkMode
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

/**
 * Sends today's Daily Tasks (open ones, and ones finished today) to the Daily Tasks widget.
 * Daily Tasks are Premium: without it the widget shows a short note instead of the list.
 */
export const syncTasksToNativeWidget = async (tasks = [], { isPremium = false, isDarkMode = false } = {}) => {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const today = new Date().toDateString();
    const shown = isPremium ? (tasks || [])
      .filter(t => t && t.id && (!t.isCompleted || t.completedDate === today))
      .map(t => ({ id: String(t.id), text: String(t.text || 'Task').slice(0, 200), isCompleted: !!t.isCompleted, completedDate: t.completedDate || '' })) : [];
    await HabitWidget.updateTaskWidget({ tasks: shown, isPremium: !!isPremium, darkMode: !!isDarkMode });
  } catch (err) {
    console.warn('Could not update the Daily Tasks widget:', err?.message || err);
  }
};

/** Task ticks made on the widget since last asked: [{ taskId, isCompleted, completedDate }]. Read once. */
export const getPendingWidgetTaskToggles = async () => {
  if (!Capacitor.isNativePlatform()) return [];
  try { return (await HabitWidget.getPendingTaskToggles())?.toggles || []; } catch { return []; }
};

/** The screen a widget button asked the app to open ('dailyTasks'), once; '' if none. */
export const consumeWidgetLaunchView = async () => {
  if (!Capacitor.isNativePlatform()) return '';
  try { return (await HabitWidget.consumeLaunchView())?.view || ''; } catch { return ''; }
};
