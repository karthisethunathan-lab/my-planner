// src/MonthlyPlanner.jsx
import React, { useState, useEffect, useRef } from 'react';
import {
  RadialBarChart, RadialBar, PolarAngleAxis,
  Tooltip, ResponsiveContainer,
  AreaChart, Area, XAxis, YAxis, CartesianGrid
} from 'recharts';
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, onSnapshot, serverTimestamp } from "firebase/firestore";
import { signOut } from "firebase/auth";
import { db, auth } from "./firebase";
import './MonthlyPlanner.css';
import InfoPage from './legal/InfoPage';
import SidebarMenu from './SidebarMenu';
import { AddHabitSheet, HabitsPage } from './HabitsHub';
import { splitHabitName } from './habitsData';
import { PLAY_STORE_URL } from './appLinks';
import { openPlayStoreListing } from './services/appTelemetry';
import HeatmapCalendar from './HeatmapCalendar';
import { ProgressRing } from './GrowthBits';
import { VIZ_ICONS, GRIP_ICON } from './growthIcons';
import useHabitReorder from './useHabitReorder';
import MiniWidget from './MiniWidget';
import LoadingScreen from './LoadingScreen';
import { syncHabitsToNativeWidget, checkAndSyncPendingWidgetToggles, syncTasksToNativeWidget, getPendingWidgetTaskToggles, consumeWidgetLaunchView } from './widgetBridge';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { reminderSupported, scheduleDailyReminders } from './services/dailyReminder';
import { scheduleWaterReminders } from './services/waterReminder';
import { NativePurchases, PURCHASE_TYPE } from '@capgo/native-purchases';
import { reportCrash } from './services/crashTelemetry';
import { runBackHandlers } from './services/backStack';

/**
 * Habits still open today, as the planner shows them: every habit the user can tick (free plan:
 * the first 4) that is not ticked or given a reason today, except an alternate-day habit ticked
 * yesterday, and a weekly or monthly habit whose target for this week or month is already met.
 */
const LIFETIME_CACHE_KEY = 'mp_lifetime_offer';
function readLifetimeCache() {
  try { return JSON.parse(localStorage.getItem(LIFETIME_CACHE_KEY)) || {}; } catch { return {}; }
}
function writeLifetimeCache(patch) {
  try { localStorage.setItem(LIFETIME_CACHE_KEY, JSON.stringify({ ...readLifetimeCache(), ...patch, at: Date.now() })); } catch { /* storage full or blocked */ }
}

function countOpenHabitsToday({ goals, progress, reasonNotes, isPremium, year, month, day }) {
  const done = (id, d) => !!progress[`${year}-${month}-${id}-${d}`];
  const ticksBetween = (id, from, to) => { let n = 0; for (let d = from; d <= to; d++) if (done(id, d)) n++; return n; };
  return (goals || []).filter((g, index) => {
    if (!isPremium && index >= 4) return false;
    if (done(g.id, day) || (reasonNotes || {})[`${year}-${month}-${g.id}-${day}`]) return false;
    const target = Number(g.frequencyValue) || 1;
    if (g.frequencyType === 'alternate') return !done(g.id, day - 1);
    if (g.frequencyType === 'weekly') { const start = Math.floor((day - 1) / 7) * 7 + 1; return ticksBetween(g.id, start, start + 6) < target; }
    if (g.frequencyType === 'monthly') return ticksBetween(g.id, 1, 31) < target;
    return true;
  }).length;
}

class PlannerErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { hasError: false, errorMessage: '' }; }
  static getDerivedStateFromError(error) { return { hasError: true, errorMessage: error.toString() }; }
  componentDidCatch(error, errorInfo) { console.error("Planner Crash Details:", error, errorInfo); }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '40px', background: '#ffebee', color: '#b91c1c', margin: '20px', borderRadius: '12px', fontFamily: 'monospace' }}>
          <h2 style={{ fontSize: '24px', fontWeight: 'bold' }}>⚠️ Application Crashed</h2>
          <p style={{ marginTop: '10px', fontSize: '16px' }}>{this.state.errorMessage}</p>
          <p style={{ marginTop: '20px', color: '#475569' }}>Please share this message with me so I can correct the formatting constraint.</p>
        </div>
      );
    }
    return this.props.children;
  }
}

// Line icons for the Premium benefits list (24px grid, currentColor)
const PwIcon = ({ children }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
const PW_ICONS = {
  infinity: <PwIcon><path d="M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z" /></PwIcon>,
  chart: <PwIcon><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 5-6" /></PwIcon>,
  checklist: <PwIcon><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" /></PwIcon>,
  moon: <PwIcon><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></PwIcon>,
  cloud: <PwIcon><path d="M17.5 19H7a5 5 0 1 1 1.1-9.9A6 6 0 0 1 19.6 11a4 4 0 0 1-2.1 8z" /><path d="M12 13v5M9.5 15.5 12 13l2.5 2.5" /></PwIcon>,
};

// Google Play Billing errors caused by the phone itself (no Play Store, outdated Play Store,
// emulator, work profile). These are not app bugs, so they get a clear message and no crash report.
function isPlayBillingUnavailableError(err) {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return ['FEATURE_NOT_SUPPORTED', 'BILLING_UNAVAILABLE', 'SERVICE_UNAVAILABLE', 'SERVICE_DISCONNECTED'].includes(code)
    || msg.includes('billing is not available')
    || msg.includes('does not support productdetails')
    || msg.includes('billing service unavailable')
    || msg.includes('billing_unavailable');
}
const PLAY_BILLING_UNAVAILABLE_MSG = 'Google Play purchases are not available on this phone right now. Please update the Google Play Store app (open Play Store → Profile → Settings → About → Update Play Store), make sure you are signed in to Play Store, and try again.';

// Month results popup: wording, icon and confetti depend on how much of the month was done
function getMonthResultTier(pct, habitCount) {
  if (!habitCount) return { key: 'empty', icon: '📘', title: 'Month closed', confetti: 0, accent: '#64748b',
    message: 'No habits were tracked this month. Add a few small habits next month and start building momentum.' };
  if (pct >= 90) return { key: 'outstanding', icon: '🏆', title: 'Outstanding month!', confetti: 120, accent: '#f48c24',
    message: "You hit almost every target. That's real consistency. Keep the same rhythm next month." };
  if (pct >= 70) return { key: 'great', icon: '🥇', title: 'Great month!', confetti: 45, accent: '#10b981',
    message: 'Most of your targets are done. A little more consistency and next month can be your best yet.' };
  if (pct >= 50) return { key: 'good', icon: '💪', title: 'Good effort', confetti: 0, accent: '#207585',
    message: 'You completed more than half of your targets. Focus on the habits you missed most and build from here.' };
  if (pct >= 25) return { key: 'building', icon: '🌱', title: 'Month wrapped up', confetti: 0, accent: '#207585',
    message: 'Every check-in counts. Next month, try fewer habits or easier targets so they are simpler to keep.' };
  return { key: 'restart', icon: '📘', title: 'Month closed', confetti: 0, accent: '#64748b',
    message: "This month didn't go as planned, and that's okay. Start next month with one or two small habits you can do every day." };
}

// Edit / delete icons for habit rows (matrix grid and single-day view)
const ROW_ICONS = {
  edit: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>,
  trash: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /></svg>,
};

// Completed daily tasks are kept for 7 days (today + the 6 days before), then dropped.
const HISTORY_DAYS = 7;
const completedDayAge = (task) => {
  const done = new Date(task.completedDate || '');
  if (Number.isNaN(done.getTime())) return Infinity;
  done.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((today.getTime() - done.getTime()) / 86400000);
};
const isTaskInHistoryWindow = (task) => !task.isCompleted || completedDayAge(task) < HISTORY_DAYS;
const pruneExpiredDailyTasks = (tasks) => (Array.isArray(tasks) ? tasks.filter(isTaskInHistoryWindow) : []);

const MonthlyPlanner = ({ user, userRole, isGuest, onExitGuest, isDarkMode, toggleTheme }) => {
  // Keep a ref of isDarkMode so Firestore listeners can read the current value without stale closures
  const isDarkModeRef = React.useRef(isDarkMode);
  React.useEffect(() => { isDarkModeRef.current = isDarkMode; }, [isDarkMode]);

  const parseDateSafely = (d) => {
    if (!d) return null;
    if (typeof d.toDate === 'function') return d.toDate();
    const dateObj = new Date(d);
    return isNaN(dateObj.getTime()) ? null : dateObj;
  };

  const calculateLevel = (xpVal) => Math.floor(Math.sqrt((xpVal || 0) / 100)) + 1;

  const getLevelProgressInfo = (xpVal) => {
    const val = xpVal || 0;
    const lvl = Math.floor(Math.sqrt(val / 100)) + 1;
    const startXP = Math.pow(lvl - 1, 2) * 100;
    const nextXP = Math.pow(lvl, 2) * 100;
    const diff = nextXP - startXP;
    const pct = diff > 0 ? Math.min(100, Math.max(0, Math.round(((val - startXP) / diff) * 100))) : 0;
    return { level: lvl, currentXp: val, startXp: startXP, nextXp: nextXP, pct };
  };

  const saveGuestProfile = (fields) => {
    const guestProfileStr = localStorage.getItem('guest_user_profile');
    let pData = {};
    if (guestProfileStr) {
      try { pData = JSON.parse(guestProfileStr); } catch { /* ignore corrupt guest data */ }
    }
    const updated = { ...pData, ...fields };
    localStorage.setItem('guest_user_profile', JSON.stringify(updated));
  };

  const today = new Date();
  const currentRealDayNum = today.getDate();

  // Full-screen info page: 'privacy' | 'terms' | 'help' | null
  const [infoPage, setInfoPage] = useState(null);
  const [showMiniWidget, setShowMiniWidget] = useState(false);
  const [customAlert, setCustomAlert] = useState({ show: false, message: '', title: '', type: 'info' });
  const [customConfirm, setCustomConfirm] = useState({ show: false, message: '', title: '', resolve: null });

  const showAlert = (message, title = "System Notification", type = "info") => {
    setCustomAlert({ show: true, message, title, type });
  };
  const showConfirm = (message, title = "Please Confirm") => {
    return new Promise((resolve) => {
      setCustomConfirm({ show: true, message, title, resolve });
    });
  };

  const [selectedMonth, setSelectedMonth] = useState(today.getMonth());
  const [selectedYear, setSelectedYear] = useState(today.getFullYear());
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [habitSheetSuggestion, setHabitSheetSuggestion] = useState(null);
  // Sticky header: hides while scrolling down, comes back as soon as the user scrolls up
  const [isHeaderHidden, setIsHeaderHidden] = useState(false);
  const [isHeaderScrolled, setIsHeaderScrolled] = useState(false);
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = Math.max(0, window.scrollY);
      const delta = y - lastY;
      setIsHeaderScrolled(y > 8);
      if (y < 80) setIsHeaderHidden(false);
      else if (delta > 6) setIsHeaderHidden(true);
      else if (delta < -6) setIsHeaderHidden(false);
      if (Math.abs(delta) > 6 || y < 80) lastY = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  // Read marker captured when the notification panel opens, so new items stay highlighted while it is open.
  const [notifSeenBeforeOpenMs, setNotifSeenBeforeOpenMs] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const [activeMobileDay, setActiveMobileDay] = useState(currentRealDayNum);

  const [userDataProfile, setUserDataProfile] = useState({ username: 'User', dob: '' });
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editDob, setEditDob] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);


  const [isMonthLocked, setIsMonthLocked] = useState(false);
  const [showCelebrationPopup, setShowCelebrationPopup] = useState(false);
  const [confettiParticles, setConfettiParticles] = useState([]);
  const [microConfetti, setMicroConfetti] = useState([]);
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);

  const [currentActiveView, setCurrentActiveView] = useState('matrix');
  const [dailyTasks, setDailyTasks] = useState([]);
  const [newDailyTaskInput, setNewDailyTaskInput] = useState('');
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [editingTaskText, setEditingTaskText] = useState('');
  const [systemAlertLogs, setSystemAlertLogs] = useState([]);
  // When the user last opened the bell; alerts sent after it count as unread.
  const [alertsLastSeenAt, setAlertsLastSeenAt] = useState(null);

  const [goals, setGoals] = useState([]);
  const [progress, setProgress] = useState({});
  const [editingId, setEditingId] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [editingFreqType, setEditingFreqType] = useState('daily');
  const [editingFreqValue, setEditingFreqValue] = useState(1);
  const [unlockedBoxes, setUnlockedBoxes] = useState({});

  const [doubleClickModal, setDoubleClickModal] = useState({ show: false, key: '', goalId: '', day: '' });
  const [reasonNotes, setReasonNotes] = useState({});
  const [reasonInput, setReasonInput] = useState('');
  const [mobileLayoutMode, setMobileLayoutMode] = useState('daily');

  const [isPremium, setIsPremium] = useState(false);
  // True once the plan has been read, so the home screen widget never gets a guess
  const [premiumKnown, setPremiumKnown] = useState(false);
  const [trialActivationDate, setTrialActivationDate] = useState(null);
  const [isTrialExpiredPopupOpen, setIsTrialExpiredPopupOpen] = useState(false);
  const [xp, setXp] = useState(0);
  // Always the latest XP, so quick taps in a row never add to a stale value
  const xpRef = useRef(0);
  const setXpTracked = (next) => { xpRef.current = next; setXp(next); };
  const [pickedRingId, setPickedRingId] = useState(null);
  const [trendIdx, setTrendIdx] = useState(null);
  const [heatmapMonths, setHeatmapMonths] = useState({});
  const [heatmapVersion, setHeatmapVersion] = useState(0);
  const [levelUpLevel, setLevelUpLevel] = useState(null);
  const [dashboardVisualView, setDashboardVisualView] = useState('rings');
  const [isPaywallOpen, setIsPaywallOpen] = useState(false);
  const [paywallReason, setPaywallReason] = useState('');
  const [selectedBillingPeriod, setSelectedBillingPeriod] = useState('monthly');
  const [upgradeChoice, setUpgradeChoice] = useState('yearly');
  const selectedBillingPeriodRef = React.useRef(selectedBillingPeriod);
  React.useEffect(() => { selectedBillingPeriodRef.current = selectedBillingPeriod; }, [selectedBillingPeriod]);
  const [renderNowMs] = useState(() => Date.now());
  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);
  const [subscriptionDetails, setSubscriptionDetails] = useState({ id: '', status: '', planTier: '', activationDate: '', cancelledDate: '', cancelAtCycleEnd: false, paymentProvider: 'razorpay', expiryTime: '' });
  const [cancellingSubscription, setCancellingSubscription] = useState(false);
  const [playPrices, setPlayPrices] = useState({ monthly: null, yearly: null });
  // Lifetime Premium: price, founding seats and upgrade eligibility come from the server
  // The last offer is kept on the device so the Premium window shows the Lifetime card at once;
  // a fresh copy loads when the app starts and again each time the window opens.
  const [lifetimeOffer, setLifetimeOffer] = useState(() => readLifetimeCache().offer || null);
  const [lifetimePlayPrices, setLifetimePlayPrices] = useState(() => readLifetimeCache().playPrices || {});
  const [lifetimeLoading, setLifetimeLoading] = useState(() => !readLifetimeCache().offer);
  const [restoringPurchases, setRestoringPurchases] = useState(false);
  const playSyncedThisSessionRef = React.useRef(false);
  // Latest Play purchase on the profile, and whether we sent the user to Play to resubscribe.
  const playPurchaseRef = React.useRef(null);
  const awaitingPlayResubscribeRef = React.useRef(false);
  const [playRecheckTick, setPlayRecheckTick] = useState(0);

  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const years = Array.from({ length: 7 }, (_, i) => 2024 + i);
  const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
  const daysArray = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  const getDayName = (year, month, day) => { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(year, month, day).getDay()]; };
  const getWeekNumberFromDay = (day) => Math.floor((day - 1) / 7) + 1;

  const safeUserId = user?.uid || 'temp_loading_id';
  const activeUid = safeUserId;
  const docRef = doc(db, "users", activeUid, "planner_data", `${selectedYear}-${selectedMonth}`);
  const userProfileRef = doc(db, "users", safeUserId);

  const resolveProfileName = (data) => {
    if (!data) return 'User';
    if (typeof data.username === 'string' && data.username.trim().length > 0) return data.username.trim();
    if (typeof data.name === 'string' && data.name.trim().length > 0) return data.name.trim();
    if (data.firstName || data.lastName) return `${data.firstName || ''} ${data.lastName || ''}`.trim();
    return 'User';
  };

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Sync habits and progress to native Android home screen widget whenever they change.
  // The widget always shows today, so only sync while the current month is on screen.
  useEffect(() => {
    const now = new Date();
    const isCurrentMonth = selectedYear === now.getFullYear() && selectedMonth === now.getMonth();
    if (Capacitor.isNativePlatform() && !isLoading && premiumKnown && isCurrentMonth) {
      syncHabitsToNativeWidget(user, goals, progress, { isPremium, isDarkMode });
    }
  }, [user, goals, progress, isLoading, selectedYear, selectedMonth, isPremium, premiumKnown, isDarkMode]);

  // Daily Tasks widget: keep it in step with the tasks, plan and theme
  useEffect(() => {
    if (Capacitor.isNativePlatform() && !isLoading && premiumKnown) {
      syncTasksToNativeWidget(dailyTasks, { isPremium, isDarkMode });
    }
  }, [dailyTasks, isLoading, premiumKnown, isPremium, isDarkMode]);

  // Check for and apply any habit toggles performed directly on the Android home screen widget
  useEffect(() => {
    if (Capacitor.isNativePlatform() && user && user.uid) {
      checkAndSyncPendingWidgetToggles(user, db, (key, newState) => {
        setProgress(prev => ({ ...prev, [key]: newState }));
      });

      // Also sync when returning to app foreground from home screen
      const appStateListener = App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          checkAndSyncPendingWidgetToggles(user, db, (key, newState) => {
            setProgress(prev => ({ ...prev, [key]: newState }));
          });
          // Back from the Play Store after "Resubscribe": re-check so auto-renew shows as on again.
          if (awaitingPlayResubscribeRef.current && playPurchaseRef.current) {
            awaitingPlayResubscribeRef.current = false;
            setPlayRecheckTick(t => t + 1);
          }
        }
      });

      return () => {
        appStateListener.then(l => l.remove()).catch(() => {});
      };
    }
  }, [user]);

  // Daily reminder (Android): re-plan when today's ticks change. Today's open habits are only
  // known while the current month is on screen; otherwise the last known count for today is kept.
  useEffect(() => {
    if (!reminderSupported()) return undefined;
    const t = setTimeout(() => {
      const now = new Date();
      if (selectedYear !== now.getFullYear() || selectedMonth !== now.getMonth()) { scheduleDailyReminders(); return; }
      scheduleDailyReminders({ remainingToday: countOpenHabitsToday({ goals, progress, reasonNotes, isPremium, year: selectedYear, month: selectedMonth, day: now.getDate() }) });
    }, 1500);
    return () => clearTimeout(t);
  }, [goals, progress, reasonNotes, isPremium, selectedYear, selectedMonth]);

  // Coming back to the app moves the 14-day reminder window forward
  useEffect(() => {
    if (!reminderSupported()) return undefined;
    scheduleWaterReminders(); // repeats daily on its own; this re-arms it after an app update
    const l = App.addListener('resume', () => scheduleDailyReminders());
    return () => { l.then(x => x.remove()).catch(() => {}); };
  }, []);

  // Android back button: close the top-most layer first, then go back to the home screen,
  // and only leave the app after a second press within 2 seconds on the home screen.
  const [showExitHint, setShowExitHint] = useState(false);
  const lastBackOnHomeRef = useRef(0);
  const backHandlerRef = useRef(() => {});
  // Refreshed after every render so the native listener always sees current state
  useEffect(() => { backHandlerRef.current = () => {
    if (runBackHandlers()) return;                       // sheets and dialogs inside child components
    if (customConfirm.show) { customConfirm.resolve?.(false); setCustomConfirm(prev => ({ ...prev, show: false, resolve: null })); return; }
    if (customAlert.show) { setCustomAlert(prev => ({ ...prev, show: false })); return; }
    if (levelUpLevel) { setLevelUpLevel(null); return; }
    if (showCelebrationPopup) { setShowCelebrationPopup(false); return; }
    if (doubleClickModal.show) { setDoubleClickModal(prev => ({ ...prev, show: false })); return; }
    if (isTrialExpiredPopupOpen) { setIsTrialExpiredPopupOpen(false); return; }
    if (isPaywallOpen) { setIsPaywallOpen(false); return; }
    if (isSubscriptionModalOpen) { setIsSubscriptionModalOpen(false); return; }
    if (isProfileModalOpen) { setIsProfileModalOpen(false); return; }
    if (isGoalModalOpen) { setIsGoalModalOpen(false); setHabitSheetSuggestion(null); return; }
    if (showNotifications) { setShowNotifications(false); return; }
    if (showMiniWidget) { setShowMiniWidget(false); return; }
    if (infoPage) { setInfoPage(null); return; }
    if (isMenuOpen) { setIsMenuOpen(false); return; }
    if (editingId) { setEditingId(null); return; }
    if (editingTaskId) { setEditingTaskId(null); return; }
    if (currentActiveView !== 'matrix') { setCurrentActiveView('matrix'); window.scrollTo({ top: 0 }); return; }
    const now = Date.now();
    if (now - lastBackOnHomeRef.current < 2000) {
      setShowExitHint(false);
      App.minimizeApp();
      return;
    }
    lastBackOnHomeRef.current = now;
    setShowExitHint(true);
  }; });

  useEffect(() => {
    if (!showExitHint) return undefined;
    const t = setTimeout(() => setShowExitHint(false), 2000);
    return () => clearTimeout(t);
  }, [showExitHint]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    const listener = App.addListener('backButton', () => backHandlerRef.current());
    return () => { listener.then(l => l.remove()).catch(() => {}); };
  }, []);

  const verifyAndActivateGooglePlayPurchase = async (transaction) => {
    if (!transaction?.purchaseToken) {
      throw new Error("Google Play did not return a valid purchase token.");
    }
    const currentAuthUser = auth.currentUser;
    if (!currentAuthUser) {
      throw new Error("Please sign in to your Cloud account to activate Premium.");
    }

    const idToken = await currentAuthUser.getIdToken();
    const response = await fetch('https://monthlyplanner.web.app/api/verifyPlaySubscription', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`
      },
      body: JSON.stringify({
        purchaseToken: transaction.purchaseToken,
        productId: transaction.productIdentifier || (selectedBillingPeriodRef.current === 'monthly' ? 'monthly_premium' : 'yearly_premium')
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const verifyErr = new Error(data.error || `Server verification failed (${response.status})`);
      verifyErr.code = data.code || '';
      throw verifyErr;
    }
    return data;
  };

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !user || isGuest) return;

    let isMounted = true;
    let listenerHandle = null;
    NativePurchases.addListener('transactionUpdated', async (transaction) => {
      try {
        const isPurchased = transaction?.purchaseState === '1' || transaction?.purchaseState === 'PURCHASED';
        if (transaction?.purchaseToken && isPurchased) {
          await verifyAndActivateGooglePlayPurchase(transaction);
          setIsLoading(false);
          setIsPaywallOpen(false);
          showAlert("🎉 Premium unlocked successfully via Google Play Billing!", "Purchase Successful", "success");
        }
      } catch (err) {
        console.error("Background Play purchase verification error:", err);
        reportCrash({
          message: `Play Billing Listener Error: ${err?.message || 'Unknown error'}`,
          stack: err?.stack || null,
          source: 'MonthlyPlanner.jsx:transactionUpdated',
          type: 'billing_error'
        });
      }
    }).then((handle) => {
      if (!isMounted && handle?.remove) {
        handle.remove();
      } else {
        listenerHandle = handle;
      }
    }).catch((err) => {
      console.warn("Could not attach NativePurchases listener:", err);
    });

    return () => {
      isMounted = false;
      if (listenerHandle?.remove) {
        listenerHandle.remove();
      }
    };
  }, [user, isGuest]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const headers = {};
        if (auth.currentUser && !isGuest) headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
        const apiBase = Capacitor.isNativePlatform() ? 'https://monthlyplanner.web.app' : '';
        const resp = await fetch(`${apiBase}/api/lifetime/offer`, { headers });
        if (!resp.ok) return;
        const offer = await resp.json();
        if (!active) return;
        setLifetimeOffer(offer);
        writeLifetimeCache({ offer });
        if (Capacitor.isNativePlatform()) {
          const skus = [offer.playSku, offer.upgradeSku].filter(Boolean);
          const { isBillingSupported } = await NativePurchases.isBillingSupported();
          if (!isBillingSupported || !skus.length) return;
          const { products } = await NativePurchases.getProducts({ productIdentifiers: skus, productType: PURCHASE_TYPE.INAPP });
          if (!active || !Array.isArray(products)) return;
          const next = {};
          products.forEach(p => { if (p.identifier && p.priceString) next[p.identifier] = p.priceString; });
          setLifetimePlayPrices(next);
          writeLifetimeCache({ playPrices: next });
        }
      } catch (err) {
        console.warn("Could not load the Lifetime offer:", err?.message || err);
      } finally {
        if (active) setLifetimeLoading(false);
      }
    })();
    return () => { active = false; };
  }, [isPaywallOpen, isSubscriptionModalOpen, isGuest, user?.uid]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || (!isPaywallOpen && !isSubscriptionModalOpen)) return;
    let active = true;
    (async () => {
      try {
        const { isBillingSupported } = await NativePurchases.isBillingSupported();
        if (!isBillingSupported || !active) return;
        const { products } = await NativePurchases.getProducts({
          productIdentifiers: ['monthly_premium', 'yearly_premium'],
          productType: PURCHASE_TYPE.SUBS
        });
        if (!active || !Array.isArray(products)) return;
        const nextPrices = { monthly: null, yearly: null };
        products.forEach(p => {
          const prodId = p.planIdentifier || p.identifier;
          if (prodId === 'monthly_premium' && p.priceString && !nextPrices.monthly) {
            nextPrices.monthly = p.priceString;
          } else if (prodId === 'yearly_premium' && p.priceString && !nextPrices.yearly) {
            nextPrices.yearly = p.priceString;
          }
        });
        setPlayPrices(nextPrices);
      } catch (err) {
        console.warn("Could not preload Play Store subscription prices:", err?.message || err);
      }
    })();
    return () => { active = false; };
  }, [isPaywallOpen, isSubscriptionModalOpen]);

  useEffect(() => {
    const systemRealDateObject = new Date();
    const isViewingCurrentActivePeriod = (selectedYear === systemRealDateObject.getFullYear() && selectedMonth === systemRealDateObject.getMonth());

    if (isViewingCurrentActivePeriod && !isLoading) {
      setTimeout(() => {
        const activeMobileTargetCardNode = document.querySelector('.active-mobile-day-card');
        const mobileCarouselTrackStripElement = document.querySelector('.mobile-day-carousel-strip');

        if (activeMobileTargetCardNode && mobileCarouselTrackStripElement) {
          const structuralCenterOffsetPosition = activeMobileTargetCardNode.offsetLeft - (mobileCarouselTrackStripElement.offsetWidth / 2) + (activeMobileTargetCardNode.offsetWidth / 2);
          mobileCarouselTrackStripElement.scrollTo({ left: structuralCenterOffsetPosition, behavior: 'smooth' });
        }
      }, 350);

      setTimeout(() => {
        const activeDesktopTodayHeaderNode = document.querySelector('.accent-orange-today-column-header');
        const desktopHorizontalScrollContainer = document.querySelector('.horizontal-table-container');

        if (activeDesktopTodayHeaderNode && desktopHorizontalScrollContainer) {
          const matrixCenterOffsetPosition = activeDesktopTodayHeaderNode.offsetLeft - (desktopHorizontalScrollContainer.offsetWidth / 2) + (activeDesktopTodayHeaderNode.offsetWidth / 2);
          desktopHorizontalScrollContainer.scrollTo({ left: matrixCenterOffsetPosition, behavior: 'smooth' });
        }
      }, 450);
    }
  }, [selectedMonth, selectedYear, isLoading, mobileLayoutMode, currentActiveView]);



  useEffect(() => {
    const handleGlobalClick = (e) => {
      if (showNotifications && !e.target.closest('.notification-bell-wrapper') && !e.target.closest('.notifications-dropdown')) setShowNotifications(false);
    };
    document.addEventListener('click', handleGlobalClick);
    return () => document.removeEventListener('click', handleGlobalClick);
  }, [showNotifications]);

  useEffect(() => {
    if (!user) return;

    if (isGuest) {
      setIsLoading(true);
      const guestProfileStr = localStorage.getItem('guest_user_profile');
      let pData = {};
      if (guestProfileStr) {
        try { pData = JSON.parse(guestProfileStr); } catch { /* ignore corrupt guest data */ }
      }
      const activeAccountName = pData.username || 'Guest Explorer';
      setUserDataProfile({
        username: activeAccountName,
        dob: pData.dob || ''
      });
      setEditUsername(activeAccountName);
      setEditDob(pData.dob || '');
      setSystemAlertLogs([]);
      const guestTasks = pruneExpiredDailyTasks(pData.dailyTasks);
      setDailyTasks(guestTasks);
      if (Array.isArray(pData.dailyTasks) && guestTasks.length !== pData.dailyTasks.length) {
        localStorage.setItem('guest_user_profile', JSON.stringify({ ...pData, dailyTasks: guestTasks }));
      }
      setSubscriptionDetails({
        id: '', status: '', planTier: '', activationDate: '', cancelledDate: '', cancelAtCycleEnd: false, paymentProvider: 'razorpay', expiryTime: ''
      });
      
      const guestTrialDate = pData.trialActivationDate || null;
      setTrialActivationDate(guestTrialDate);
      const parsedGuestTrialDate = parseDateSafely(guestTrialDate);
      const now = Date.now();
      const hasActiveTrial = parsedGuestTrialDate && (now - parsedGuestTrialDate.getTime() < 3 * 24 * 60 * 60 * 1000);
      setIsPremium(hasActiveTrial);
      setPremiumKnown(true);
      setXpTracked(pData.xp || 0);

      const isTrialExpired = parsedGuestTrialDate && (now - parsedGuestTrialDate.getTime() >= 3 * 24 * 60 * 60 * 1000);
      if (isTrialExpired && !hasActiveTrial && !sessionStorage.getItem('trial_expired_popup_shown')) {
        setIsTrialExpiredPopupOpen(true);
        sessionStorage.setItem('trial_expired_popup_shown', 'true');
      }

      const storageKey = `guest_planner_data_${selectedYear}_${selectedMonth}`;
      const guestPlannerStr = localStorage.getItem(storageKey);
      let loadedGoals = [];
      let loadedProgress = {};
      let loadedNotes = {};
      let loadedLockState = false;
      let hasDoc = false;

      if (guestPlannerStr) {
        try {
          const data = JSON.parse(guestPlannerStr);
          loadedGoals = data.goals || [];
          loadedProgress = data.progress || {};
          loadedNotes = data.reasonNotes || {};
          loadedLockState = data.isLocked || false;
          hasDoc = true;
        } catch { /* ignore corrupt guest data */ }
      }

      if (hasDoc) {
        setGoals(loadedGoals);
        setProgress(loadedProgress);
        setReasonNotes(loadedNotes);
        setIsMonthLocked(loadedLockState);
        setIsLoading(false);
      } else {
        const fallbackDefaults = [
          { id: '1', name: 'Morning Workout', frequencyType: 'weekly', frequencyValue: 5 },
          { id: '2', name: '1 Hour Coding', frequencyType: 'daily', frequencyValue: 1 },
          { id: '3', name: 'Read 15 mins', frequencyType: 'monthly', frequencyValue: 20 }
        ];
        setGoals(fallbackDefaults);
        setProgress({});
        setReasonNotes({});
        setIsMonthLocked(false);
        setIsLoading(false);
        localStorage.setItem(storageKey, JSON.stringify({
          goals: fallbackDefaults,
          progress: {},
          reasonNotes: {},
          isLocked: false
        }));
      }
      return;
    }

    setIsLoading(true);

    const unsubscribeProfile = onSnapshot(userProfileRef, (profileSnap) => {
      setPremiumKnown(true);
      if (profileSnap.exists()) {
        // 'estimate' so a just-written serverTimestamp (trial start) isn't read as null
        const pData = profileSnap.data({ serverTimestamps: 'estimate' });
        const activeAccountName = resolveProfileName(pData);

        setUserDataProfile({
          username: activeAccountName,
          dob: pData.dob || ''
        });
        setEditUsername(activeAccountName);
        setEditDob(pData.dob || '');
        setSystemAlertLogs(pData.systemAlertLogs || []);
        setAlertsLastSeenAt(pData.alertsLastSeenAt || null);
        const liveTasks = pruneExpiredDailyTasks(pData.dailyTasks);
        setDailyTasks(liveTasks);
        if (Array.isArray(pData.dailyTasks) && liveTasks.length !== pData.dailyTasks.length) {
          // Drop history older than 7 days from storage too, as the page promises
          updateDoc(userProfileRef, { dailyTasks: liveTasks }).catch(err => console.warn('Could not prune old daily tasks:', err));
        }

        setSubscriptionDetails({
          id: pData.premiumPlanTier === 'lifetime' ? (pData.lifetime?.orderId || pData.playOrderId || '') : (pData.razorpaySubscriptionId || pData.playOrderId || ''),
          status: pData.subscriptionStatus || '',
          planTier: pData.premiumPlanTier || '',
          activationDate: pData.premiumActivationDate || '',
          cancelledDate: pData.premiumCancelledDate || '',
          cancelAtCycleEnd: pData.cancelAtCycleEnd || false,
          paymentProvider: pData.paymentProvider || (pData.playPurchaseToken ? 'google_play' : 'razorpay'),
          expiryTime: pData.playExpiryTime || '',
          lifetimePurchasedAt: pData.lifetime?.purchasedAt || ''
        });

        const cloudTrialDate = pData.trialActivationDate || null;
        setTrialActivationDate(cloudTrialDate);
        const parsedCloudTrialDate = parseDateSafely(cloudTrialDate);
        const now = Date.now();
        // A trial start in the future (beyond small clock skew) is forged; treat it as no trial.
        const trialElapsedMs = parsedCloudTrialDate ? now - parsedCloudTrialDate.getTime() : null;
        const hasActiveTrial = trialElapsedMs !== null && trialElapsedMs > -5 * 60 * 1000 && trialElapsedMs < 3 * 24 * 60 * 60 * 1000;

        if (pData.isPremium === true || hasActiveTrial) {
          setIsPremium(true);
        } else {
          setIsPremium(false);
          if (isDarkModeRef.current) {
            toggleTheme();
          }
        }
        setXpTracked(pData.xp || 0);

        playPurchaseRef.current = pData.paymentProvider === 'google_play' && pData.playPurchaseToken
          ? { purchaseToken: pData.playPurchaseToken, productIdentifier: pData.playProductId || (pData.premiumPlanTier === 'yearly' ? 'yearly_premium' : 'monthly_premium') }
          : null;

        if (pData.isPremium === true && pData.paymentProvider === 'google_play' && pData.playPurchaseToken && !playSyncedThisSessionRef.current) {
          playSyncedThisSessionRef.current = true;
          verifyAndActivateGooglePlayPurchase({
            purchaseToken: pData.playPurchaseToken,
            productIdentifier: pData.playProductId || (pData.premiumPlanTier === 'yearly' ? 'yearly_premium' : 'monthly_premium')
          }).catch((syncErr) => {
            console.warn("Background Play subscription status sync:", syncErr?.message || syncErr);
          });
        }

        const isTrialExpired = parsedCloudTrialDate && (now - parsedCloudTrialDate.getTime() >= 3 * 24 * 60 * 60 * 1000);
        if (isTrialExpired && pData.isPremium !== true && !hasActiveTrial && !sessionStorage.getItem('trial_expired_popup_shown')) {
          setIsTrialExpiredPopupOpen(true);
          sessionStorage.setItem('trial_expired_popup_shown', 'true');
        }
      } else {
        setTrialActivationDate(null);
        setIsPremium(false);
        if (isDarkModeRef.current) {
          toggleTheme();
        }
      }
    }, (error) => {
      console.error("Profile state read validation failure:", error);
      setIsPremium(false);
      setPremiumKnown(true);
      if (isDarkModeRef.current) {
        toggleTheme();
      }
    });

    const unsubscribeMatrix = onSnapshot(docRef, async (matrixSnap) => {
      let documentNeedsInheritance = false;
      let loadedGoals = [];
      let loadedProgress = {};
      let loadedNotes = {};
      let loadedLockState = false;

      let docExistsWithGoals = false;
      if (matrixSnap.exists()) {
        const data = matrixSnap.data();
        loadedProgress = data.progress || {};
        loadedNotes = data.reasonNotes || {};
        loadedLockState = data.isLocked || false;
        if (Array.isArray(data.goals)) {
          loadedGoals = data.goals;
          docExistsWithGoals = true;
        } else {
          documentNeedsInheritance = true;
        }
      } else {
        documentNeedsInheritance = true;
      }

      if (!documentNeedsInheritance && docExistsWithGoals) {
        setGoals(loadedGoals);
        setProgress(loadedProgress);
        setReasonNotes(loadedNotes);
        setIsMonthLocked(loadedLockState);
        setIsLoading(false);
      } else {
        {
          try {
            let prevMonthPointer = selectedMonth - 1;
            let prevYearPointer = selectedYear;
            if (prevMonthPointer < 0) {
              prevMonthPointer = 11;
              prevYearPointer -= 1;
            }

            const previousDocRef = doc(db, "users", activeUid, "planner_data", `${prevYearPointer}-${prevMonthPointer}`);
            const prevMonthSnapshotObj = await getDoc(previousDocRef);

            let habitsToCarryForward = [];

            if (prevMonthSnapshotObj.exists() && prevMonthSnapshotObj.data().goals?.length > 0) {
              habitsToCarryForward = prevMonthSnapshotObj.data().goals;
            } else {
              const masterProfileSnap = await getDoc(userProfileRef);
              if (masterProfileSnap.exists() && masterProfileSnap.data().lastConfiguredGoals?.length > 0) {
                habitsToCarryForward = masterProfileSnap.data().lastConfiguredGoals;
              }
            }

            if (habitsToCarryForward.length > 0) {
              const cleanInheritedList = habitsToCarryForward.map(g => ({
                id: g.id,
                name: g.name,
                frequencyType: g.frequencyType,
                frequencyValue: g.frequencyValue
              }));

              setGoals(cleanInheritedList);
              setProgress(loadedProgress);
              setReasonNotes(loadedNotes);
              setIsMonthLocked(loadedLockState);

              await setDoc(docRef, {
                goals: cleanInheritedList,
                progress: loadedProgress,
                reasonNotes: loadedNotes,
                isLocked: loadedLockState
              }, { merge: true });
            } else {
              const fallbackDefaults = [
                { id: '1', name: 'Morning Workout', frequencyType: 'weekly', frequencyValue: 5 },
                { id: '2', name: '1 Hour Coding', frequencyType: 'daily', frequencyValue: 1 },
                { id: '3', name: 'Read 15 mins', frequencyType: 'monthly', frequencyValue: 20 }
              ];
              setGoals(fallbackDefaults);
              setProgress(loadedProgress);
              setReasonNotes(loadedNotes);
              setIsMonthLocked(loadedLockState);

              await setDoc(docRef, { goals: fallbackDefaults, progress: loadedProgress, reasonNotes: loadedNotes, isLocked: loadedLockState }, { merge: true });
            }
          } catch (err) {
            console.error("Advanced multi-month structural inheritance processing failure:", err);
          }
          setIsLoading(false);
        }
      }
    });

    return () => { 
      unsubscribeProfile(); 
      unsubscribeMatrix(); 
    };
  }, [selectedMonth, selectedYear, activeUid, safeUserId, user]);

  // Heatmap: every month is read once (and again after a reset); the month on screen comes live from state
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const months = {};
      try {
        if (isGuest) {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            const mm = k && k.match(/^guest_planner_data_(\d+)_(\d+)$/);
            if (mm) { try { months[`${mm[1]}-${mm[2]}`] = JSON.parse(localStorage.getItem(k)) || {}; } catch { /* unreadable month */ } }
          }
        } else {
          const snap = await getDocs(collection(db, "users", activeUid, "planner_data"));
          snap.forEach(d => { months[d.id] = d.data() || {}; });
        }
      } catch (err) {
        console.error("Failed to load heatmap data:", err);
      }
      if (!cancelled) setHeatmapMonths(months);
    })();
    return () => { cancelled = true; };
  }, [user, activeUid, isGuest, heatmapVersion]);

  const handleNavigateHome = () => { setCurrentActiveView('matrix'); setIsMenuOpen(false); };
  const handleGoToPreviousMonth = () => { if (selectedMonth === 0) { setSelectedMonth(11); setSelectedYear(prev => prev - 1); } else { setSelectedMonth(prev => prev - 1); } };
  const handleAdvanceToNextMonth = () => { if (selectedMonth === 11) { setSelectedMonth(0); setSelectedYear(prev => prev + 1); } else { setSelectedMonth(prev => prev + 1); } };

  const triggerPremiumBlockGate = (reasonText) => {
    setPaywallReason(reasonText);
    setIsPaywallOpen(true);
    return false;
  };

  // Ticks made on the Daily Tasks widget are applied here, with the same XP as ticking in the app.
  // Only once the tasks have loaded, since reading the ticks also clears them.
  const dailyTasksRef = useRef(dailyTasks);
  useEffect(() => { dailyTasksRef.current = dailyTasks; }, [dailyTasks]);
  const widgetTasksBusyRef = useRef(false);
  const applyWidgetTaskToggles = React.useCallback(async () => {
    if (widgetTasksBusyRef.current) return;
    widgetTasksBusyRef.current = true;
    try {
      const toggles = await getPendingWidgetTaskToggles();
      if (!toggles.length) return;
      let list = dailyTasksRef.current;
      let xpDiff = 0;
      for (const t of toggles) {
        const current = list.find(x => String(x.id) === String(t.taskId));
        if (!current || !!current.isCompleted === !!t.isCompleted) continue; // deleted, or already so
        list = list.map(x => (x === current ? { ...x, isCompleted: !!t.isCompleted, completedDate: t.isCompleted ? (t.completedDate || new Date().toDateString()) : '' } : x));
        xpDiff += t.isCompleted ? 5 : -5;
      }
      if (list === dailyTasksRef.current) return;
      const prevXp = xpRef.current;
      const nextXp = Math.max(0, prevXp + xpDiff);
      dailyTasksRef.current = list;
      setDailyTasks(list);
      setXpTracked(nextXp);
      if (calculateLevel(nextXp) > calculateLevel(prevXp)) setLevelUpLevel(calculateLevel(nextXp));
      if (isGuest) saveGuestProfile({ dailyTasks: list, xp: nextXp });
      else await updateDoc(userProfileRef, { dailyTasks: list, xp: nextXp }).catch(err => console.error('Could not save widget task ticks:', err));
    } finally {
      widgetTasksBusyRef.current = false;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGuest, safeUserId]);

  // "+ Add" on the Daily Tasks widget opens the app on the Daily Tasks screen (or Premium, without it)
  const openWidgetLaunchView = React.useCallback(async () => {
    const view = await consumeWidgetLaunchView();
    if (view !== 'dailyTasks') return;
    if (isPremium) setCurrentActiveView('dailyTasks');
    else triggerPremiumBlockGate("Unlocks high-authority Daily Checklists and Rolling Archives.");
  }, [isPremium]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || isLoading || !premiumKnown) return;
    const first = setTimeout(() => { applyWidgetTaskToggles(); openWidgetLaunchView(); }, 0);
    const listener = App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) { applyWidgetTaskToggles(); openWidgetLaunchView(); }
    });
    return () => { clearTimeout(first); listener.then(l => l.remove()).catch(() => {}); };
  }, [isLoading, premiumKnown, applyWidgetTaskToggles, openWidgetLaunchView]);


  // Alert time: sentAt (newer alerts) or the millisecond stamp in the id ("admin-alert-<ms>").
  const getAlertTime = (alertLog) => {
    const fromSentAt = Date.parse(alertLog?.sentAt || '');
    if (!isNaN(fromSentAt)) return fromSentAt;
    const fromId = Number(String(alertLog?.id || '').split('-').pop());
    return Number.isFinite(fromId) ? fromId : 0;
  };
  const lastSeenMs = Date.parse(alertsLastSeenAt || '') || 0;
  const unreadAlertCount = systemAlertLogs.filter(a => getAlertTime(a) > lastSeenMs).length;

  // Split "📢 Title: body" into parts for the notification panel.
  const parseAlert = (alertLog) => {
    const raw = String(alertLog?.text || '').trim();
    const m = raw.match(/^(\p{Extended_Pictographic}️?)?\s*([^:\n]{1,80}):\s+([\s\S]+)$/u);
    if (m) return { icon: m[1] || '📢', title: m[2].trim(), body: m[3].trim() };
    const e = raw.match(/^(\p{Extended_Pictographic}️?)\s*([\s\S]*)$/u);
    return e ? { icon: e[1], title: '', body: e[2] } : { icon: '📢', title: '', body: raw };
  };
  const formatAlertAge = (ms) => {
    if (!ms) return '';
    const diff = Date.now() - ms;
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'Just now';
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const day = Math.floor(hr / 24);
    if (day < 7) return `${day}d ago`;
    return new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short' });
  };

  const handleToggleNotifications = () => {
    const opening = !showNotifications;
    setShowNotifications(opening);
    if (opening) setNotifSeenBeforeOpenMs(lastSeenMs);
    if (opening && unreadAlertCount > 0) {
      const nowIso = new Date().toISOString();
      setAlertsLastSeenAt(nowIso);
      if (!isGuest) {
        updateDoc(userProfileRef, { alertsLastSeenAt: nowIso }).catch(err => console.warn('Could not save notification read state:', err));
      }
    }
  };

  const handleClearSystemAlertLogs = async () => {
    try { updateDoc(userProfileRef, { systemAlertLogs: [] }); } catch (err) { console.error(err); }
  };

  const getTaskAgeCaption = (createdDateStr) => {
    if (!createdDateStr) return "";
    const taskDate = new Date(createdDateStr); taskDate.setHours(0, 0, 0, 0);
    const referenceToday = new Date(); referenceToday.setHours(0, 0, 0, 0);
    const localizedDaysCounter = Math.floor((referenceToday.getTime() - taskDate.getTime()) / (1000 * 60 * 60 * 24));
    if (localizedDaysCounter <= 0) return "";
    if (localizedDaysCounter === 1) return "Yesterday";
    return `${localizedDaysCounter} days ago`;
  };

  const handleCreateDailyTask = async (e) => {
    e.preventDefault();
    if (!newDailyTaskInput.trim()) return;

    const newTaskItem = { id: Date.now().toString(), text: newDailyTaskInput.trim(), isCompleted: false, createdDate: new Date().toDateString(), completedDate: "" };
    const updatedTasksList = [...dailyTasks, newTaskItem];
    setDailyTasks(updatedTasksList); setNewDailyTaskInput('');
    if (isGuest) {
      saveGuestProfile({ dailyTasks: updatedTasksList });
    } else {
      try { await updateDoc(userProfileRef, { dailyTasks: updatedTasksList }); } catch (err) { console.error(err); }
    }
  };

  const handleToggleDailyTaskCheck = async (taskId, event) => {
    const currentTodayString = new Date().toDateString();
    let trackingTargetState = false;

    const updatedTasksList = dailyTasks.map(t => {
      if (t.id === taskId) {
        const nextState = !t.isCompleted;
        trackingTargetState = nextState;
        return { ...t, isCompleted: nextState, completedDate: nextState ? currentTodayString : "" };
      }
      return t;
    });

    if (trackingTargetState && event) {
      triggerMicroConfettiAnimation(event.clientX, event.clientY);
    }
    setDailyTasks(updatedTasksList);

    const diff = trackingTargetState ? 5 : -5;
    const prevXp = xpRef.current;
    const nextXp = Math.max(0, prevXp + diff);
    setXpTracked(nextXp);

    const currentLevel = calculateLevel(prevXp);
    const nextLevel = calculateLevel(nextXp);
    if (nextLevel > currentLevel) {
      setLevelUpLevel(nextLevel);
    }

    if (isGuest) {
      saveGuestProfile({ dailyTasks: updatedTasksList, xp: nextXp });
    } else {
      try {
        await updateDoc(userProfileRef, { dailyTasks: updatedTasksList, xp: nextXp });
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleDeleteDailyTask = async (taskId) => {
    const updatedTasksList = dailyTasks.filter(t => t.id !== taskId);
    setDailyTasks(updatedTasksList);
    if (isGuest) {
      saveGuestProfile({ dailyTasks: updatedTasksList });
    } else {
      try { await updateDoc(userProfileRef, { dailyTasks: updatedTasksList }); } catch (err) { console.error(err); }
    }
  };

  const handleSaveDailyTaskEdit = async (id) => {
    if (!editingTaskText.trim()) return;
    const updatedTasksList = dailyTasks.map(t => t.id === id ? { ...t, text: editingTaskText.trim() } : t);
    setDailyTasks(updatedTasksList);
    setEditingTaskId(null);
    if (isGuest) {
      saveGuestProfile({ dailyTasks: updatedTasksList });
    } else {
      try { await updateDoc(userProfileRef, { dailyTasks: updatedTasksList }); } catch (err) { console.error(err); }
    }
  };




  const handleSaveProfile = async (e) => {
    e.preventDefault(); setProfileSaving(true);
    try {
      if (isGuest) {
        saveGuestProfile({ username: editUsername.trim(), dob: editDob });
        setUserDataProfile({ username: editUsername.trim(), dob: editDob });
        setIsProfileModalOpen(false);
      } else {
        await updateDoc(userProfileRef, { username: editUsername.trim(), dob: editDob });
        setUserDataProfile({ username: editUsername.trim(), dob: editDob }); setIsProfileModalOpen(false);
      }
    } catch (err) { console.error(err); }
    setProfileSaving(false);
  };

  const triggerMicroConfettiAnimation = (clickX, clickY) => {
    const particles = Array.from({ length: 15 }).map((_, i) => ({
      id: `${Date.now()}-${i}`,
      x: clickX || window.innerWidth / 2,
      y: clickY || window.innerHeight / 2,
      angle: Math.random() * Math.PI * 2,
      speed: Math.random() * 4 + 2,
      color: ['#f48c24', '#207585', '#10b981', '#e11d48', '#7c3aed'][Math.floor(Math.random() * 5)],
      size: Math.random() * 5 + 4
    }));
    setMicroConfetti(prev => [...prev, ...particles]);
    setTimeout(() => {
      setMicroConfetti(prev => prev.filter(p => !particles.some(pNew => pNew.id === p.id)));
    }, 800);
  };

  const isFutureDay = (day) => {
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth();
    if (selectedYear > currentYear) return true;
    if (selectedYear < currentYear) return false;
    if (selectedMonth > currentMonth) return true;
    if (selectedMonth < currentMonth) return false;
    return day > currentRealDayNum;
  };

  const toggleDay = async (goalId, day, event) => {
    if (isMonthLocked) return;
    if (isFutureDay(day)) return;
    const goalIndex = goals.findIndex(g => g.id === goalId);
    if (!isPremium && goalIndex >= 4) {
      triggerPremiumBlockGate("Habits beyond the 4-habit free limit are locked. Upgrade to unlock all habits.");
      return;
    }
    const key = `${selectedYear}-${selectedMonth}-${goalId}-${day}`;
    const targetNextState = !progress[key];

    if (targetNextState && event) {
      triggerMicroConfettiAnimation(event.clientX, event.clientY);
    }

    const updatedNotes = { ...reasonNotes }; delete updatedNotes[key]; setReasonNotes(updatedNotes);
    const updatedProgress = { ...progress, [key]: targetNextState }; setProgress(updatedProgress);
    await saveToFirebase(goals, updatedProgress, isMonthLocked, updatedNotes);

    const diff = targetNextState ? 10 : -10;
    const prevXp = xpRef.current;
    const nextXp = Math.max(0, prevXp + diff);
    setXpTracked(nextXp);

    const currentLevel = calculateLevel(prevXp);
    const nextLevel = calculateLevel(nextXp);
    if (nextLevel > currentLevel) {
      setLevelUpLevel(nextLevel);
    }

    if (isGuest) {
      saveGuestProfile({ xp: nextXp });
    } else {
      try {
        await updateDoc(userProfileRef, { xp: nextXp });
      } catch (err) {
        console.error("Failed to update XP:", err);
      }
    }
  };

  const handleCheckboxDoubleClick = (goalId, day) => {
    if (isMonthLocked) return;
    if (isFutureDay(day)) return;
    const goalIndex = goals.findIndex(g => g.id === goalId);
    if (!isPremium && goalIndex >= 4) {
      triggerPremiumBlockGate("Habits beyond the 4-habit free limit are locked. Upgrade to unlock all habits.");
      return;
    }
    const key = `${selectedYear}-${selectedMonth}-${goalId}-${day}`;
    setReasonInput(reasonNotes[key] || ''); setDoubleClickModal({ show: true, key, goalId, day });
  };

  const handleSaveReasonNote = async (e) => {
    e.preventDefault(); const { key } = doubleClickModal; if (!key) return;
    const wasChecked = progress[key] === true;
    const updatedNotes = { ...reasonNotes, [key]: reasonInput.trim() }; setReasonNotes(updatedNotes);
    const updatedProgress = { ...progress, [key]: false }; setProgress(updatedProgress);
    setDoubleClickModal({ show: false, key: '', goalId: '', day: '' });
    await saveToFirebase(goals, updatedProgress, isMonthLocked, updatedNotes);
    // A missed-day note replaces the check mark, so its 10 XP goes too
    if (wasChecked) { try { await saveXp(Math.max(0, xpRef.current - XP_PER_CHECKIN)); } catch (err) { console.error('XP update failed:', err); } }
  };

  // Add Habit sheet: returns false when the habit was not added (so the sheet stays open)
  const handleAddHabitFromSheet = async (name, type, value) => {
    if (isMonthLocked) return false;
    if (!isPremium && goals.length >= 4) {
      setIsGoalModalOpen(false); setHabitSheetSuggestion(null);
      triggerPremiumBlockGate("The Free Plan allows up to 4 concurrent custom matrix habits. Upgrade to activate infinite growth.");
      return false;
    }
    const safeType = ['daily', 'weekly', 'monthly', 'alternate'].includes(type) ? type : 'daily';
    const maxVal = safeType === 'weekly' ? 7 : daysInMonth;
    const safeValue = safeType === 'daily' ? 1 : safeType === 'alternate' ? Math.ceil(daysInMonth / 2) : Math.min(maxVal, Math.max(1, Number(value) || 1));
    const newHabit = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: name.trim(), frequencyType: safeType, frequencyValue: safeValue };
    const updatedGoals = [...goals, newHabit];
    setGoals(updatedGoals);
    setIsGoalModalOpen(false); setHabitSheetSuggestion(null);
    await saveToFirebase(updatedGoals, progress);
    return true;
  };

  const openAddHabitSheet = (suggestion = null) => {
    if (!isPremium && goals.length >= 4) {
      triggerPremiumBlockGate("The Free Plan allows up to 4 concurrent custom matrix habits. Upgrade to activate infinite growth.");
      return;
    }
    setHabitSheetSuggestion(suggestion);
    setIsGoalModalOpen(true);
  };

  const handleDeleteHabitWithConfirm = async (goal) => {
    const { text } = splitHabitName(goal.name);
    if (await showConfirm(`Delete "${text}"? Its check marks for this month will be hidden from the matrix.`, "Delete Habit")) {
      await handleDeleteGoal(goal.id);
    }
  };

  // Reset habits. scope: "month" = the month being viewed, "year" = every month of that year, "all" = every month.
  // Clears habits, check marks and missed-day notes (and unlocks those months). XP, badges, daily tasks
  // and the subscription are not touched.
  // Each habit check-in earned 10 XP, so a month or year reset takes back 10 XP for every check mark it removes
  // (XP from daily tasks is kept). A full reset sets XP to zero. Level and level badges follow from the new XP;
  // all other badges are worked out from the month data, so they update on their own.
  const XP_PER_CHECKIN = 10;
  const countChecks = (prog) => Object.values(prog || {}).filter(v => v === true).length;
  const saveXp = async (nextXp) => {
    setXpTracked(nextXp);
    if (isGuest) saveGuestProfile({ xp: nextXp });
    else await updateDoc(userProfileRef, { xp: nextXp });
  };
  const takeBackHabitXp = async (removedChecks) => {
    if (!removedChecks) return;
    await saveXp(Math.max(0, xpRef.current - removedChecks * XP_PER_CHECKIN));
  };

  const handleResetHabits = async (scope = 'month') => {
    if (scope === 'month') {
      if (isMonthLocked) return;
      const removed = countChecks(progress);
      setGoals([]); setProgress({}); setReasonNotes({});
      await saveToFirebase([], {}, isMonthLocked, {});
      try { await takeBackHabitXp(removed); } catch (err) { console.error('XP update after reset failed:', err); }
      setHeatmapVersion(v => v + 1);
      return;
    }
    const inScope = (y) => scope === 'all' || y === selectedYear;
    const empty = { goals: [], progress: {}, reasonNotes: {}, isLocked: false };
    try {
      let removed = 0;
      if (isGuest) {
        const currentKey = `guest_planner_data_${selectedYear}_${selectedMonth}`;
        let sawCurrent = false;
        Object.keys(localStorage).forEach(k => {
          const mm = k.match(/^guest_planner_data_(\d+)_(\d+)$/);
          if (mm && inScope(Number(mm[1]))) {
            try { removed += countChecks(JSON.parse(localStorage.getItem(k) || '{}').progress); } catch { /* unreadable month */ }
            if (k === currentKey) sawCurrent = true;
            localStorage.setItem(k, JSON.stringify(empty));
          }
        });
        if (!sawCurrent) removed += countChecks(progress);
        localStorage.setItem(currentKey, JSON.stringify(empty));
        if (scope === 'all') saveGuestProfile({ lastConfiguredGoals: [] });
      } else {
        const snap = await getDocs(collection(db, "users", safeUserId, "planner_data"));
        const writes = [];
        let sawCurrent = false;
        snap.forEach(d => {
          const y = Number(String(d.id).split('-')[0]);
          if (inScope(y)) {
            removed += countChecks(d.data()?.progress);
            if (d.id === docRef.id) sawCurrent = true;
            writes.push(setDoc(d.ref, empty, { merge: false }));
          }
        });
        if (!sawCurrent) removed += countChecks(progress);
        writes.push(setDoc(docRef, empty, { merge: false }));
        await Promise.all(writes);
        if (scope === 'all') await updateDoc(userProfileRef, { lastConfiguredGoals: [] });
      }
      setGoals([]); setProgress({}); setReasonNotes({}); setIsMonthLocked(false);
      setHeatmapVersion(v => v + 1);
      // A full reset starts from scratch: XP and level go back to zero
      if (scope === 'all') await saveXp(0);
      else await takeBackHabitXp(removed);
    } catch (err) {
      console.error('Reset habits failed:', err);
      showAlert('Could not finish the reset. Check your connection and try again.', 'Reset failed', 'error');
    }
  };

  const handleDeleteGoal = async (idToDelete) => {
    if (isMonthLocked) return;
    const updatedGoals = goals.filter(g => idToDelete !== g.id); setGoals(updatedGoals); await saveToFirebase(updatedGoals, progress);
  };

  const handleSaveEdit = async (id) => {
    if (isMonthLocked) return;
    if (editingText.trim() !== '') {
      const updatedGoals = goals.map(g => g.id === id ? { 
        ...g, 
        name: editingText.trim(),
        frequencyType: editingFreqType,
        frequencyValue: Number(editingFreqValue)
      } : g);
      setGoals(updatedGoals); setEditingId(null); await saveToFirebase(updatedGoals, progress);
    }
  };

  const handleUnlockMonth = async () => {
    
    setIsMonthLocked(false);
    await saveToFirebase(goals, progress, false);
  };


  const propagateGoalsToFutureMonths = async (updatedGoals) => {
    
    try {
      const plannerDataColRef = collection(db, "users", safeUserId, "planner_data");
      const querySnapshot = await getDocs(plannerDataColRef);
      
      const batch = [];
      querySnapshot.forEach((docSnap) => {
        const docId = docSnap.id;
        const [year, month] = docId.split('-').map(Number);
        
        const isFutureDoc = (year > selectedYear) || (year === selectedYear && month > selectedMonth);
        
        if (isFutureDoc) {
          const docData = docSnap.data();
          if (!docData.isLocked) {
            const progressKeys = Object.keys(docData.progress || {});
            const hasNoProgress = progressKeys.length === 0 || !progressKeys.some(k => docData.progress[k]);
            
            if (hasNoProgress) {
              batch.push(updateDoc(docSnap.ref, { goals: updatedGoals }));
            }
          }
        }
      });
      
      if (batch.length > 0) {
        await Promise.all(batch);
        console.log(`Successfully propagated goals to ${batch.length} future months.`);
      }
    } catch (err) {
      console.error("Failed to propagate goals to future months:", err);
    }
  };

  const saveToFirebase = async (updatedGoals, updatedProgress, updatedLockState = isMonthLocked, currentNotes = reasonNotes) => {
    
    if (isGuest) {
      const storageKey = `guest_planner_data_${selectedYear}_${selectedMonth}`;
      localStorage.setItem(storageKey, JSON.stringify({
        goals: updatedGoals,
        progress: updatedProgress,
        reasonNotes: currentNotes,
        isLocked: updatedLockState
      }));
      saveGuestProfile({
        lastConfiguredGoals: updatedGoals.map(g => ({ id: g.id, name: g.name, frequencyType: g.frequencyType, frequencyValue: g.frequencyValue }))
      });
      return;
    }
    try {
      await setDoc(docRef, { 
        goals: updatedGoals, 
        progress: updatedProgress, 
        reasonNotes: currentNotes, 
        isLocked: updatedLockState
      }, { merge: true });
      // Only sync the habit template when the habit list itself changed (not on every checkbox tap),
      // since propagating reads every saved month.
      if (updatedGoals !== goals) {
        const goalTemplate = updatedGoals.map(g => ({ id: g.id, name: g.name, frequencyType: g.frequencyType, frequencyValue: g.frequencyValue }));
        await updateDoc(userProfileRef, { lastConfiguredGoals: goalTemplate });
        await propagateGoalsToFutureMonths(goalTemplate);
      }
    } catch (err) { console.error(err); }
  };

  // ==========================================================================
  // ⚡ FIXED RECURRING MANDATE CHECKOUT (REMOVED ONE-TIME AMOUNT FORCING)
  // ==========================================================================
  // An active (not cancelling) Google Play Monthly plan moving to Yearly: replaced in Play, not bought twice
  const isPlayMonthlyUpgrade = (plan) => plan === 'yearly' && Capacitor.isNativePlatform() && isPremium
    && subscriptionDetails.planTier === 'monthly' && subscriptionDetails.paymentProvider === 'google_play'
    && !subscriptionDetails.cancelAtCycleEnd && playPurchaseRef.current?.productIdentifier === 'monthly_premium';

  const executeMobileNativeIAP = async (plan = selectedBillingPeriod) => {
    if (isGuest || !user?.uid) {
      showAlert("In-App Purchases are only available for registered Cloud accounts. Please sign up to access subscription upgrades!", "Cloud Account Required", "warning");
      return;
    }

    try {
      setIsLoading(true);
      const { isBillingSupported } = await NativePurchases.isBillingSupported();
      if (!isBillingSupported) {
        showAlert(PLAY_BILLING_UNAVAILABLE_MSG, "Google Play unavailable", "warning");
        setIsLoading(false);
        return;
      }

      selectedBillingPeriodRef.current = plan;
      const productId = plan === 'monthly' ? 'monthly_premium' : 'yearly_premium';
      const { products } = await NativePurchases.getProducts({
        productIdentifiers: [productId],
        productType: PURCHASE_TYPE.SUBS
      });

      if (!products || products.length === 0) {
        showAlert("Subscription plans are being configured on Google Play. Please try again shortly.", "Plan Unavailable", "info");
        setIsLoading(false);
        return;
      }

      const matchedProduct = products[0];
      const transaction = await NativePurchases.purchaseProduct({
        productIdentifier: productId,
        productType: PURCHASE_TYPE.SUBS,
        planIdentifier: matchedProduct.identifier,
        offerToken: matchedProduct.offerToken,
        appAccountToken: user.uid,
        autoAcknowledgePurchases: true,
        // Monthly -> Yearly: Google Play swaps the plans and credits the unused monthly days, so the
        // monthly plan never renews alongside the yearly one. A cancelled monthly plan won't renew
        // anyway, so it is bought normally.
        ...(isPlayMonthlyUpgrade(plan) ? {
          oldPurchaseToken: playPurchaseRef.current.purchaseToken,
          oldProductIdentifier: playPurchaseRef.current.productIdentifier,
          replacementMode: 'WITH_TIME_PRORATION',
        } : {})
      });

      await verifyAndActivateGooglePlayPurchase(transaction);
      setIsPaywallOpen(false);
      setIsSubscriptionModalOpen(false);
      showAlert(isPlayMonthlyUpgrade(plan) ? "🎉 You're on the Yearly plan now. Google Play credits the unused days of your monthly plan." : "🎉 Premium unlocked successfully via Google Play Billing!", "Purchase Successful", "success");
    } catch (err) {
      const errCode = err?.code || '';
      const errMsg = (err?.message || '').toLowerCase();
      if (errCode === 'USER_CANCELED' || errMsg.includes('cancel')) {
        showAlert("Subscription purchase cancelled.", "Purchase Cancelled", "info");
      } else if (isPlayBillingUnavailableError(err)) {
        showAlert(PLAY_BILLING_UNAVAILABLE_MSG, "Google Play unavailable", "warning");
      } else {
        console.error("IAP Checkout failed:", err);
        reportCrash({
          message: `Play Billing Purchase Error: ${errCode ? `[${errCode}] ` : ''}${err?.message || 'Unknown error'}`,
          stack: err?.stack || null,
          source: 'MonthlyPlanner.jsx:executeMobileNativeIAP',
          type: 'billing_error'
        });
        if (errCode === 'PLAY_VERIFY_UNAVAILABLE') {
          setIsPaywallOpen(false);
          showAlert(err.message, "Payment Received", "info");
        } else {
          showAlert("Failed to complete purchase: " + (err?.message || "Please try again."), "Purchase Error", "error");
        }
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleRestorePlayPurchases = async () => {
    if (!Capacitor.isNativePlatform()) return;
    if (isGuest || !user?.uid) {
      showAlert("Please sign in to your Cloud account before restoring Google Play purchases.", "Cloud Account Required", "warning");
      return;
    }

    try {
      setRestoringPurchases(true);
      const LIFETIME_SKUS = ['lifetime_founding', 'lifetime_premium', 'lifetime_upgrade'];
      const inapp = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.INAPP }).catch(() => ({ purchases: [] }));
      const ownedLifetime = (inapp.purchases || []).find(
        p => p?.purchaseToken && LIFETIME_SKUS.includes(p.productIdentifier) && (p.purchaseState === '1' || p.purchaseState === 'PURCHASED')
      );
      if (ownedLifetime) {
        await verifyAndActivateGooglePlayPurchase(ownedLifetime);
        setIsPaywallOpen(false);
        showAlert("🎉 Your Lifetime Premium has been restored!", "Purchase Restored", "success");
        return;
      }
      const { purchases } = await NativePurchases.getPurchases({
        productType: PURCHASE_TYPE.SUBS
      });
      const validSub = (purchases || []).find(
        p => p?.purchaseToken && (p.purchaseState === '1' || p.purchaseState === 'PURCHASED')
      );

      if (!validSub) {
        showAlert("No active Google Play subscription was found for the Play Store account on this device.", "No Active Subscription", "info");
        return;
      }

      await verifyAndActivateGooglePlayPurchase(validSub);
      setIsPaywallOpen(false);
      showAlert("🎉 Your Google Play subscription has been restored!", "Subscription Restored", "success");
    } catch (err) {
      console.error("Restore Play purchases failed:", err);
      if (isPlayBillingUnavailableError(err)) {
        showAlert(PLAY_BILLING_UNAVAILABLE_MSG, "Google Play unavailable", "warning");
        return;
      }
      reportCrash({
        message: `Play Restore Error: ${err?.message || 'Unknown error'}`,
        stack: err?.stack || null,
        source: 'MonthlyPlanner.jsx:handleRestorePlayPurchases',
        type: 'billing_error'
      });
      showAlert("Could not restore purchase: " + (err?.message || "Please try again."), "Restore Failed", "error");
    } finally {
      setRestoringPurchases(false);
    }
  };

  // What to tell a buyer after Lifetime is active (their old subscription is stopped by the server)
  const announceLifetime = (result) => {
    setIsPaywallOpen(false);
    setIsSubscriptionModalOpen(false);
    if (result?.oldSubscription === 'cancel_failed') {
      showAlert(result.oldProvider === 'google_play'
        ? "🎉 Lifetime Premium is yours! Please cancel your old subscription in Google Play (Play Store → Payments & subscriptions) so you aren't charged again."
        : "🎉 Lifetime Premium is yours! We couldn't stop your old subscription automatically. Please contact admin@fireapps.in and we'll cancel it.", "Lifetime Premium", "success");
    } else {
      showAlert(result?.oldSubscription === 'cancelled'
        ? "🎉 Lifetime Premium is yours! Your old subscription has been stopped, so you won't be charged again."
        : "🎉 Lifetime Premium is yours! Pay once, Premium forever.", "Lifetime Premium", "success");
    }
  };

  // kind: "lifetime" (founding or regular price) or "upgrade" (Yearly subscribers)
  const executeLifetimeCheckout = async (kind = 'lifetime') => {
    if (isGuest || !user?.uid) {
      showAlert("Lifetime Premium needs a registered Cloud account. Please sign up first.", "Cloud Account Required", "warning");
      return;
    }
    if (!lifetimeOffer) {
      showAlert("The Lifetime offer is still loading. Please try again in a moment.", "One moment", "info");
      return;
    }

    if (Capacitor.isNativePlatform()) {
      const sku = kind === 'upgrade' ? lifetimeOffer.upgradeSku : lifetimeOffer.playSku;
      try {
        setIsLoading(true);
        const { isBillingSupported } = await NativePurchases.isBillingSupported();
        if (!isBillingSupported) {
          showAlert(PLAY_BILLING_UNAVAILABLE_MSG, "Google Play unavailable", "warning");
          return;
        }
        const { products } = await NativePurchases.getProducts({ productIdentifiers: [sku], productType: PURCHASE_TYPE.INAPP });
        if (!products || products.length === 0) {
          showAlert("Lifetime Premium is being set up on Google Play. Please try again shortly.", "Plan Unavailable", "info");
          return;
        }
        const transaction = await NativePurchases.purchaseProduct({
          productIdentifier: sku,
          productType: PURCHASE_TYPE.INAPP,
          appAccountToken: user.uid,
          isConsumable: false,
          autoAcknowledgePurchases: true
        });
        const result = await verifyAndActivateGooglePlayPurchase({ ...transaction, productIdentifier: transaction?.productIdentifier || sku });
        if (result?.pending) {
          setIsPaywallOpen(false);
          showAlert(result.error || "Your payment is pending. Premium unlocks as soon as Google Play confirms it.", "Payment Pending", "info");
          return;
        }
        announceLifetime(result);
      } catch (err) {
        const errCode = err?.code || '';
        const errMsg = (err?.message || '').toLowerCase();
        if (errCode === 'USER_CANCELED' || errMsg.includes('cancel')) {
          showAlert("Purchase cancelled.", "Purchase Cancelled", "info");
        } else if (isPlayBillingUnavailableError(err)) {
          showAlert(PLAY_BILLING_UNAVAILABLE_MSG, "Google Play unavailable", "warning");
        } else {
          reportCrash({
            message: `Play Lifetime Purchase Error: ${errCode ? `[${errCode}] ` : ''}${err?.message || 'Unknown error'}`,
            stack: err?.stack || null,
            source: 'MonthlyPlanner.jsx:executeLifetimeCheckout',
            type: 'billing_error'
          });
          if (errCode === 'PLAY_VERIFY_UNAVAILABLE') {
            setIsPaywallOpen(false);
            showAlert(err.message, "Payment Received", "info");
          } else {
            showAlert("Failed to complete purchase: " + (err?.message || "Please try again."), "Purchase Error", "error");
          }
        }
      } finally {
        setIsLoading(false);
      }
      return;
    }

    // Website: one-time Razorpay payment
    try {
      setIsLoading(true);
      const idToken = await auth.currentUser.getIdToken();
      const orderResp = await fetch('/api/lifetime/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${idToken}` },
        body: JSON.stringify({ kind })
      });
      const order = await orderResp.json().catch(() => ({}));
      if (!orderResp.ok) throw new Error(order.error || `HTTP error ${orderResp.status}`);

      const rzp = new window.Razorpay({
        key: order.keyId || "rzp_live_U9CDbhS30yj42f",
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: "Monthly Planner Premium",
        description: kind === 'upgrade' ? 'Lifetime Premium (upgrade from Yearly)' : 'Lifetime Premium · pay once',
        image: "/logo.png",
        notes: { firebase_user_uid: user.uid, product: 'lifetime' },
        prefill: { name: userDataProfile.username || "Planner User", email: user.email || "" },
        theme: { color: "#207585" },
        handler: async (payment) => {
          try {
            setIsLoading(true);
            const token = await auth.currentUser.getIdToken();
            const confirmResp = await fetch('/api/lifetime/confirm', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
              body: JSON.stringify({ orderId: payment.razorpay_order_id, paymentId: payment.razorpay_payment_id, signature: payment.razorpay_signature })
            });
            const result = await confirmResp.json().catch(() => ({}));
            if (!confirmResp.ok) throw new Error(result.error || `HTTP error ${confirmResp.status}`);
            announceLifetime(result);
          } catch (confirmErr) {
            reportCrash({
              message: `Razorpay Lifetime Confirm Error: ${confirmErr?.message || 'Unknown error'}`,
              stack: confirmErr?.stack || null,
              source: 'MonthlyPlanner.jsx:executeLifetimeCheckout',
              type: 'billing_error'
            });
            setIsPaywallOpen(false);
            showAlert("Your payment was received. Premium will unlock within a few minutes. If it doesn't, write to admin@fireapps.in.", "Payment Received", "info");
          } finally {
            setIsLoading(false);
          }
        }
      });

      // Razorpay refused or the bank declined: tell the buyer and alert the admin (billing errors page a phone)
      rzp.on('payment.failed', (resp) => {
        const e = resp?.error || {};
        reportCrash({
          message: `Razorpay Lifetime payment failed: [${e.code || ''}/${e.reason || ''}] ${e.description || 'Unknown'}`,
          stack: null,
          source: 'MonthlyPlanner.jsx:executeLifetimeCheckout',
          type: 'billing_error'
        });
        showAlert(
          `Your payment didn't go through${e.description ? `: ${e.description}` : '.'} If money left your account, your bank returns it automatically within 5–7 working days. Please try again later or write to admin@fireapps.in.`,
          "Payment not completed", "error"
        );
      });
      rzp.open();
    } catch (err) {
      console.error("Lifetime checkout failed:", err);
      showAlert("Failed to start checkout: " + err.message, "Payment Error", "error");
    } finally {
      setIsLoading(false);
    }
  };

  const executeRazorpayPremiumCheckout = async (plan = selectedBillingPeriod) => {
    if (plan === 'lifetime') {
      // A Yearly subscriber gets the lower upgrade price while the offer runs
      await executeLifetimeCheckout(lifetimeOffer?.canUpgrade ? 'upgrade' : 'lifetime');
      return;
    }
    if (Capacitor.isNativePlatform()) {
      await executeMobileNativeIAP(plan);
      return;
    }
    if (isGuest) {
      showAlert("Checkout and Premium subscriptions are only available for registered Cloud accounts. Please sign up to access subscription upgrades!", "Cloud Account Required", "warning");
      return;
    }
    if (!user || !user.uid) return;

    try {
      setIsLoading(true);

      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) {
        throw new Error("Please sign in to your Cloud account before starting checkout.");
      }
      const idToken = await currentAuthUser.getIdToken();

      // 1. Call Firebase Cloud Function (via Hosting Proxy) to create a subscription mandate on Razorpay
      let response = await fetch('/api/createSubscription', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`
        },
        body: JSON.stringify({
          planTier: plan,
          userUid: user.uid
        })
      });

      // Handle transient 429 or 503 cold-starts with automatic retry
      if (!response.ok && (response.status === 429 || response.status === 503)) {
        await new Promise(r => setTimeout(r, 2000));
        response = await fetch('/api/createSubscription', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${idToken}`
          },
          body: JSON.stringify({
            planTier: plan,
            userUid: user.uid
          })
        });
      }

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        let friendlyErr = errorData.error;
        if (!friendlyErr) {
          if (response.status === 429) {
            friendlyErr = "Payment server is warming up. Please try again in a few seconds.";
          } else if (response.status === 503 || response.status === 500) {
            friendlyErr = "Payment service is temporarily undergoing maintenance. Please try again shortly.";
          } else {
            friendlyErr = `HTTP error ${response.status}`;
          }
        }
        throw new Error(friendlyErr);
      }

      const resultData = await response.json();
      const { subscriptionId } = resultData;

      if (!subscriptionId) {
        throw new Error("Could not retrieve subscription mandate ID from response.");
      }

      const checkoutOptions = {
        key: "rzp_live_U9CDbhS30yj42f", // Your active live production Key ID
        subscription_id: subscriptionId, // 📌 Using the Subscription ID strictly creates the recurring AutoPay mandate
        name: "Monthly Planner Premium",
        description: `Automated Recurring ${plan === 'monthly' ? 'Monthly' : 'Yearly'} Pass Mandate`,
        image: "/logo.png",

        notes: {
          firebase_user_uid: user.uid,
          customer_email: user.email || "unknown_email",
          billing_period: plan
        },
        prefill: {
          name: userDataProfile.username || "Planner User",
          email: user.email || ""
        },
        theme: {
          color: "#207585"
        },

        // 🔒 TRANSACTION VALIDATION HOOK: Fires *only* when the mandate authorization is settled successfully
        handler: async function () {
          try {
            setIsLoading(true);

            // We do NOT write isPremium directly from the client anymore!
            // This prevents clients from spoofing payment success.
            // The Webhook handler (razorpayWebhook) will securely update Firestore upon receiving the payment event from Razorpay.

            showAlert(`🎉 Payment authorized! Unlocking your premium features...`, "Payment Authorized", "success");
            setIsPaywallOpen(false);
          } catch (dbErr) {
            console.error("Payment confirmation handling failed:", dbErr);
          } finally {
            setIsLoading(false);
          }
        },
        modal: {
          ondismiss: function () {
            console.log("User backed out of the dynamic checkout window panel.");
          }
        }
      };

      // Initialize the checkout overlay popup screen frame natively
      const rzpWindowInstance = new window.Razorpay(checkoutOptions);

      // Razorpay refused or the bank declined: tell the buyer and alert the admin (billing errors page a phone)
      rzpWindowInstance.on('payment.failed', (resp) => {
        const e = resp?.error || {};
        reportCrash({
          message: `Razorpay subscription payment failed: [${e.code || ''}/${e.reason || ''}] ${e.description || 'Unknown'}`,
          stack: null,
          source: 'MonthlyPlanner.jsx:executeRazorpayPremiumCheckout',
          type: 'billing_error'
        });
        showAlert(
          `Your payment didn't go through${e.description ? `: ${e.description}` : '.'} If money left your account, your bank returns it automatically within 5–7 working days. Please try again later or write to admin@fireapps.in.`,
          "Payment not completed", "error"
        );
      });
      rzpWindowInstance.open();
    } catch (err) {
      console.error("Payment initialization failed:", err);
      showAlert("Failed to initialize payment: " + err.message, "Payment Error", "error");
    } finally {
      setIsLoading(false);
    }
  };

  const handleActivateTrial = async () => {
    const activationTimeISO = new Date().toISOString();
    try {
      setIsLoading(true);
      if (isGuest) {
        saveGuestProfile({ trialActivationDate: activationTimeISO });
        setTrialActivationDate(activationTimeISO);
        setIsPremium(true);
        showAlert("🎉 3-Day Premium Trial activated! Enjoy unrestricted features!", "Trial Activated", "success");
        setIsPaywallOpen(false);
      } else {
        const userProfileRef = doc(db, "users", safeUserId);
        await setDoc(userProfileRef, {
          trialActivationDate: serverTimestamp()
        }, { merge: true });
        setTrialActivationDate(activationTimeISO);
        setIsPremium(true);
        showAlert("🎉 3-Day Premium Trial activated! Enjoy unrestricted features!", "Trial Activated", "success");
        setIsPaywallOpen(false);
      }
    } catch (err) {
      console.error("Failed to activate premium trial:", err);
      showAlert("⚠️ Failed to activate trial. Please try again.", "Trial Activation Failed", "error");
    } finally {
      setIsLoading(false);
    }
  };

  // Runs the Play re-check requested by the app-resume listener above.
  useEffect(() => {
    if (playRecheckTick === 0 || !playPurchaseRef.current) return;
    verifyAndActivateGooglePlayPurchase(playPurchaseRef.current).catch((err) => {
      console.warn("Play re-check after resubscribe:", err?.message || err);
    });
  }, [playRecheckTick]);

  // Play lets a cancelled subscription be restored ("Resubscribe") until it expires.
  const handlePlayResubscribe = async () => {
    awaitingPlayResubscribeRef.current = true;
    const sku = playPurchaseRef.current?.productIdentifier;
    try {
      if (Capacitor.isNativePlatform()) {
        await NativePurchases.manageSubscriptions();
        return;
      }
    } catch (err) {
      console.warn("Native manageSubscriptions fallback to URL:", err?.message || err);
    }
    window.open(`https://play.google.com/store/account/subscriptions?package=com.fireapps.monthlyplanner${sku ? `&sku=${sku}` : ''}`, '_blank', 'noopener,noreferrer');
  };

  // When Premium ends: Play's real expiry if we have it, else one term after activation.
  const getPremiumEndDate = () => {
    if (subscriptionDetails.paymentProvider === 'google_play' && subscriptionDetails.expiryTime) {
      const d = new Date(subscriptionDetails.expiryTime);
      if (!isNaN(d)) return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    }
    return getSubscriptionTermDate(subscriptionDetails.activationDate, subscriptionDetails.planTier);
  };

  const handleCancelSubscription = async () => {
    if (subscriptionDetails.paymentProvider === 'google_play') {
      try {
        if (Capacitor.isNativePlatform()) {
          await NativePurchases.manageSubscriptions();
          return;
        }
      } catch (err) {
        console.warn("Native manageSubscriptions fallback to URL:", err?.message || err);
      }
      window.open('https://play.google.com/store/account/subscriptions?package=com.fireapps.monthlyplanner', '_blank', 'noopener,noreferrer');
      showAlert("Google Play subscriptions are managed directly in the Google Play Store. We've opened your Play Store Subscriptions page.", "Manage in Google Play", "info");
      return;
    }

    if (!subscriptionDetails.id) {
      showAlert("No active subscription ID found on your profile.", "Subscription Info", "info");
      return;
    }
    if (!await showConfirm("Are you sure you want to cancel your Premium subscription? Your Auto-Pay mandate will be revoked immediately in Razorpay and your Premium access will end.", "Cancel Subscription")) {
      return;
    }

    setCancellingSubscription(true);
    try {
      const currentAuthUser = auth.currentUser;
      if (!currentAuthUser) {
        throw new Error("Please sign in again to cancel your subscription.");
      }
      const idToken = await currentAuthUser.getIdToken();
      const apiBase = Capacitor.isNativePlatform() ? 'https://monthlyplanner.web.app' : '';
      const response = await fetch(`${apiBase}/api/cancelSubscription`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${idToken}`
        },
        body: JSON.stringify({
          subscriptionId: subscriptionDetails.id,
          userUid: user.uid
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || `HTTP error ${response.status}`);
      }

      showAlert("🎉 Your subscription has been cancelled and your Razorpay Auto-Pay mandate has been revoked.", "Subscription Cancelled", "success");
      setIsSubscriptionModalOpen(false);
    } catch (err) {
      console.error("Subscription cancellation failed:", err);
      reportCrash({
        message: `Razorpay Cancel Error: ${err?.message || 'Unknown error'}`,
        stack: err?.stack || null,
        source: 'MonthlyPlanner.jsx:handleCancelSubscription',
        type: 'billing_error'
      });
      showAlert("Cancellation failed: " + err.message, "Error Cancelling", "error");
    } finally {
      setCancellingSubscription(false);
    }
  };

  const formatSubscriptionDate = (dateStr) => {
    if (!dateStr) return "N/A";
    try {
      const date = new Date(dateStr);
      return date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
      return dateStr;
    }
  };

  const getSubscriptionTermDate = (activationDateStr, tier) => {
    if (!activationDateStr) return "N/A";
    try {
      const actDate = new Date(activationDateStr);
      if (tier === 'monthly') {
        actDate.setMonth(actDate.getMonth() + 1);
      } else {
        actDate.setFullYear(actDate.getFullYear() + 1);
      }
      return actDate.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
      return "N/A";
    }
  };

  const handleLockMonthJourney = () => {
    setIsMonthLocked(true);
    // Confetti only for a month that earned it: lots at 90%+, a little at 70%+, none below
    const confettiCount = getMonthResultTier(completionPercentage, safeGoals.length).confetti;
    const particlesArray = Array.from({ length: confettiCount }).map((_, i) => ({
      id: i, left: Math.random() * 100, delay: Math.random() * 3, size: Math.random() * 8 + 6,
      color: ['#f48c24', '#207585', '#10b981', '#e11d48', '#7c3aed', '#ffeb3b'][Math.floor(Math.random() * 6)]
    }));
    setConfettiParticles(particlesArray);
    setShowCelebrationPopup(true);
    saveToFirebase(goals, progress, true);
  };

  const safeGoals = (goals || []).filter(g => g && g.id);

  // Press and drag a habit to move it up or down. Free plan: only the 4 unlocked habits, among themselves.
  const habitReorder = useHabitReorder({
    count: safeGoals.length,
    canDrag: (i) => !isMonthLocked && editingId === null && (isPremium || i < 4),
    maxIndex: () => (isPremium ? safeGoals.length - 1 : Math.min(3, safeGoals.length - 1)),
    onCommit: (from, to) => {
      const list = [...safeGoals];
      const [moved] = list.splice(from, 1);
      list.splice(to, 0, moved);
      setGoals(list);
      saveToFirebase(list, progress);
    },
  });
  const weeksWithFiveDayStreak = new Set();
  const goalStreaks = {};

  safeGoals.forEach(goal => {
    let currentStreak = 0; let maxStreak = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      if (progress[`${selectedYear}-${selectedMonth}-${goal.id}-${d}`]) {
        currentStreak++; if (currentStreak > maxStreak) maxStreak = currentStreak;
        if (currentStreak >= 5) weeksWithFiveDayStreak.add(getWeekNumberFromDay(d));
      } else { currentStreak = 0; }
    }
    goalStreaks[goal.id] = maxStreak;
  });

  const weeksData = []; let dayCursor = 1; let wNum = 1;
  while (dayCursor <= daysInMonth) {
    const daysInThisWeek = Math.min(7, daysInMonth - dayCursor + 1);
    const startDay = dayCursor; const endDay = dayCursor + daysInThisWeek - 1;
    let totalWkTarget = 0; let totalWkCompleted = 0;

    safeGoals.forEach(goal => {
      let tgt = daysInThisWeek;
      if (goal.frequencyType === 'weekly') tgt = Math.min(goal.frequencyValue, daysInThisWeek);
      else if (goal.frequencyType === 'alternate') tgt = Math.ceil(daysInThisWeek / 2);
      else if (goal.frequencyType === 'monthly') tgt = (goal.frequencyValue / daysInMonth) * daysInThisWeek;
      let chk = 0;
      for (let d = startDay; d <= endDay; d++) { if (progress[`${selectedYear}-${selectedMonth}-${goal.id}-${d}`]) chk++; }
      totalWkTarget += tgt; totalWkCompleted += Math.min(chk, tgt);
    });

    weeksData.push({
      weekNumber: wNum,
      startDay,
      endDay,
      daysInThisWeek,
      weekPct: totalWkTarget === 0 ? 0 : Math.round((totalWkCompleted / totalWkTarget) * 100),
      weekCompleted: Math.round(totalWkCompleted),
      weekTotal: Math.round(totalWkTarget)
    });
    dayCursor += 7; wNum++;
  }

  const currentMonthCompletedKeys = Object.keys(progress || {}).filter(k => {
    const [y, m] = k.split('-'); return parseInt(y) === selectedYear && parseInt(m) === selectedMonth && progress[k];
  });

  const totalMonthCompleted = safeGoals.reduce((acc, goal) => {
    let goalMonthChecked = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      if (progress[`${selectedYear}-${selectedMonth}-${goal.id}-${d}`]) {
        goalMonthChecked++;
      }
    }
    let goalMonthTarget = daysInMonth;
    if (goal.frequencyType === 'monthly') goalMonthTarget = goal.frequencyValue;
    else if (goal.frequencyType === 'alternate') goalMonthTarget = Math.ceil(daysInMonth / 2);
    else if (goal.frequencyType === 'weekly') { goalMonthTarget = 0; let dc = 1; while (dc <= daysInMonth) { goalMonthTarget += Math.min(goal.frequencyValue, Math.min(7, daysInMonth - dc + 1)); dc += 7; } }
    return acc + Math.min(goalMonthChecked, goalMonthTarget);
  }, 0);

  let totalMonthTarget = safeGoals.reduce((acc, goal) => {
    let goalMonthTarget = daysInMonth;
    if (goal.frequencyType === 'monthly') goalMonthTarget = goal.frequencyValue;
    else if (goal.frequencyType === 'alternate') goalMonthTarget = Math.ceil(daysInMonth / 2);
    else if (goal.frequencyType === 'weekly') { goalMonthTarget = 0; let dc = 1; while (dc <= daysInMonth) { goalMonthTarget += Math.min(goal.frequencyValue, Math.min(7, daysInMonth - dc + 1)); dc += 7; } }
    return acc + goalMonthTarget;
  }, 0);

  const parsedTrialDateForUser = parseDateSafely(trialActivationDate);
  const isTrialUser = isPremium && parsedTrialDateForUser && 
    (renderNowMs - parsedTrialDateForUser.getTime() > -5 * 60 * 1000) &&
    (renderNowMs - parsedTrialDateForUser.getTime() < 3 * 24 * 60 * 60 * 1000) && 
    (!subscriptionDetails.status || (subscriptionDetails.status !== 'active' && subscriptionDetails.status !== 'authenticated'));
  const completionPercentage = totalMonthTarget === 0 ? 0 : Math.round((totalMonthCompleted / totalMonthTarget) * 100);
  const concentricRingBgColor = isDarkMode ? '#1e293b' : '#eef2f7';

  let statusText = "Needs Improvement"; let statusClass = "status-text-needs-work";
  if (completionPercentage >= 90) { statusText = "Excellent"; statusClass = "status-text-excellent"; }
  else if (completionPercentage >= 75) { statusText = "Good"; statusClass = "status-text-good"; }
  else if (completionPercentage >= 50) { statusText = "Average"; statusClass = "status-text-fair"; }

  const GOAL_COLORS = ['#207585', '#f48c24', '#10b981', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4'];
  const radialData = safeGoals.map((goal, index) => {
    let goalMonthTarget = daysInMonth;
    if (goal.frequencyType === 'monthly') goalMonthTarget = goal.frequencyValue;
    else if (goal.frequencyType === 'alternate') goalMonthTarget = Math.ceil(daysInMonth / 2);
    else if (goal.frequencyType === 'weekly') { goalMonthTarget = 0; let dc = 1; while (dc <= daysInMonth) { goalMonthTarget += Math.min(goal.frequencyValue, Math.min(7, daysInMonth - dc + 1)); dc += 7; } }
    let goalMonthChecked = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      if (progress[`${selectedYear}-${selectedMonth}-${goal.id}-${d}`]) {
        goalMonthChecked++;
      }
    }
    return { id: goal.id, name: goal.name, checked: goalMonthChecked, target: goalMonthTarget, value: Math.min(goalMonthTarget === 0 ? 0 : Math.round((goalMonthChecked / goalMonthTarget) * 100), 100), fill: GOAL_COLORS[index % GOAL_COLORS.length] };
  }).reverse();

  const currentDayCutoff = (selectedYear === today.getFullYear() && selectedMonth === today.getMonth()) ? today.getDate() : ((selectedYear < today.getFullYear() || (selectedYear === today.getFullYear() && selectedMonth < today.getMonth())) ? daysInMonth : 0);

  let totalCurrentTarget = 0; let totalCurrentCompleted = 0;
  safeGoals.forEach(goal => {
    let goalCurrentTarget = 0;
    if (goal.frequencyType === 'daily') goalCurrentTarget = currentDayCutoff;
    else if (goal.frequencyType === 'alternate') goalCurrentTarget = Math.ceil(currentDayCutoff / 2);
    else if (goal.frequencyType === 'weekly') { let dc = 1; while (dc <= currentDayCutoff) { goalCurrentTarget += Math.min(goal.frequencyValue, Math.min(7, currentDayCutoff - dc + 1)); dc += 7; } }
    else if (goal.frequencyType === 'monthly') goalCurrentTarget = daysInMonth === 0 ? 0 : Math.round((goal.frequencyValue / daysInMonth) * currentDayCutoff);
    let goalCurrentChecked = 0;
    for (let d = 1; d <= currentDayCutoff; d++) { if (progress[`${selectedYear}-${selectedMonth}-${goal.id}-${d}`]) goalCurrentChecked++; }
    totalCurrentTarget += goalCurrentTarget; totalCurrentCompleted += Math.min(goalCurrentChecked, goalCurrentTarget);
  });

  const currentProgressPercentage = totalCurrentTarget === 0 ? 0 : Math.round((totalCurrentCompleted / totalCurrentTarget) * 100);
  let currentStatusText = "Action Required"; let currentStatusClass = "status-text-needs-work";
  if (currentDayCutoff === 0 || totalCurrentTarget === 0) { currentStatusText = "Not Started"; currentStatusClass = "status-text-neutral"; }
  else if (currentProgressPercentage >= 90) { currentStatusText = "Excellent Pace"; currentStatusClass = "status-text-excellent"; }
  else if (currentProgressPercentage >= 75) { currentStatusText = "On Track"; currentStatusClass = "status-text-good"; }
  else if (currentProgressPercentage >= 50) { currentStatusText = "Behind Target"; currentStatusClass = "status-text-fair"; }

  const buildHeatmapData = () => {
    const months = { ...heatmapMonths, [`${selectedYear}-${selectedMonth}`]: { goals, progress } };
    const out = {};
    Object.entries(months).forEach(([id, m]) => {
      const [y, mo] = String(id).split('-').map(Number);
      if (!Number.isFinite(y) || !Number.isFinite(mo)) return;
      const ids = new Set((m.goals || []).filter(g => g && g.id).map(g => g.id));
      if (!ids.size) return;
      const prefix = `${y}-${mo}-`;
      Object.keys(m.progress || {}).forEach(k => {
        if (m.progress[k] !== true || !k.startsWith(prefix)) return;
        const rest = k.slice(prefix.length);
        const cut = rest.lastIndexOf('-');
        const day = Number(rest.slice(cut + 1));
        if (!ids.has(rest.slice(0, cut)) || !day) return;
        const key = `${y}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const e = out[key] || (out[key] = { done: 0, total: ids.size });
        e.done++;
      });
    });
    return out;
  };

  const todaysChecklistTasks = dailyTasks.filter(t => !t.isCompleted);
  // Newest first; only tasks completed in the last 7 days (the JSX reverses, so sort oldest→newest here)
  const historicSevenDayCompletedTasks = dailyTasks
    .filter(t => t.isCompleted && completedDayAge(t) < HISTORY_DAYS)
    .sort((a, b) => completedDayAge(b) - completedDayAge(a));

  const activeXp = xp;
  const progressInfo = getLevelProgressInfo(activeXp);

  const maxOverallStreak = Math.max(0, ...Object.values(goalStreaks));
  const totalMonthChecks = currentMonthCompletedKeys.length;
  const activeGoalsCount = safeGoals.length;

  // ---- Plan prices: Google Play gives local-currency prices in the app; the web (Razorpay) charges INR ----
  const isNativeApp = Capacitor.isNativePlatform();
  const priceMonthlyLabel = isNativeApp ? (playPrices.monthly || '…') : '₹19';
  const priceYearlyLabel = isNativeApp ? (playPrices.yearly || '…') : '₹129';
  // The struck-through launch prices and % savings were set in rupees, so only show them to INR buyers
  const showInrLaunchOffer = !isNativeApp || /₹|INR|Rs.?s?d/.test(playPrices.monthly || '');
  // While the very first offer loads, a placeholder card keeps the plan list from jumping
  const lifetimePriceLabel = !lifetimeOffer ? (lifetimeLoading ? '…' : null)
    : isNativeApp ? (lifetimePlayPrices[lifetimeOffer.playSku] || '…') : `₹${lifetimeOffer.priceInr}`;
  const lifetimeUpgradeLabel = !lifetimeOffer?.canUpgrade ? null
    : isNativeApp ? (lifetimePlayPrices[lifetimeOffer.upgradeSku] || '…') : `₹${lifetimeOffer.upgradeInr}`;
  const lifetimeWasLabel = showInrLaunchOffer && lifetimeOffer?.wasInr ? `₹${lifetimeOffer.wasInr}` : null;
  const lifetimeFlag = lifetimeOffer?.foundingOpen ? `Early bird · ${lifetimeOffer.foundingLeft} left` : 'Pay once';

  // ---- Paying subscribers: which plans they can move to ----
  // Their current paid plan ('' for free, trial, lifetime or complimentary users)
  const paidPlanTier = isPremium && !isTrialUser && (subscriptionDetails.planTier === 'monthly' || subscriptionDetails.planTier === 'yearly') ? subscriptionDetails.planTier : '';
  const billedByPlay = subscriptionDetails.paymentProvider === 'google_play';
  // Monthly -> Yearly works everywhere: the app buys Yearly through Google Play, the website through
  // Razorpay. When that is a different system from the monthly plan, the server stops the old plan.
  const canSwitchToYearlyHere = paidPlanTier === 'monthly';
  const switchesBillingSystem = billedByPlay !== isNativeApp;
  const upgradeOptions = paidPlanTier === 'monthly' ? [
    ...(canSwitchToYearlyHere ? [{ id: 'yearly', name: 'Yearly', price: priceYearlyLabel, per: '/ year', save: showInrLaunchOffer ? 'Save 83%' : null, flag: 'Best value' }] : []),
    ...(lifetimePriceLabel ? [{ id: 'lifetime', name: 'Lifetime', price: lifetimePriceLabel, per: 'once', save: 'Premium forever', flag: lifetimeOffer?.foundingOpen ? 'Early bird' : null }] : []),
  ] : [];
  const upgradePick = upgradeOptions.find(o => o.id === upgradeChoice) || upgradeOptions[0] || null;

  // ---- Achievement badges (computed from the selected month + profile stats) ----
  const dailyFrequencyGoals = safeGoals.filter(g => g.frequencyType === 'daily');
  let perfectDayCount = 0;
  const weekendDaysWithCheckIn = new Set();
  for (let d = 1; d <= daysInMonth; d++) {
    if (dailyFrequencyGoals.length > 0 && dailyFrequencyGoals.every(g => progress[`${selectedYear}-${selectedMonth}-${g.id}-${d}`])) perfectDayCount++;
    const dow = new Date(selectedYear, selectedMonth, d).getDay();
    if ((dow === 0 || dow === 6) && safeGoals.some(g => progress[`${selectedYear}-${selectedMonth}-${g.id}-${d}`])) weekendDaysWithCheckIn.add(d);
  }
  const perfectWeekCount = weeksData.filter(w => w.weekTotal > 0 && w.weekPct >= 100).length;
  const reflectionNotesCount = Object.values(reasonNotes || {}).filter(v => typeof v === 'string' && v.trim()).length;
  const currentLevelValue = calculateLevel(xp);
  const tasksDoneThisWeek = historicSevenDayCompletedTasks.length;

  const badgeDefs = [
    // Streaks
    { id: 'streak_starter', group: 'Streaks', name: 'Streak Starter', description: 'Reach a 5-day streak on any habit', icon: '🌱', color: '#10b981', value: maxOverallStreak, target: 5 },
    { id: 'week_strong', group: 'Streaks', name: 'Week Strong', description: 'Reach a 7-day streak on any habit', icon: '📅', color: '#0ea5e9', value: maxOverallStreak, target: 7 },
    { id: 'streak_master', group: 'Streaks', name: 'Streak Master', description: 'Reach a 15-day streak on any habit', icon: '🔥', color: '#f48c24', value: maxOverallStreak, target: 15 },
    { id: 'unstoppable', group: 'Streaks', name: 'Unstoppable', description: 'Reach a 30-day streak on any habit', icon: '🚀', color: '#e11d48', value: maxOverallStreak, target: 30 },
    // Check-ins
    { id: 'consistency_rookie', group: 'Check-ins', name: 'Consistency Rookie', description: 'Complete 10 check-ins this month', icon: '⭐', color: '#3b82f6', value: totalMonthChecks, target: 10 },
    { id: 'habit_warrior', group: 'Check-ins', name: 'Habit Warrior', description: 'Complete 50 check-ins this month', icon: '⚔️', color: '#8b5cf6', value: totalMonthChecks, target: 50 },
    { id: 'century_club', group: 'Check-ins', name: 'Century Club', description: 'Complete 100 check-ins this month', icon: '💯', color: '#14b8a6', value: totalMonthChecks, target: 100 },
    { id: 'consistency_king', group: 'Check-ins', name: 'Consistency King', description: 'Complete 150 check-ins this month', icon: '👑', color: '#e11d48', value: totalMonthChecks, target: 150 },
    { id: 'weekend_warrior', group: 'Check-ins', name: 'Weekend Warrior', description: 'Check in on 4 weekend days this month', icon: '🏖️', color: '#f59e0b', value: weekendDaysWithCheckIn.size, target: 4 },
    // Monthly goals
    { id: 'halfway_hero', group: 'Monthly goals', name: 'Halfway Hero', description: "Reach 50% of this month's target", icon: '🌓', color: '#6366f1', value: completionPercentage, target: 50, unit: '%' },
    { id: 'high_achiever', group: 'Monthly goals', name: 'High Achiever', description: "Reach 75% of this month's target", icon: '🎯', color: '#0891b2', value: completionPercentage, target: 75, unit: '%' },
    { id: 'perfectionist', group: 'Monthly goals', name: 'Perfectionist', description: "Reach 90% of this month's target", icon: '💎', color: '#7c3aed', value: completionPercentage, target: 90, unit: '%' },
    { id: 'perfect_day', group: 'Monthly goals', name: 'Perfect Day', description: 'Tick every daily habit on the same day', icon: '☀️', color: '#eab308', value: perfectDayCount, target: 1 },
    { id: 'perfect_ten', group: 'Monthly goals', name: 'Perfect Ten', description: 'Have 10 perfect days in one month', icon: '🌟', color: '#f97316', value: perfectDayCount, target: 10 },
    { id: 'flawless_week', group: 'Monthly goals', name: 'Flawless Week', description: "Hit 100% of a week's target", icon: '🏅', color: '#22c55e', value: perfectWeekCount, target: 1 },
    { id: 'month_closer', group: 'Monthly goals', name: 'Month Closer', description: 'Mark a month as completed', icon: '🏁', color: '#475569', value: isMonthLocked ? 1 : 0, target: 1 },
    // Habits & reflection
    { id: 'first_step', group: 'Habits & reflection', name: 'First Step', description: 'Add your first habit', icon: '👣', color: '#84cc16', value: activeGoalsCount, target: 1 },
    { id: 'habit_scholar', group: 'Habits & reflection', name: 'Habit Scholar', description: 'Track 5 habits at once', icon: '🎓', color: '#06b6d4', value: activeGoalsCount, target: 5 },
    { id: 'habit_architect', group: 'Habits & reflection', name: 'Habit Architect', description: 'Track 10 habits at once', icon: '🏗️', color: '#a855f7', value: activeGoalsCount, target: 10 },
    { id: 'reflective_mind', group: 'Habits & reflection', name: 'Reflective Mind', description: 'Write 5 notes on missed days this month', icon: '📝', color: '#64748b', value: reflectionNotesCount, target: 5 },
    { id: 'task_tamer', group: 'Habits & reflection', name: 'Task Tamer', description: 'Finish 10 daily tasks within 7 days', icon: '✅', color: '#10b981', value: tasksDoneThisWeek, target: 10 },
    // Levels
    { id: 'rising_star', group: 'Levels', name: 'Rising Star', description: 'Reach Level 3', icon: '✨', color: '#f59e0b', value: currentLevelValue, target: 3, unit: 'lvl', xpTarget: 400 },
    { id: 'seasoned_pro', group: 'Levels', name: 'Seasoned Pro', description: 'Reach Level 5', icon: '🧭', color: '#0ea5e9', value: currentLevelValue, target: 5, unit: 'lvl', xpTarget: 1600 },
    { id: 'legend', group: 'Levels', name: 'Legend', description: 'Reach Level 10', icon: '🏆', color: '#f48c24', value: currentLevelValue, target: 10, unit: 'lvl', xpTarget: 8100 },
  ];
  // Level badges fill by XP towards the level's XP (everyone starts at Level 1, so counting levels would show a bar at 0 XP)
  const badgesList = badgeDefs.map(b => ({ ...b, isUnlocked: b.value >= b.target, pct: Math.min(100, Math.round((Math.max(0, b.xpTarget ? (xp || 0) : b.value) / (b.xpTarget || b.target)) * 100)) }));
  const unlockedBadgeCount = badgesList.filter(b => b.isUnlocked).length;
  const badgeGroups = [...new Set(badgesList.map(b => b.group))];
  const formatBadgeProgress = (b) => b.unit === '%' ? `${Math.min(b.value, b.target)}% / ${b.target}%` : b.unit === 'lvl' ? `Level ${Math.min(b.value, b.target)} / ${b.target}` : `${Math.min(b.value, b.target)} / ${b.target}`;

  if (!user || isLoading) return <LoadingScreen message="Syncing your habits…" />;

  // Premium, Manage Subscription and Add Habit open full-screen on phones. The page width alone is
  // not enough: a phone browser zooms the page out when something is wider than the screen, and then
  // reports a desktop-like width. The physical screen width does not change, so check that as well.
  const useFullScreenSheets = Capacitor.isNativePlatform() || windowWidth <= 600 || (window.screen?.width || Infinity) <= 600;

  return (
    <div className={`planner-dashboard-wrapper ${isDarkMode ? 'dark-theme' : ''}`}>
      {isGuest && (
        <div className="guest-mode-static-alert" style={{
          backgroundColor: '#ff9800',
          color: '#ffffff',
          padding: '10px 16px',
          textAlign: 'center',
          fontWeight: '600',
          fontSize: '14px',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: '12px',
          position: 'sticky',
          top: 0,
          zIndex: 100000,
          boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
          fontFamily: 'sans-serif'
        }}>
          <span>⚠️ You are currently using the planner in Guest Mode. Your progress is saved only to this browser's local storage and will be lost if you clear your history.</span>
          <button 
            onClick={() => onExitGuest(true)} 
            style={{
              backgroundColor: '#ffffff',
              color: '#ff9800',
              border: 'none',
              padding: '6px 14px',
              borderRadius: '6px',
              cursor: 'pointer',
              fontWeight: '700',
              fontSize: '12px',
              transition: 'all 0.2s',
              boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
              fontFamily: 'sans-serif'
            }}
            onMouseOver={(e) => { e.currentTarget.style.backgroundColor = '#f5f5f5'; }}
            onMouseOut={(e) => { e.currentTarget.style.backgroundColor = '#ffffff'; }}
          >
            Create Account
          </button>
        </div>
      )}

      {isPaywallOpen && (() => {
        const isFullScreenSheet = useFullScreenSheets;
        const monthlyPriceLabel = priceMonthlyLabel;
        const yearlyPriceLabel = priceYearlyLabel;
        const busy = isLoading || restoringPurchases;
        let plans = [
          { id: 'monthly', name: 'Monthly', was: showInrLaunchOffer ? '₹79' : null, price: monthlyPriceLabel, per: '/ month', save: showInrLaunchOffer ? 'Save 75%' : null },
          { id: 'yearly', name: 'Yearly', was: showInrLaunchOffer ? '₹799' : null, price: yearlyPriceLabel, per: '/ year', save: showInrLaunchOffer ? 'Save 83%' : null, flag: 'Best value' },
        ];
        if (lifetimePriceLabel) {
          const upgradePrice = lifetimeOffer?.canUpgrade ? lifetimeUpgradeLabel : null;
          plans.push({ id: 'lifetime', name: 'Lifetime', was: upgradePrice ? lifetimePriceLabel : lifetimeWasLabel, price: upgradePrice || lifetimePriceLabel, per: 'once', save: 'Premium forever', flag: lifetimeFlag, wide: true });
        }
        // A subscriber never sees their own plan again: Monthly sees Yearly + Lifetime, Yearly sees Lifetime
        if (paidPlanTier === 'monthly') plans = plans.filter(p => p.id === 'lifetime' || (p.id === 'yearly' && canSwitchToYearlyHere));
        else if (paidPlanTier === 'yearly') plans = plans.filter(p => p.id === 'lifetime');
        const selectedPlan = plans.find(p => p.id === selectedBillingPeriod) || plans[0];
        if (!selectedPlan) return null;
        const benefits = [
          { icon: PW_ICONS.infinity, title: 'Unlimited habits', sub: 'Track as many routines as you like, every month.' },
          { icon: PW_ICONS.chart, title: 'Advanced charts & trends', sub: 'Weekly pace, streaks and progress at a glance.' },
          { icon: PW_ICONS.checklist, title: 'Daily Tasks checklist', sub: 'A quick to-do list alongside your habits.' },
          { icon: PW_ICONS.moon, title: 'Dark mode', sub: 'Easy on the eyes, day or night.' },
          { icon: PW_ICONS.cloud, title: 'Private cloud sync', sub: 'Your planner on every device you sign in to.' },
        ];
        return (
          <div
            className={`pw-overlay ${isFullScreenSheet ? 'is-fullscreen' : ''} ${isDarkMode ? 'dark' : ''}`}
            onClick={() => setIsPaywallOpen(false)}
          >
            <div className="pw-sheet" role="dialog" aria-modal="true" aria-labelledby="pw-title" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="pw-close" onClick={() => setIsPaywallOpen(false)} aria-label="Close">✕</button>

              <div className="pw-scroll">
                <header className="pw-hero">
                  <img src="/logo.png" alt="" className="pw-hero-logo" />
                  <span className="pw-kicker">👑 Monthly Planner Premium</span>
                  <h2 id="pw-title" className="pw-title">Build habits without limits</h2>
                  <p className="pw-reason">{paywallReason || 'Unlock extensive metrics and infinite planning fields.'}</p>
                </header>

                <ul className="pw-benefits">
                  {benefits.map(b => (
                    <li key={b.title}>
                      <span className="pw-benefit-icon" aria-hidden="true">{b.icon}</span>
                      <span className="pw-benefit-text"><strong>{b.title}</strong><span>{b.sub}</span></span>
                    </li>
                  ))}
                </ul>

                <div className="pw-section-label">Choose your plan {showInrLaunchOffer && <span className="pw-offer-pill">🔥 Launch offer</span>}</div>
                <div className="pw-plans" role="radiogroup" aria-label="Choose a plan">
                  {plans.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={selectedBillingPeriod === p.id}
                      className={`pw-plan ${p.wide ? 'is-wide' : ''} ${selectedBillingPeriod === p.id ? 'is-selected' : ''}`}
                      onClick={() => setSelectedBillingPeriod(p.id)}
                    >
                      {p.flag && <span className="pw-plan-flag">{p.flag}</span>}
                      <span className="pw-plan-radio" aria-hidden="true" />
                      <span className="pw-plan-name">{p.name}</span>
                      {p.was && <span className="pw-plan-was">{p.was}</span>}
                      <span className="pw-plan-price">{p.price}<small>{p.per}</small></span>
                      {p.save && <span className="pw-plan-save">{p.save}</span>}
                    </button>
                  ))}
                </div>
                <p className="pw-fineprint">{selectedPlan.id === 'lifetime'
                  ? 'One payment. No renewals or auto-pay. Premium stays on your account forever.'
                  : `Renews automatically each ${selectedPlan.id === 'monthly' ? 'month' : 'year'}. Cancel anytime from Manage Subscription.`}</p>
              </div>

              <footer className="pw-actions">
                <button type="button" className="pw-cta" onClick={() => executeRazorpayPremiumCheckout(selectedPlan.id)} disabled={busy || !selectedPlan}>
                  {isLoading ? '⏳ Opening checkout…' : `${paidPlanTier ? (selectedPlan.id === 'lifetime' ? 'Upgrade to Lifetime' : 'Switch to Yearly') : 'Get Premium'} · ${selectedPlan.price} ${selectedPlan.per}`}
                </button>
                {!trialActivationDate && !paidPlanTier && !subscriptionDetails.planTier && (
                  <button type="button" className="pw-trial" onClick={handleActivateTrial} disabled={busy}>
                    🎁 Try it free for 3 days
                  </button>
                )}
                <div className="pw-actions-row">
                  {Capacitor.isNativePlatform() && (
                    <button type="button" className="pw-link" onClick={handleRestorePlayPurchases} disabled={busy}>
                      {restoringPurchases ? 'Checking Google Play…' : 'Restore purchase'}
                    </button>
                  )}
                  <button type="button" className="pw-link" onClick={() => setIsPaywallOpen(false)}>
                    {paidPlanTier ? 'Not now' : 'Continue with free plan'}
                  </button>
                </div>
              </footer>
            </div>
          </div>
        );
      })()}

      <div className={`top-navigation-bar header-autohide ${isHeaderHidden && !showNotifications && !isMenuOpen ? 'is-hidden' : ''} ${isHeaderScrolled ? 'is-scrolled' : ''}`}>
        <div className="top-bar-left-side" onClick={handleNavigateHome} style={{ cursor: 'pointer' }}>
          <button className={`menu-hamburger-btn ${isMenuOpen ? 'open' : ''}`} onClick={(e) => { e.stopPropagation(); setIsMenuOpen(!isMenuOpen); }} style={{ position: 'relative' }}>
            <span className="hamburger-line"></span>
            <span className="hamburger-line"></span>
            <span className="hamburger-line"></span>
            {isPremium && todaysChecklistTasks.length > 0 && (
              <span style={{
                position: 'absolute',
                top: '-4px',
                right: '-4px',
                width: '8px',
                height: '8px',
                backgroundColor: '#ef4444',
                borderRadius: '50%',
                border: '1px solid #ffffff',
                zIndex: 12
              }}></span>
            )}
          </button>
          <div className="logo-branding-wrapper">
            <img src="/logo.png" alt="App Logo" className="header-app-logo-img" />
            <div className="header-text-column header-title-inline">
              <h1 className="main-app-title">Monthly Planner</h1>

              {isPremium ? (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setIsSubscriptionModalOpen(true); }}
                  className="header-plan-chip is-premium"
                  title="Manage subscription"
                >
                  <span aria-hidden="true">👑</span> Premium
                </button>
              ) : (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); triggerPremiumBlockGate("Unlock infinite routines and smart analytics."); }}
                  className="header-plan-chip is-upgrade"
                >
                  <span aria-hidden="true">⭐</span> Go Premium
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="top-bar-right-side">
          <div className="notification-bell-wrapper" onClick={handleToggleNotifications}>
            <span className="bell-icon">🔔</span>
            {unreadAlertCount > 0 && (
              <span className="notification-badge">{unreadAlertCount}</span>
            )}

            {showNotifications && (() => {
              const items = systemAlertLogs
                .map(a => ({ ...a, ms: getAlertTime(a), ...parseAlert(a) }))
                .sort((a, b) => b.ms - a.ms);
              const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
              const groups = [
                { label: 'Today', list: items.filter(a => a.ms >= startOfToday.getTime()) },
                { label: 'Earlier', list: items.filter(a => a.ms < startOfToday.getTime()) },
              ].filter(g => g.list.length > 0);
              const newCount = items.filter(a => a.ms > notifSeenBeforeOpenMs).length;
              return (
                <div className="notifications-dropdown" role="dialog" aria-label="Notifications" onClick={(e) => e.stopPropagation()}>
                  <div className="notif-header">
                    <div className="notif-header-title">
                      <span>Notifications</span>
                      {newCount > 0 && <span className="notif-new-pill">{newCount} new</span>}
                    </div>
                    {items.length > 0 && (
                      <button type="button" className="notif-clear-btn" onClick={handleClearSystemAlertLogs}>Clear all</button>
                    )}
                  </div>

                  {items.length === 0 ? (
                    <div className="notif-empty">
                      <div className="notif-empty-icon" aria-hidden="true">🔔</div>
                      <div className="notif-empty-title">You're all caught up</div>
                      <div className="notif-empty-sub">Announcements and updates will show up here.</div>
                    </div>
                  ) : (
                    <div className="notif-list">
                      {groups.map(g => (
                        <div key={g.label}>
                          <div className="notif-group-label">{g.label}</div>
                          {g.list.map(a => {
                            const isNew = a.ms > notifSeenBeforeOpenMs;
                            return (
                              <div className={`notif-card ${isNew ? 'unread' : ''}`} key={a.id}>
                                <div className="notif-card-icon" aria-hidden="true">{a.icon}</div>
                                <div className="notif-card-body">
                                  {a.title && <div className="notif-card-title">{a.title}</div>}
                                  <div className="notif-card-text">{a.body}</div>
                                  <div className="notif-card-time" title={a.ms ? new Date(a.ms).toLocaleString() : ''}>{formatAlertAge(a.ms) || a.timestamp}</div>
                                  {a.deepLink === 'update' && Capacitor.isNativePlatform() && (
                                    <button type="button" className="notif-update-btn" onClick={() => openPlayStoreListing()}>Update now</button>
                                  )}
                                </div>
                                {isNew && <span className="notif-unread-dot" aria-label="New" />}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      </div>

        <div className="main-workspace-welcome-bar" style={{
          display: 'flex',
          flexDirection: windowWidth <= 768 ? 'column-reverse' : 'row',
          alignItems: windowWidth <= 768 ? 'stretch' : 'center',
          justifyContent: 'space-between',
          gap: '16px',
          padding: windowWidth <= 768 ? '16px' : '20px 24px',
          borderRadius: '14px',
          backgroundColor: isDarkMode ? '#111e36' : '#f8fafc',
          border: `1px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}`,
          marginBottom: '20px',
          boxSizing: 'border-box'
        }}>
          <div style={{ textAlign: 'left' }}>
            <h2 className="user-welcome-title" style={{ margin: 0, fontSize: '20px', fontWeight: '800', color: isDarkMode ? '#f8fafc' : '#0f172a' }}>
              {`Welcome, ${userDataProfile.username} 👋`}
            </h2>
            <p className="welcome-subtitle" style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#64748b' }}>
              {`Manage your habits, goals and progress`}
            </p>
          </div>

          <div className="welcome-level-box" style={{ 
            width: windowWidth <= 768 ? '100%' : '260px',
            backgroundColor: isDarkMode ? '#0f172a' : '#ffffff',
            padding: '12px 16px',
            borderRadius: '10px',
            border: `1px solid ${isDarkMode ? '#1e293b' : '#cbd5e1'}`,
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            boxSizing: 'border-box'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '13px', fontWeight: '800', color: '#207585' }}>
                LEVEL {progressInfo.level}
              </span>
              <span style={{ fontSize: '11px', color: '#64748b', fontWeight: '600' }}>
                {progressInfo.currentXp} / {progressInfo.nextXp} XP
              </span>
            </div>
            <div style={{
              height: '8px',
              width: '100%',
              backgroundColor: isDarkMode ? '#1e293b' : '#e2e8f0',
              borderRadius: '4px',
              overflow: 'hidden'
            }}>
              <div style={{
                height: '100%',
                width: `${progressInfo.pct}%`,
                background: 'linear-gradient(90deg, #207585, #10b981)',
                borderRadius: '4px',
                transition: 'width 0.4s ease'
              }}></div>
            </div>
            <div className="welcome-level-foot" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 'bold' }}>
              <span>Lvl {progressInfo.level}</span>
              <span>{progressInfo.nextXp - progressInfo.currentXp} XP to next level</span>
              <span>Lvl {progressInfo.level + 1}</span>
            </div>
          </div>
        </div>

      <SidebarMenu
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        isDarkMode={isDarkMode}
        profile={{ name: userDataProfile.username, email: isGuest ? '' : (user?.email || '') }}
        isGuest={isGuest}
        isPremium={isPremium}
        level={calculateLevel(xp)}
        xp={xp}
        activeView={currentActiveView}
        onNavigate={(view) => { setCurrentActiveView(view); setIsMenuOpen(false); }}
        showPlayStore={!Capacitor.isNativePlatform()}
        dailyTaskCount={isPremium ? todaysChecklistTasks.length : 0}
        onDailyTasks={() => {
          setIsMenuOpen(false);
          if (!isPremium) {
            triggerPremiumBlockGate("Unlocks high-authority Daily Checklists and Rolling Archives.");
          } else {
            setCurrentActiveView('dailyTasks');
          }
        }}
        onManageSubscription={() => { setIsMenuOpen(false); setIsSubscriptionModalOpen(true); }}
        onGoPremium={() => { setIsMenuOpen(false); triggerPremiumBlockGate("Unlock infinite routines and smart analytics."); }}
        onToggleTheme={() => {
          if (!isPremium) {
            setIsMenuOpen(false);
            triggerPremiumBlockGate("Dark Theme is a Premium Feature. Upgrade to customize your planner appearance and unlock dark mode!");
          } else {
            toggleTheme();
          }
        }}
        isAdmin={userRole === 'admin'}
        onOpenAdmin={() => {
          // The dashboard is website-only: from the Android app, open it in the browser
          if (Capacitor.isNativePlatform()) window.open('https://monthlyplanner.fireapps.in/admin', '_blank', 'noopener,noreferrer');
          else window.location.href = '/admin';
        }}
        onOpenInfo={(page) => { setIsMenuOpen(false); setInfoPage(page); }}
        onOpenProfile={() => { setIsMenuOpen(false); setIsProfileModalOpen(true); }}
        onLogout={() => {
          setIsMenuOpen(false);
          document.body.classList.remove('dark-theme');
          if (isGuest) {
            onExitGuest();
          } else {
            signOut(auth).catch(err => console.error(err));
          }
        }}
      />

      {doubleClickModal.show && (
        <div className="profile-modal-overlay" style={{ zIndex: 9999 }}>
          <div className="profile-modal-card" style={{ maxWidth: '400px' }}>
            <div className="profile-modal-header">
              <h3 style={{ color: isDarkMode ? '#f8fafc' : '#0f172a' }}>Log Custom Day Status</h3>
              <button type="button" className="close-modal-x-btn" onClick={() => setDoubleClickModal({ show: false, key: '', goalId: '', day: '' })}>✕</button>
            </div>
            <form onSubmit={handleSaveReasonNote} className="profile-modal-form" style={{ marginTop: '16px' }}>
              <div className="modal-input-group">
                <label style={{ color: isDarkMode ? '#cbd5e1' : '#475569' }}>Specify Reason / Progress Note</label>
                <input type="text" placeholder="e.g. Travel log, Custom session variation, Sick leave..." value={reasonInput} onChange={(e) => setReasonInput(e.target.value)} required autoFocus style={{ backgroundColor: isDarkMode ? '#0f172a' : '#ffffff', color: isDarkMode ? '#f8fafc' : '#0f172a', border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}` }} />
              </div>
              <div className="modal-action-buttons-wrapper" style={{ display: 'flex', justifyContent: 'space-between', marginTop: '20px' }}>
                <button type="button" className="btn-modal-cancel" onClick={() => setDoubleClickModal({ show: false, key: '', goalId: '', day: '' })}>Cancel</button>
                <button type="submit" className="submit-reason-btn btn-modal-save">Save Status</button>
              </div>
            </form>
          </div>
        </div>
      )}



      {isProfileModalOpen && (
        <div className="profile-modal-overlay">
          <div className="profile-modal-card">
            <div className="profile-modal-header"><h3>Personal Information</h3><button type="button" className="close-modal-x-btn" onClick={() => setIsProfileModalOpen(false)}>{'\u2715'}</button></div>
            <div className="modal-avatar-preview-container"><img src="/logo.png" alt="Monthly Planner logo" className="modal-avatar-big-preview modal-app-logo" /></div>
            <form onSubmit={handleSaveProfile} className="profile-modal-form">
              <div className="modal-input-group"><label>User Name</label><input type="text" value={editUsername} onChange={(e) => setEditUsername(e.target.value)} required /></div>
              <div className="modal-input-group"><label>Date of Birth</label><input type="date" value={editDob} onChange={(e) => setEditDob(e.target.value)} required /></div>
              
              {isPremium && (
                <div className="modal-input-group" style={{ marginTop: '10px' }}>
                  <label style={{ color: isDarkMode ? '#cbd5e1' : '#475569' }}>Premium Membership Plan</label>
                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileModalOpen(false);
                      setIsSubscriptionModalOpen(true);
                    }}
                    style={{
                      background: isDarkMode ? '#1e293b' : '#f8fafc', 
                      border: `2px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`, 
                      borderRadius: '8px',
                      cursor: 'pointer', 
                      fontSize: '13.5px',
                      padding: '10px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      color: '#f48c24',
                      fontWeight: 'bold',
                      width: '100%',
                      boxSizing: 'border-box',
                      transition: 'background-color 0.2s'
                    }}
                    onMouseOver={(e) => e.currentTarget.style.backgroundColor = isDarkMode ? '#2d3748' : '#e2e8f0'}
                    onMouseOut={(e) => e.currentTarget.style.backgroundColor = isDarkMode ? '#1e293b' : '#f8fafc'}
                  >
                    👑 Manage Premium Subscription Pass
                  </button>
                </div>
              )}

              <div className="modal-action-buttons-wrapper"><button type="button" className="btn-modal-cancel" onClick={() => setIsProfileModalOpen(false)}>Cancel</button><button type="submit" className="btn-modal-save" disabled={profileSaving}>{profileSaving ? 'Saving...' : 'Save Changes'}</button></div>
            </form>
          </div>
        </div>
      )}

      {isGoalModalOpen && <AddHabitSheet
        key={habitSheetSuggestion?.name || 'custom'}
        open={isGoalModalOpen}
        onClose={() => { setIsGoalModalOpen(false); setHabitSheetSuggestion(null); }}
        isDarkMode={isDarkMode}
        fullScreen={useFullScreenSheets}
        goals={safeGoals}
        daysInMonth={daysInMonth}
        monthLabel={`${months[selectedMonth]} ${selectedYear}`}
        isMonthLocked={isMonthLocked}
        initialSuggestion={habitSheetSuggestion}
        onAdd={handleAddHabitFromSheet}
      />}

      {isSubscriptionModalOpen && (
        <div
          className={`pw-overlay ${useFullScreenSheets ? 'is-fullscreen' : ''} ${isDarkMode ? 'dark' : ''}`}
          onClick={() => setIsSubscriptionModalOpen(false)}
        >
          <div className="pw-sheet sub-sheet" role="dialog" aria-modal="true" aria-labelledby="sub-title" onClick={(e) => e.stopPropagation()}>
            <header className="sub-topbar">
              <button type="button" className="sub-back" onClick={() => setIsSubscriptionModalOpen(false)} aria-label="Close">←</button>
              <h3 id="sub-title">Manage Subscription</h3>
            </header>

            <div className="pw-scroll sub-scroll">
              <div className="sub-hero">
                <img src="/logo.png" alt="" className="sub-hero-logo" />
                <div>
                  <div className="sub-hero-kicker">👑 Monthly Planner Premium</div>
                  <div className="sub-hero-plan">
                    {isTrialUser ? 'Free trial' : subscriptionDetails.planTier === 'lifetime' ? 'Lifetime plan' : subscriptionDetails.planTier === 'monthly' ? 'Monthly plan' : subscriptionDetails.planTier === 'yearly' ? 'Yearly plan' : 'Premium'}
                  </div>
                  <div className={`sub-hero-status ${subscriptionDetails.cancelAtCycleEnd ? 'is-ending' : 'is-active'}`}>
                    {isTrialUser ? 'Trial active' : subscriptionDetails.cancelAtCycleEnd ? `Ends ${getPremiumEndDate()}` : 'Active'}
                  </div>
                </div>
              </div>
            <div className="sub-body">
              {isTrialUser ? (
                <>
                  <section className="sub-card">
                    <div className="sub-card-head">
                      <h4>Your free trial</h4>
                      <span className="sub-pill is-good">Active</span>
                    </div>
                    <dl className="sub-rows">
                      <div className="sub-row">
                        <dt>Trial ends</dt>
                        <dd>{parsedTrialDateForUser ? new Date(parsedTrialDateForUser.getTime() + 3 * 24 * 60 * 60 * 1000).toLocaleString(undefined, { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'}</dd>
                      </div>
                    </dl>
                    <p className="sub-note">You have every Premium feature until then. After the trial, extra habits and Premium tools are locked again unless you subscribe.</p>
                  </section>

                  <section className="sub-card">
                    <div className="sub-card-head"><h4>Keep Premium</h4></div>
                    <div className="sub-plan-picker" role="radiogroup" aria-label="Choose a plan">
                      {[
                        { id: 'monthly', name: 'Monthly', price: priceMonthlyLabel, per: '/ month', save: showInrLaunchOffer ? 'Save 75%' : null },
                        { id: 'yearly', name: 'Yearly', price: priceYearlyLabel, per: '/ year', save: showInrLaunchOffer ? 'Save 83%' : null, flag: 'Best value' },
                        ...(lifetimePriceLabel ? [{ id: 'lifetime', name: 'Lifetime', price: lifetimePriceLabel, per: 'once', save: 'Premium forever', flag: lifetimeOffer?.foundingOpen ? 'Early bird' : null }] : []),
                      ].map(p => (
                        <button key={p.id} type="button" role="radio" aria-checked={selectedBillingPeriod === p.id}
                          className={`sub-plan-option ${selectedBillingPeriod === p.id ? 'is-selected' : ''}`}
                          onClick={() => setSelectedBillingPeriod(p.id)}>
                          <span className="sub-plan-option-name">{p.name}{p.flag && <em>{p.flag}</em>}</span>
                          <span className="sub-plan-option-price">{p.price}<small> {p.per}</small></span>
                          {p.save && <span className="sub-plan-option-save">{p.save}</span>}
                        </button>
                      ))}
                    </div>
                    <button type="button" className="sub-btn sub-btn-primary"
                      onClick={() => { setIsSubscriptionModalOpen(false); executeRazorpayPremiumCheckout(selectedBillingPeriod); }}>
                      {selectedBillingPeriod === 'lifetime' ? `Get Lifetime · ${lifetimePriceLabel || ''} once` : `Subscribe · ${selectedBillingPeriod === 'yearly' ? priceYearlyLabel : priceMonthlyLabel}`}
                    </button>
                  </section>

                  <div className="sub-footer-actions">
                    <button type="button" className="sub-btn sub-btn-ghost" onClick={() => setIsSubscriptionModalOpen(false)}>Close</button>
                  </div>
                </>
              ) : (
                <>
                  <section className="sub-card">
                    <div className="sub-card-head">
                      <h4>Plan details</h4>
                      <span className={`sub-pill ${subscriptionDetails.cancelAtCycleEnd ? 'is-warn' : (subscriptionDetails.status === 'active' || subscriptionDetails.status === 'authenticated' || !subscriptionDetails.status) ? 'is-good' : 'is-bad'}`}>
                        {subscriptionDetails.cancelAtCycleEnd ? 'Renewal off' : (subscriptionDetails.status ? subscriptionDetails.status.charAt(0).toUpperCase() + subscriptionDetails.status.slice(1) : 'Active')}
                      </span>
                    </div>
                    <dl className="sub-rows">
                      <div className="sub-row">
                        <dt>Plan</dt>
                        <dd>{subscriptionDetails.planTier === 'lifetime' ? 'Premium Lifetime' : subscriptionDetails.planTier === 'monthly' ? 'Premium Monthly' : subscriptionDetails.planTier === 'yearly' ? 'Premium Yearly' : 'Premium'}</dd>
                      </div>
                      <div className="sub-row">
                        <dt>{subscriptionDetails.planTier === 'lifetime' ? 'Purchased' : 'Started'}</dt>
                        <dd>{formatSubscriptionDate(subscriptionDetails.planTier === 'lifetime' ? (subscriptionDetails.lifetimePurchasedAt || subscriptionDetails.activationDate) : subscriptionDetails.activationDate)}</dd>
                      </div>
                      <div className="sub-row">
                        <dt>{subscriptionDetails.planTier === 'lifetime' ? 'Renews' : subscriptionDetails.cancelAtCycleEnd ? 'Premium until' : 'Next renewal'}</dt>
                        <dd>{subscriptionDetails.planTier === 'lifetime' ? 'Never · paid once' : (getPremiumEndDate() || '—')}</dd>
                      </div>
                      <div className="sub-row">
                        <dt>Billed through</dt>
                        <dd>{subscriptionDetails.paymentProvider === 'google_play' ? 'Google Play' : 'Razorpay'}{subscriptionDetails.planTier === 'lifetime' ? ' · one-time payment' : ''}</dd>
                      </div>
                      <div className="sub-row">
                        <dt>{subscriptionDetails.paymentProvider === 'google_play' || subscriptionDetails.planTier === 'lifetime' ? 'Order ID' : 'Subscription ID'}</dt>
                        <dd className="sub-mono" title={subscriptionDetails.id || ''}>{subscriptionDetails.id ? `${subscriptionDetails.id.substring(0, 16)}…` : '—'}</dd>
                      </div>
                    </dl>

                    {subscriptionDetails.cancelAtCycleEnd && (
                      <div className="sub-callout is-warn">
                        <strong>Auto-renewal is off.</strong> Premium stays active until {getPremiumEndDate()} and you won't be charged again.
                        {subscriptionDetails.paymentProvider === 'google_play'
                          ? ' Resubscribe in Google Play before then to keep Premium without a break.'
                          : paidPlanTier === 'monthly' ? ' You can still move to a longer plan below.' : ' You can subscribe again once this date has passed.'}
                      </div>
                    )}
                    {subscriptionDetails.cancelAtCycleEnd && subscriptionDetails.paymentProvider === 'google_play' && (
                      <button type="button" className="sub-btn sub-btn-success" onClick={handlePlayResubscribe}>
                        Resubscribe in Google Play
                      </button>
                    )}
                  </section>

                  {paidPlanTier === 'monthly' && upgradePick && (
                    <section className="sub-card">
                      <div className="sub-card-head"><h4>Upgrade your plan</h4></div>
                      {upgradeOptions.length > 0 && (
                        <div className="sub-plan-picker" role="radiogroup" aria-label="Choose a plan to upgrade to">
                          {upgradeOptions.map(p => (
                            <button key={p.id} type="button" role="radio" aria-checked={upgradePick?.id === p.id}
                              className={`sub-plan-option ${upgradePick?.id === p.id ? 'is-selected' : ''}`}
                              onClick={() => setUpgradeChoice(p.id)}>
                              <span className="sub-plan-option-name">{p.name}{p.flag && <em>{p.flag}</em>}</span>
                              <span className="sub-plan-option-price">{p.price}<small> {p.per}</small></span>
                              {p.save && <span className="sub-plan-option-save">{p.save}</span>}
                            </button>
                          ))}
                        </div>
                      )}
                      {upgradePick && (
                        <p className="sub-note">{upgradePick.id === 'lifetime'
                          ? 'Pay once and keep Premium forever. We stop your monthly plan for you, so you are never charged for it again.'
                          : switchesBillingSystem
                            ? `Starts your Yearly plan now through ${isNativeApp ? 'Google Play' : 'Razorpay'}. We stop your monthly ${billedByPlay ? 'Google Play' : 'Razorpay'} plan for you, so you are never charged for both.`
                          : billedByPlay
                            ? (subscriptionDetails.cancelAtCycleEnd
                              ? 'Starts your Yearly plan now. Your cancelled monthly plan will not renew.'
                              : 'Google Play swaps your monthly plan for Yearly straight away and credits the days you have already paid for.')
                            : 'Starts your Yearly plan now. Your monthly plan is stopped as soon as the yearly payment goes through.'}</p>
                      )}
                      {upgradePick && (
                        <button type="button" className="sub-btn sub-btn-primary" disabled={isLoading}
                          onClick={() => { if (upgradePick.id === 'yearly' && !isNativeApp) setIsSubscriptionModalOpen(false); executeRazorpayPremiumCheckout(upgradePick.id); }}>
                          {isLoading ? 'Opening checkout…' : upgradePick.id === 'lifetime' ? `Get Lifetime · ${upgradePick.price} once` : `Switch to Yearly · ${upgradePick.price} / year`}
                        </button>
                      )}
                    </section>
                  )}

                  {paidPlanTier === 'yearly' && !lifetimeUpgradeLabel && lifetimePriceLabel && (
                    <section className="sub-card sub-upsell">
                      <div className="sub-upsell-body">
                        <span className="sub-upsell-tag">Pay once</span>
                        <h4>Go Lifetime for {lifetimePriceLabel}</h4>
                        <p>Pay once and keep Premium forever. We stop your Yearly renewal for you, so you are never charged again.</p>
                      </div>
                      <button type="button" className="sub-btn sub-btn-outline" disabled={isLoading}
                        onClick={() => executeLifetimeCheckout('lifetime')}>
                        {isLoading ? 'Opening checkout…' : `Get Lifetime · ${lifetimePriceLabel} once`}
                      </button>
                    </section>
                  )}

                  {subscriptionDetails.planTier === 'yearly' && lifetimeUpgradeLabel && (
                    <section className="sub-card sub-upsell">
                      <div className="sub-upsell-body">
                        <span className="sub-upsell-tag">Early bird</span>
                        <h4>Go Lifetime for {lifetimeUpgradeLabel}</h4>
                        <p>Pay once and keep Premium forever. We stop your Yearly renewal for you, so you are never charged again.</p>
                      </div>
                      <button type="button" className="sub-btn sub-btn-outline" disabled={isLoading}
                        onClick={() => executeLifetimeCheckout('upgrade')}>
                        {isLoading ? 'Opening checkout…' : `Upgrade · ${lifetimeUpgradeLabel} once`}
                      </button>
                    </section>
                  )}

                  {!Capacitor.isNativePlatform() && (
                    <section className="sub-card sub-row-card">
                      <div>
                        <h4>Get the Android app</h4>
                        <p className="sub-note">Your habits, progress and daily tasks on the go.</p>
                      </div>
                      <a className="sub-btn sub-btn-outline sub-btn-inline" href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer">Google Play</a>
                    </section>
                  )}

                  <section className="sub-card">
                    <div className="sub-card-head"><h4>Billing help</h4></div>
                    <div className="sub-faq">
                      <div>
                        <strong>When will I be charged?</strong>
                        <p>{subscriptionDetails.planTier === 'lifetime'
                          ? 'Never again. Lifetime is a single payment with no renewals.'
                          : subscriptionDetails.paymentProvider === 'google_play'
                          ? (subscriptionDetails.cancelAtCycleEnd
                            ? 'Never again, unless you resubscribe. Auto-renewal is off.'
                            : 'Google Play renews your plan automatically at the end of each billing period.')
                          : 'Razorpay renews your plan automatically based on your start date.'}</p>
                      </div>
                      <div>
                        <strong>Where are my receipts?</strong>
                        <p>{subscriptionDetails.paymentProvider === 'google_play'
                          ? 'Google Play emails a receipt to your Google account for every payment. Your order history is in Play Store → Payments & subscriptions.'
                          : `Receipts are emailed to ${user?.email || 'your registered email'} automatically.`}</p>
                      </div>
                    </div>
                  </section>

                  <div className="sub-footer-actions">
                    <button type="button" className="sub-btn sub-btn-ghost" onClick={() => setIsSubscriptionModalOpen(false)}>Close</button>
                    {paidPlanTier && !subscriptionDetails.cancelAtCycleEnd && (
                      <button type="button" className="sub-btn sub-btn-danger" onClick={handleCancelSubscription} disabled={cancellingSubscription}>
                        {cancellingSubscription ? 'Cancelling…' : subscriptionDetails.paymentProvider === 'google_play' ? 'Cancel in Google Play' : 'Cancel subscription'}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
            </div>
          </div>
        </div>
      )}

      {isTrialExpiredPopupOpen && (
        <div className="profile-modal-overlay" style={{ zIndex: 100005 }}>
          <div className="profile-modal-card" style={{ maxWidth: '420px', padding: '24px', textAlign: 'center' }}>
            <div style={{ fontSize: '40px', marginBottom: '16px' }}>⏳</div>
            <h3 style={{ color: isDarkMode ? '#f8fafc' : '#0f172a', margin: '0 0 12px 0', fontSize: '18px', fontWeight: 'bold' }}>
              Trial Period Ended
            </h3>
            <p style={{ color: '#64748b', fontSize: '14px', lineHeight: '1.5', margin: '0 0 20px 0' }}>
              Your 3-day premium trial period has ended. Activate premium features to continue tracking unlimited habits, daily checklists, and social metrics.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  setIsTrialExpiredPopupOpen(false);
                  triggerPremiumBlockGate("Your premium trial has expired. Upgrade to keep growing!");
                }}
                style={{
                  background: '#f48c24',
                  color: 'white',
                  border: 'none',
                  padding: '12px 20px',
                  borderRadius: '8px',
                  fontSize: '14px',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  width: '100%'
                }}
              >
                🚀 Activate Premium Feature
              </button>
              <button
                type="button"
                onClick={() => setIsTrialExpiredPopupOpen(false)}
                style={{
                  background: 'transparent',
                  color: '#64748b',
                  border: 'none',
                  padding: '8px',
                  fontSize: '12px',
                  cursor: 'pointer',
                  width: '100%'
                }}
              >
                Continue with Limited Free Account
              </button>
            </div>
          </div>
        </div>
      )}

      {currentActiveView === 'badges' ? (
        <div className="badges-view-layout-container" style={{ maxWidth: '650px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="planner-main-card daily-tasks-container-panel" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`, paddingBottom: '12px' }}>
              <div>
                <h2 style={{ fontSize: '22px', fontWeight: '800', color: isDarkMode ? '#f8fafc' : '#0f172a', margin: 0 }}>
                  🏆 My Achievement Badges
                </h2>
                <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0 0' }}>Dynamic consistency indicators and growth achievements</p>
              </div>
              {!(windowWidth <= 768 || Capacitor.isNativePlatform()) && (
                <button onClick={handleNavigateHome} className="submenu-link-btn highlight-submenu-btn" style={{ fontSize: '13px', padding: '6px 12px', background: isDarkMode ? '#1e293b' : '#f1f5f9', borderRadius: '8px' }}>
                  ← Return to Matrix
                </button>
              )}
            </div>

            <div className="badge-summary">
              <div className="badge-summary-top">
                <span className="badge-summary-count"><strong>{unlockedBadgeCount}</strong> of {badgesList.length} badges earned</span>
                <span className="badge-summary-month">{months[selectedMonth]} {selectedYear}</span>
              </div>
              <div className="badge-meter" role="progressbar" aria-valuemin={0} aria-valuemax={badgesList.length} aria-valuenow={unlockedBadgeCount} aria-label="Badges earned">
                <div className="badge-meter-fill" style={{ width: `${Math.round((unlockedBadgeCount / badgesList.length) * 100)}%` }} />
              </div>
              <p className="badge-summary-hint">Monthly badges count the month you're viewing. Change month on the matrix to see other months.</p>
            </div>

            {badgeGroups.map(group => {
              const groupBadges = badgesList.filter(b => b.group === group);
              return (
                <section key={group} className="badge-group">
                  <h3 className="badge-group-title">
                    {group}
                    <span>{groupBadges.filter(b => b.isUnlocked).length}/{groupBadges.length}</span>
                  </h3>
                  <div className="badge-grid">
                    {groupBadges.map(badge => (
                      <div
                        key={badge.id}
                        className={`badge-card-item ${badge.isUnlocked ? 'is-unlocked' : 'is-locked'}`}
                        style={{ '--badge-color': badge.color }}
                      >
                        <div className="badge-icon" aria-hidden="true">
                          <span className="badge-icon-glyph">{badge.icon}</span>
                          {!badge.isUnlocked && <span className="badge-lock">🔒</span>}
                        </div>
                        <div className="badge-body">
                          <h4>{badge.name}{badge.isUnlocked && <span className="badge-earned-tag">Earned</span>}</h4>
                          <p>{badge.description}</p>
                          {!badge.isUnlocked && (
                            <div className="badge-progress">
                              <div className="badge-progress-track"><div className="badge-progress-fill" style={{ width: `${badge.pct}%` }} /></div>
                              <span>{formatBadgeProgress(badge)}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : currentActiveView === 'habits' ? (
        <HabitsPage
          goals={safeGoals}
          progress={progress}
          selectedYear={selectedYear}
          selectedMonth={selectedMonth}
          daysInMonth={daysInMonth}
          monthLabel={`${months[selectedMonth]} ${selectedYear}`}
          isPremium={isPremium}
          isMonthLocked={isMonthLocked}
          onAddCustom={() => openAddHabitSheet()}
          onPickSuggestion={(s) => openAddHabitSheet(s)}
          onDeleteHabit={handleDeleteHabitWithConfirm}
          onResetHabits={handleResetHabits}
          onBack={handleNavigateHome}
        />
      ) : currentActiveView === 'dailyTasks' && isPremium ? (
        <div className="daily-tasks-main-layout-container" style={{ maxWidth: '650px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="planner-main-card daily-tasks-container-panel" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`, paddingBottom: '12px' }}>
              <div>
                <h2 style={{ fontSize: '22px', fontWeight: '800', color: isDarkMode ? '#f8fafc' : '#0f172a', margin: 0 }}>
                  Today's Checklist — <span style={{ opacity: 0.65, fontSize: '17px', fontWeight: '600' }}>{new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                </h2>
                <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0 0' }}>Immediate short-term task manager controls</p>
              </div>
              {!(windowWidth <= 768 || Capacitor.isNativePlatform()) && (
                <button onClick={handleNavigateHome} className="submenu-link-btn highlight-submenu-btn" style={{ fontSize: '13px', padding: '6px 12px', background: isDarkMode ? '#1e293b' : '#f1f5f9', borderRadius: '8px' }}>
                  ← Return to Matrix
                </button>
              )}
            </div>

            <form onSubmit={handleCreateDailyTask} style={{ display: 'flex', gap: '10px', marginBottom: '20px' }}>
              <input type="text" placeholder="What needs to be done today?..." value={newDailyTaskInput} onChange={(e) => setNewDailyTaskInput(e.target.value)} required style={{ flex: 1, height: '42px', padding: '0 14px', borderRadius: '8px', backgroundColor: isDarkMode ? '#0f172a' : '#ffffff', color: isDarkMode ? '#f8fafc' : '#0f172a', border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}` }} />
              <button type="submit" className="primary-add-button" style={{ padding: '0 16px', borderRadius: '8px', height: '42px' }}>+ Add Task</button>
            </form>

            {todaysChecklistTasks.length === 0 ? (
              <div className="empty-metrics-fallback-box" style={{ padding: '30px', textAlign: 'center', color: '#64748b' }}>Your ongoing checklist is completely clean! 🙌</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {todaysChecklistTasks.map(task => {
                  const chronologicalBadge = getTaskAgeCaption(task.createdDate);
                  const isCurrentlyEditing = editingTaskId === task.id;

                  return (
                    <div className="daily-task-row-item" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderRadius: '8px', backgroundColor: isDarkMode ? '#1e293b' : '#f8fafc', border: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`, gap: '12px' }} key={task.id}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', flex: 1, minWidth: 0 }}>
                        <input type="checkbox" checked={task.isCompleted} onChange={(e) => handleToggleDailyTaskCheck(task.id, e)} style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: '#207585', marginTop: '3px', flexShrink: 0 }} />

                        {isCurrentlyEditing ? (
                          <div style={{ display: 'flex', gap: '8px', flex: 1, width: '100%' }}>
                            <input type="text" value={editingTaskText} onChange={(e) => setEditingTaskText(e.target.value)} style={{ flex: 1, padding: '4px 8px', borderRadius: '4px', border: `1px solid ${isDarkMode ? '#475569' : '#cbd5e1'}`, backgroundColor: isDarkMode ? '#0f172a' : '#ffffff', color: isDarkMode ? '#f8fafc' : '#0f172a', fontSize: '15px' }} autoFocus />
                            <button onClick={() => handleSaveDailyTaskEdit(task.id)} style={{ background: '#207585', color: '#ffffff', border: 'none', padding: '4px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>✓</button>
                            <button onClick={() => setEditingTaskId(null)} style={{ background: 'none', border: `1px solid ${isDarkMode ? '#475569' : '#cbd5e1'}`, color: isDarkMode ? '#64748b' : '#475569', padding: '4px 10px', borderRadius: '4px', cursor: 'pointer' }}>✕</button>
                          </div>
                        ) : (
                          <span className="daily-task-text-span" style={{ display: 'block', fontSize: '15px', color: (isDarkMode ? '#cbd5e1' : '#334155'), fontWeight: '500', wordBreak: 'break-word', whiteSpace: 'normal', lineHeight: '1.4', textAlign: 'left', flex: 1 }}>
                            {task.text}
                            {chronologicalBadge && (
                              <span style={{ fontSize: '11px', color: '#ef4444', backgroundColor: 'rgba(239, 68, 68, 0.1)', padding: '2px 6px', borderRadius: '4px', fontWeight: 'bold', marginLeft: '8px', display: 'inline-block', whiteSpace: 'nowrap' }}>
                                ⚠️ {chronologicalBadge}
                              </span>
                            )}
                          </span>
                        )}
                      </div>

                      {!isCurrentlyEditing && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                          <button onClick={() => { setEditingTaskId(task.id); setEditingTaskText(task.text); }} style={{ background: 'none', border: 'none', color: '#207585', cursor: 'pointer', fontSize: '13px', padding: '4px 8px', fontWeight: '600' }}>Edit</button>
                          <button onClick={() => handleDeleteDailyTask(task.id)} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '14px', padding: '4px 8px', fontWeight: 'bold' }}>✕</button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="planner-main-card dynamic-history-7day-box" style={{ margin: '0' }}>
            <h3 style={{ fontSize: '17px', fontWeight: '700', color: isDarkMode ? '#cbd5e1' : '#1e293b', margin: '0 0 4px 0' }}>📦 7-Day History Log</h3>
            <p style={{ fontSize: '12px', color: '#64748b', margin: '0 0 16px 0' }}>Archive updates automatically delete after a 7-day storage lifecycle</p>

            {historicSevenDayCompletedTasks.length === 0 ? (
              <p style={{ fontSize: '13px', color: '#94a3b8', fontStyle: 'italic', margin: 0, textAlign: 'center', padding: '12px' }}>No items archived within the past 7 days.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {historicSevenDayCompletedTasks.slice().reverse().map(task => (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderRadius: '6px', backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc', border: `1px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}`, opacity: 0.7 }} key={task.id}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
                      <span style={{ color: '#10b981', fontWeight: 'bold', flexShrink: 0 }}>✓</span>
                      <span style={{ fontSize: '14px', color: isDarkMode ? '#94a3b8' : '#475569', textDecoration: 'line-through', wordBreak: 'break-word', flex: 1, textAlign: 'left' }}>{task.text}</span>
                    </div>
                    <span style={{ fontSize: '11px', color: '#64748b', backgroundColor: isDarkMode ? '#1e293b' : '#e2e8f0', padding: '2px 8px', borderRadius: '4px', flexShrink: 0, fontWeight: '500' }}>
                      {task.completedDate ? task.completedDate.split(' ').slice(1, 3).join(' ') : 'Done'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="planner-main-card" id="matrix">
            <div className="planner-header-actions">
              <div className="date-selectors-container">
                <button
                  type="button"
                  onClick={handleGoToPreviousMonth}
                  className="month-nav-arrow-btn"
                  title="Previous Month"
                  aria-label="Previous Month"
                >
                  ◀
                </button>
                <div className="date-selectors">
                  <select
                    value={selectedMonth}
                    onChange={(e) => {
                      setSelectedMonth(Number(e.target.value));
                      setActiveMobileDay(1);
                    }}
                    className="styled-select month-select"
                  >
                    {months.map((month, index) => <option key={index} value={index}>{month}</option>)}
                  </select>

                  <select
                    value={selectedYear}
                    onChange={(e) => {
                      setSelectedYear(Number(e.target.value));
                      setActiveMobileDay(1);
                    }}
                    className="styled-select year-select"
                  >
                    {years.map((year) => <option key={year} value={year}>{year}</option>)}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleAdvanceToNextMonth}
                  className="month-nav-arrow-btn"
                  title="Next Month"
                  aria-label="Next Month"
                >
                  ▶
                </button>
              </div>
              {!isMonthLocked && (
                <div className="header-add-goal-container">
                  <button onClick={() => openAddHabitSheet()} className="primary-add-button single-modal-trigger-btn">
                    ➕ Add Habit
                  </button>
                </div>
              )}
            </div>

            <div className="matrix-topic-container">
              <h2 className="matrix-topic-title">Tracking Matrix: {months[selectedMonth]} {selectedYear}</h2>

              {windowWidth <= 768 && (
                <div className="mobile-layout-control-banner">
                  <div className="view-switch" role="tablist" aria-label="Choose view">
                    <button type="button" role="tab" aria-selected={mobileLayoutMode !== 'matrix'} className={`view-switch-btn ${mobileLayoutMode !== 'matrix' ? 'is-active' : ''}`} onClick={() => setMobileLayoutMode('daily')}>
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4" /><rect x="9.5" y="12.5" width="5" height="5" rx="1" /></svg>
                      Day
                    </button>
                    <button type="button" role="tab" aria-selected={mobileLayoutMode === 'matrix'} className={`view-switch-btn ${mobileLayoutMode === 'matrix' ? 'is-active' : ''}`} onClick={() => setMobileLayoutMode('matrix')}>
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4M3 15h18M9 9v12M15 9v12" /></svg>
                      Month
                    </button>
                  </div>
                </div>
              )}
            </div>

            {safeGoals.length === 0 ? (
              <div className="empty-metrics-fallback-box">No logged goals available for this timeline.</div>
            ) : (windowWidth > 768 || mobileLayoutMode === 'matrix') ? (
              <div className={`horizontal-table-container ${windowWidth <= 768 ? 'is-mobile-grid' : ''}`}>
                <table className="planner-data-table">
                  <thead>
                    <tr>
                      <th rowSpan={2} className="sticky-goal-header">Habits</th>
                      {weeksData.map((week, index) => (
                        <th key={`week-${index}`} colSpan={week.daysInThisWeek} className={`week-header week-theme-${week.weekNumber}`}>
                          <div className="week-header-title">Week {week.weekNumber} {weeksWithFiveDayStreak.has(week.weekNumber) && '🔥'}</div>
                          <div className="week-progress-bar-bg"><div className="week-progress-bar-fill" style={{ width: `${week.weekPct}%` }}></div></div>
                        </th>
                      ))}
                    </tr>
                    <tr>{daysArray.map((day) => {
                      const weekNum = getWeekNumberFromDay(day);
                      const isItDesktopToday = (selectedYear === today.getFullYear() && selectedMonth === today.getMonth() && day === currentRealDayNum);
                      return (<th key={day} className={`day-header day-theme-${weekNum} ${isItDesktopToday ? 'accent-orange-today-column-header' : ''}`}><div className="day-number">{day}</div><div className="day-name">{getDayName(selectedYear, selectedMonth, day)}</div></th>);
                    })}</tr>
                  </thead>
                  <tbody>
                    {habitReorder.arrange(safeGoals).map(([goal, index]) => {
                      const isLimitLocked = !isPremium && index >= 4;
                      return (
                        <tr
                          key={goal.id}
                          {...habitReorder.rowProps(index)}
                          className={`habit-reorder-row ${habitReorder.draggingIndex === index ? 'is-dragging' : ''}`}
                        >
                          <td className="sticky-goal-cell">
                            {editingId === goal.id && !isMonthLocked ? (
                              <div className="inline-edit-container" style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
                                <input type="text" value={editingText} onChange={(e) => setEditingText(e.target.value)} className="inline-input" placeholder="Habit Name" style={{ width: '100%', boxSizing: 'border-box' }} />
                                <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                  <select 
                                    value={editingFreqType} 
                                    onChange={(e) => {
                                      const type = e.target.value;
                                      setEditingFreqType(type);
                                      if (type === 'daily') setEditingFreqValue(1);
                                      else if (type === 'weekly') setEditingFreqValue(5);
                                      else if (type === 'monthly') setEditingFreqValue(20);
                                      else if (type === 'alternate') setEditingFreqValue(Math.ceil(daysInMonth / 2));
                                    }} 
                                    style={{ padding: '4px', borderRadius: '4px', fontSize: '11px', border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`, backgroundColor: isDarkMode ? '#0f172a' : '#ffffff', color: isDarkMode ? '#f8fafc' : '#0f172a', flex: 1 }}
                                  >
                                    <option value="daily">Daily</option>
                                    <option value="alternate">Alternate Days</option>
                                    <option value="weekly">Weekly</option>
                                    <option value="monthly">Monthly</option>
                                  </select>
                                  {(editingFreqType === 'weekly' || editingFreqType === 'monthly') && (
                                    <input 
                                      type="number" 
                                      min="1" 
                                      max={editingFreqType === 'weekly' ? 7 : 31}
                                      value={editingFreqValue} 
                                      onChange={(e) => setEditingFreqValue(Number(e.target.value))}
                                      style={{ width: '40px', padding: '4px', borderRadius: '4px', fontSize: '11px', border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`, backgroundColor: isDarkMode ? '#0f172a' : '#ffffff', color: isDarkMode ? '#f8fafc' : '#0f172a' }} 
                                    />
                                  )}
                                </div>
                                <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                                  <button onClick={() => handleSaveEdit(goal.id)} className="btn-save" style={{ padding: '4px 8px' }}>✓</button>
                                  <button onClick={() => setEditingId(null)} className="btn-cancel" style={{ padding: '4px 8px' }}>✕</button>
                                </div>
                              </div>
                            ) : (
                              <div className="goal-view-row" style={{ display: 'flex', alignItems: 'center' }}>
                                {!isMonthLocked && !isLimitLocked && safeGoals.length > 1 && (
                                  <span className="goal-drag-handle" {...habitReorder.handleProps(index)} title="Drag to move" aria-label={`Drag to move ${goal.name}`}>{GRIP_ICON}</span>
                                )}
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div className="goal-meta-wrapper">
                                    <span className="goal-label-text" style={isLimitLocked ? { opacity: 0.5, textDecoration: 'line-through' } : {}}>
                                      {goal.name} {goalStreaks[goal.id] > 15 && '🔥'}
                                    </span>
                                    {isLimitLocked ? (
                                      <span className="goal-badge-info" style={{ color: '#ef4444', fontWeight: 'bold' }}>🔒 Locked (Free Limit)</span>
                                    ) : (
                                      <span className="goal-badge-info">{goal.frequencyType === 'daily' ? 'Every day' : goal.frequencyType === 'alternate' ? 'Alternate Days' : `${goal.frequencyValue}x / ${goal.frequencyType}`}</span>
                                    )}
                                  </div>
                                  {!isMonthLocked && !isLimitLocked && (
                                    <div className="row-action-buttons">
                                      <button type="button" onClick={() => { setEditingId(goal.id); setEditingText(goal.name); setEditingFreqType(goal.frequencyType || 'daily'); setEditingFreqValue(goal.frequencyValue || 1); }} className="row-icon-btn" aria-label={`Edit ${goal.name}`} title="Edit habit">{ROW_ICONS.edit}</button>
                                      <button type="button" onClick={() => handleDeleteHabitWithConfirm(goal)} className="row-icon-btn is-danger" aria-label={`Delete ${goal.name}`} title="Delete habit">{ROW_ICONS.trash}</button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </td>
                          {daysArray.map((day) => {
                            const weekNum = getWeekNumberFromDay(day);
                            const cellKey = `${selectedYear}-${selectedMonth}-${goal.id}-${day}`;
                            const isChecked = progress[cellKey] || false;
                            const customReason = reasonNotes[cellKey] || "";

                            const isAlternate = goal.frequencyType === 'alternate';
                            const isPrevChecked = progress[`${selectedYear}-${selectedMonth}-${goal.id}-${day - 1}`] || false;
                            const isNextChecked = progress[`${selectedYear}-${selectedMonth}-${goal.id}-${day + 1}`] || false;
                            const isEffectivelyLocked = isAlternate && (isPrevChecked || isNextChecked) && !unlockedBoxes[`${goal.id}-${day}`] && !isChecked;
                            const isCellTodayBound = (selectedYear === today.getFullYear() && selectedMonth === today.getMonth() && day === currentRealDayNum);
                            const isFuture = isFutureDay(day);

                            return (
                              <td
                                key={day}
                                className={`day-checkbox-cell cell-theme-${weekNum} ${customReason ? 'double-click-reason-active-block' : ''} ${isCellTodayBound ? 'accent-orange-today-cell-matrix' : ''}`}
                                onDoubleClick={() => { if (!isLimitLocked && !isFuture) handleCheckboxDoubleClick(goal.id, day); }}
                                title={customReason ? `Reason: ${customReason}` : ""}
                                style={isLimitLocked || isFuture ? { position: 'relative', cursor: 'not-allowed', opacity: isFuture ? 0.35 : 1 } : { position: 'relative' }}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onClick={(e) => toggleDay(goal.id, day, e)}
                                  onChange={() => { }}
                                  className={`habit-checkbox ${customReason ? 'hide-tick-input-override' : ''}`}
                                  disabled={isMonthLocked || isEffectivelyLocked || isLimitLocked || isFuture}
                                />
                                {(isEffectivelyLocked || isLimitLocked || isFuture) && (
                                  <div 
                                    onDoubleClick={() => { 
                                      if (isFuture) return;
                                      if (!isMonthLocked && !isLimitLocked) setUnlockedBoxes(prev => ({ ...prev, [`${goal.id}-${day}`]: true })); 
                                    }} 
                                    style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10, display: 'flex', justifyContent: 'center', alignItems: 'center', backgroundColor: isLimitLocked ? 'rgba(0,0,0,0.05)' : 'transparent', cursor: 'not-allowed' }}
                                  >
                                    <span style={{ fontSize: '12px', opacity: 0.7 }}>🔒</span>
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mobile-vertical-wrapper">
                <div className="mobile-day-carousel-strip">
                  {daysArray.map((day) => {
                    const isSelected = activeMobileDay === day;
                    const currentWeekNum = getWeekNumberFromDay(day);
                    const isCarouselDayRealToday = (selectedYear === today.getFullYear() && selectedMonth === today.getMonth() && day === currentRealDayNum);

                    return (
                      <button
                        type="button"
                        className={`mobile-carousel-day-card week-bg-indicator-${currentWeekNum} ${isSelected ? 'active-mobile-day-card' : ''} ${isCarouselDayRealToday ? 'mobile-card-is-permanently-today-flag' : ''}`}
                        onClick={() => setActiveMobileDay(day)}
                        key={`mobile-carousel-day-${day}`}
                      >
                        <span className="carousel-day-lbl">{getDayName(selectedYear, selectedMonth, day)}</span>
                        <span className="carousel-day-num">{day}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="mobile-active-day-heading">
                  <h3>Viewing Performance: Day {activeMobileDay} — <span className="week-accent-text">Week {getWeekNumberFromDay(activeMobileDay)}</span></h3>
                </div>

                <div className="mobile-vertical-list-container">
                  {habitReorder.arrange(safeGoals).map(([goal, index]) => {
                    const isLimitLocked = !isPremium && index >= 4;
                    const cellKey = `${selectedYear}-${selectedMonth}-${goal.id}-${activeMobileDay}`;
                    const isChecked = progress[cellKey] || false;
                    const customReason = reasonNotes[cellKey] || "";
                    const isAlternate = goal.frequencyType === 'alternate';
                    const isPrevChecked = progress[`${selectedYear}-${selectedMonth}-${goal.id}-${activeMobileDay - 1}`] || false;
                    const isNextChecked = progress[`${selectedYear}-${selectedMonth}-${goal.id}-${activeMobileDay + 1}`] || false;
                    const isEffectivelyLocked = isAlternate && (isPrevChecked || isNextChecked) && !unlockedBoxes[`${goal.id}-${activeMobileDay}`] && !isChecked;
                    const isMobileDayFuture = isFutureDay(activeMobileDay);

                    return (
                      <div {...habitReorder.rowProps(index)} className={`mobile-list-card-row habit-reorder-row ${habitReorder.draggingIndex === index ? 'is-dragging' : ''} ${isChecked ? 'mobile-row-completed' : ''} ${customReason ? 'mobile-row-has-reason' : ''} ${isLimitLocked ? 'mobile-row-limit-locked' : ''}`} key={`mobile-list-item-${goal.id}`}>
                        {!isMonthLocked && !isLimitLocked && editingId !== goal.id && safeGoals.length > 1 && (
                          <span className="goal-drag-handle is-mobile" {...habitReorder.handleProps(index)} aria-label={`Drag to move ${goal.name}`}>{GRIP_ICON}</span>
                        )}
                        <div className="mobile-list-left-details">
                          {editingId === goal.id && !isMonthLocked ? (
                            <div className="inline-edit-container" style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
                              <input 
                                type="text" 
                                value={editingText} 
                                onChange={(e) => setEditingText(e.target.value)} 
                                className="inline-input" 
                                style={{ 
                                  width: '100%', 
                                  fontSize: '14px', 
                                  padding: '4px 8px', 
                                  borderRadius: '6px', 
                                  border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`,
                                  backgroundColor: isDarkMode ? '#0f172a' : '#ffffff',
                                  color: isDarkMode ? '#f8fafc' : '#0f172a',
                                  boxSizing: 'border-box'
                                }} 
                                autoFocus
                              />
                              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', width: '100%' }}>
                                <select 
                                  value={editingFreqType} 
                                  onChange={(e) => {
                                    const type = e.target.value;
                                    setEditingFreqType(type);
                                    if (type === 'daily') setEditingFreqValue(1);
                                    else if (type === 'weekly') setEditingFreqValue(5);
                                    else if (type === 'monthly') setEditingFreqValue(20);
                                    else if (type === 'alternate') setEditingFreqValue(Math.ceil(daysInMonth / 2));
                                  }} 
                                  style={{ padding: '4px 8px', borderRadius: '6px', fontSize: '12px', border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`, backgroundColor: isDarkMode ? '#0f172a' : '#ffffff', color: isDarkMode ? '#f8fafc' : '#0f172a', flex: 1 }}
                                >
                                  <option value="daily">Daily</option>
                                  <option value="alternate">Alternate Days</option>
                                  <option value="weekly">Weekly</option>
                                  <option value="monthly">Monthly</option>
                                </select>
                                
                                {(editingFreqType === 'weekly' || editingFreqType === 'monthly') && (
                                  <input 
                                    type="number" 
                                    min="1" 
                                    max={editingFreqType === 'weekly' ? 7 : 31}
                                    value={editingFreqValue} 
                                    onChange={(e) => setEditingFreqValue(Number(e.target.value))}
                                    style={{ width: '50px', padding: '4px 8px', borderRadius: '6px', fontSize: '12px', border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`, backgroundColor: isDarkMode ? '#0f172a' : '#ffffff', color: isDarkMode ? '#f8fafc' : '#0f172a' }} 
                                  />
                                )}
                              </div>
                              <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', width: '100%' }}>
                                <button 
                                  onClick={() => handleSaveEdit(goal.id)} 
                                  className="btn-save" 
                                  style={{ 
                                    padding: '4px 8px', 
                                    borderRadius: '6px', 
                                    backgroundColor: '#207585', 
                                    color: '#ffffff', 
                                    border: 'none', 
                                    cursor: 'pointer',
                                    fontSize: '13px'
                                  }}
                                >
                                  ✓
                                </button>
                                <button 
                                  onClick={() => setEditingId(null)} 
                                  className="btn-cancel" 
                                  style={{ 
                                    padding: '4px 8px', 
                                    borderRadius: '6px', 
                                    backgroundColor: isDarkMode ? '#334155' : '#e2e8f0', 
                                    color: isDarkMode ? '#cbd5e1' : '#334155', 
                                    border: 'none', 
                                    cursor: 'pointer',
                                    fontSize: '13px'
                                  }}
                                >
                                  ✕
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <span 
                                  className="mobile-goal-name-text" 
                                  onDoubleClick={() => { if (!isLimitLocked) handleCheckboxDoubleClick(goal.id, activeMobileDay); }}
                                  style={isLimitLocked ? { opacity: 0.5, textDecoration: 'line-through' } : {}}
                                >
                                  {goal.name} {goalStreaks[goal.id] > 15 && '🔥'}
                                </span>
                              </div>
                              <div className="mobile-goal-meta-tags" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }} onDoubleClick={() => { if (!isLimitLocked) handleCheckboxDoubleClick(goal.id, activeMobileDay); }}>
                                {isLimitLocked ? (
                                  <span className="mobile-badge-freq" style={{ color: '#ef4444', backgroundColor: 'rgba(239,68,68,0.1)', border: '1px solid #ef4444', fontWeight: 'bold' }}>🔒 Locked (Free Limit)</span>
                                ) : (
                                  <span className="mobile-badge-freq">{goal.frequencyType === 'daily' ? 'Every day' : goal.frequencyType === 'alternate' ? 'Alternate Days' : `${goal.frequencyValue}x / ${goal.frequencyType}`}</span>
                                )}
                                {!isMonthLocked && !isLimitLocked && (
                                  <div className="row-icon-group">
                                    <button type="button" className="row-icon-btn" aria-label={`Edit ${goal.name}`} title="Edit habit"
                                      onClick={() => { setEditingId(goal.id); setEditingText(goal.name); setEditingFreqType(goal.frequencyType || 'daily'); setEditingFreqValue(goal.frequencyValue || 1); }}>
                                      {ROW_ICONS.edit}
                                    </button>
                                    <button type="button" className="row-icon-btn is-danger" aria-label={`Delete ${goal.name}`} title="Delete habit"
                                      onClick={() => handleDeleteHabitWithConfirm(goal)}>
                                      {ROW_ICONS.trash}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </>
                          )}
                        </div>

                        <div className="mobile-list-right-control" style={{ position: 'relative' }}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onClick={(e) => toggleDay(goal.id, activeMobileDay, e)}
                            onChange={() => { }}
                            className="mobile-native-checkbox-toggle"
                            disabled={isMonthLocked || isEffectivelyLocked || isLimitLocked || isMobileDayFuture}
                            style={{ width: '28px', height: '28px', cursor: (isLimitLocked || isMobileDayFuture) ? 'not-allowed' : 'pointer', accentColor: '#207585', opacity: isMobileDayFuture ? 0.35 : 1 }}
                          />
                          {(isEffectivelyLocked || isLimitLocked || isMobileDayFuture) && (
                            <div 
                              onDoubleClick={() => { 
                                if (isMobileDayFuture) return;
                                if (!isMonthLocked && !isLimitLocked) setUnlockedBoxes(prev => ({ ...prev, [`${goal.id}-${activeMobileDay}`]: true })); 
                              }} 
                              className="mobile-lock-layer-overlay"
                              style={isLimitLocked || isMobileDayFuture ? { backgroundColor: 'rgba(0,0,0,0.05)', display: 'flex', justifyContent: 'center', alignItems: 'center', cursor: 'not-allowed' } : {}}
                            >
                              <span>🔒</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="matrix-footer-actions-layout">
              <button onClick={handleGoToPreviousMonth} className="btn-advance-calendar-month">⬅️ Previous Month</button>
              <button onClick={handleLockMonthJourney} className="btn-finalize-month-journey" disabled={isMonthLocked}>{isMonthLocked ? '🔒 Month Verified' : '🏁 Finish This Month'}</button>
              {isMonthLocked && (<button onClick={handleUnlockMonth} className="btn-advance-calendar-month btn-matrix-unlock">🔓 Unlock Month</button>)}
              <button onClick={handleAdvanceToNextMonth} className="btn-advance-calendar-month">Next Month ➡️</button>
            </div>
          </div>

          <div className="dashboard-section-header" id="dashboard"><h2 className="dashboard-main-title">Personal Growth Dashboard</h2></div>

          {!isPremium ? (
            <div className="planner-main-card locked-dashboard-compact-card" style={{
              padding: '28px 20px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '20px',
              marginBottom: '32px',
              backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
              border: `1.5px dashed ${isDarkMode ? '#334155' : '#cbd5e1'}`,
              boxShadow: '0 4px 20px rgba(0, 0, 0, 0.05)'
            }}>
              <div style={{
                backgroundColor: isDarkMode ? '#0f172a' : '#f1f5f9',
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '26px',
                marginBottom: '12px',
                boxShadow: isDarkMode ? '0 2px 10px rgba(0,0,0,0.4)' : '0 2px 8px rgba(0,0,0,0.06)'
              }}>
                🔒
              </div>
              <h3 style={{
                color: isDarkMode ? '#f8fafc' : '#0f172a',
                fontSize: '18px',
                fontWeight: '700',
                margin: '0 0 6px 0'
              }}>
                Performance & Analytics Dashboard Locked
              </h3>
              <p style={{
                color: isDarkMode ? '#94a3b8' : '#64748b',
                fontSize: '13px',
                maxWidth: '440px',
                margin: '0 0 18px 0',
                lineHeight: '1.4'
              }}>
                Track weekly progress, concentric ring streaks, and pace analysis with a Premium or Trial pass.
              </p>
              <button
                type="button"
                onClick={() => triggerPremiumBlockGate("Unlock the complete analytics engine and real-time habit charts.")}
                style={{
                  backgroundColor: '#f48c24',
                  color: '#ffffff',
                  border: 'none',
                  padding: '12px 26px',
                  fontSize: '14px',
                  fontWeight: '700',
                  borderRadius: '10px',
                  cursor: 'pointer',
                  boxShadow: '0 4px 14px rgba(244, 140, 36, 0.35)',
                  transition: 'transform 0.15s ease'
                }}
                onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.02)'}
                onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
              >
                👑 Upgrade to Premium Pass
              </button>
            </div>
          ) : (
            <div className="charts-grid-layout gd">
              {(() => {
                const isThisMonth = selectedYear === today.getFullYear() && selectedMonth === today.getMonth();
                const monthShort = new Date(selectedYear, selectedMonth, 1).toLocaleDateString(undefined, { month: 'short' });
                const isPhone = windowWidth <= 480;
                const paceSubtitle = currentDayCutoff === 0
                  ? 'This month has not started yet.'
                  : isThisMonth
                    ? `Day 1 to ${currentDayCutoff}: how you are doing against your target so far`
                    : 'Your final pace for this month';
                const tiers = [
                  { min: 90, label: 'Excellent', range: '90% and above' },
                  { min: 75, label: 'Good', range: '75% to 89%' },
                  { min: 50, label: 'Average', range: '50% to 74%' },
                  { min: 0, label: 'Needs Improvement', range: 'Below 50%' },
                ];
                const activeTier = tiers.find(t => completionPercentage >= t.min);
                const ringSize = isPhone ? 250 : 280;
                const pickedRing = radialData.find(r => r.id === pickedRingId) || null;
                const ringChartData = radialData.map(r => ({ ...r, fill: !pickedRing || r.id === pickedRing.id ? r.fill : `${r.fill}40` }));
                const chartIds = { rings: 'rings', heatmap: 'heatmap', line: 'trend' };
                const VIEW_TEXT = {
                  rings: ['Habit Rings', 'Each ring is one habit. A full ring means this month\'s target is met.'],
                  heatmap: ['Yearly Heatmap', 'Every day you checked in over the last 12 months'],
                  line: ['Daily Trend', 'How many habits you completed each day this month'],
                };

                // Trend data: days that haven't happened yet stay empty instead of showing 0
                const trendData = daysArray.map(day => {
                  let n = 0;
                  safeGoals.forEach(goal => { if (progress[`${selectedYear}-${selectedMonth}-${goal.id}-${day}`]) n++; });
                  return { day, Completions: day <= currentDayCutoff ? n : null };
                });
                const pastDays = trendData.filter(d => d.Completions !== null);
                const trendAvg = pastDays.length ? (pastDays.reduce((a, d) => a + d.Completions, 0) / pastDays.length) : 0;
                const trendBest = pastDays.reduce((b, d) => (b === null || d.Completions > b.Completions ? d : b), null);
                const trendPoint = trendIdx !== null ? trendData[trendIdx] : null;
                const trendTicks = [1, 5, 10, 15, 20, 25, daysInMonth].filter((d, i, arr) => d <= daysInMonth && arr.indexOf(d) === i);
                const pickTrend = (state) => {
                  const i = Number(state?.activeTooltipIndex);
                  if (Number.isInteger(i) && i >= 0 && i < trendData.length) setTrendIdx(i);
                };

                return (
                  <>
                    <div className="analysis-card split-completion-card full-width-card">
                      <div className="completion-left">
                        <h3 className="card-title">Current Progress</h3>
                        <p className="card-subtitle">{paceSubtitle}</p>
                        <div className="gd-ring-box">
                          <ProgressRing pct={currentProgressPercentage} size={isPhone ? 170 : 190} stroke={isPhone ? 16 : 18} color="#f48c24" label={`Current progress ${currentProgressPercentage}%`}>
                            <span className="big-pct">{currentProgressPercentage}%</span>
                          </ProgressRing>
                        </div>
                      </div>
                      <div className="completion-right">
                        <h4 className="results-title">Pace Analysis</h4>
                        <div className="big-result-display"><span className={`dynamic-status-text ${currentStatusClass}`}>{currentStatusText}</span></div>
                        <div className="gd-stats">
                          <div><span>Target so far</span><strong>{totalCurrentTarget}</strong></div>
                          <div><span>Completed</span><strong>{totalCurrentCompleted}</strong></div>
                        </div>
                      </div>
                    </div>

                    <div className="analysis-card full-width-card">
                      <h3 className="card-title">Weekly Progress</h3>
                      <p className="card-subtitle">How much of each week's target you completed</p>
                      <div className="gd-weeks" style={{ '--gd-weeks': weeksData.length }}>
                        {weeksData.map((week) => {
                          const ringColor = ['#2563eb', '#16a34a', '#d97706', '#e11d48', '#7c3aed'][(week.weekNumber - 1) % 5];
                          const isUpcoming = week.startDay > currentDayCutoff;
                          const isCurrent = isThisMonth && currentDayCutoff >= week.startDay && currentDayCutoff <= week.endDay;
                          return (
                            <div className={`gd-week ${isCurrent ? 'is-current' : ''} ${isUpcoming ? 'is-upcoming' : ''}`} key={`week-${week.weekNumber}`}>
                              <span className="gd-week-name">{isPhone ? `W${week.weekNumber}` : `Week ${week.weekNumber}`}{weeksWithFiveDayStreak.has(week.weekNumber) && <span className="gd-week-fire" title="5-day streak">🔥</span>}</span>
                              <span className="gd-week-dates">{week.startDay}–{week.endDay}{isPhone ? '' : ` ${monthShort}`}</span>
                              <ProgressRing pct={isUpcoming ? 0 : week.weekPct} size={isPhone ? 54 : 104} stroke={isPhone ? 6 : 10} color={ringColor}
                                label={isUpcoming ? `Week ${week.weekNumber}: upcoming` : `Week ${week.weekNumber}: ${week.weekPct}%`}>
                                <span className="gd-week-pct" style={isUpcoming ? undefined : { color: ringColor }}>{isUpcoming ? '–' : `${week.weekPct}%`}</span>
                              </ProgressRing>
                              <span className="gd-week-sub">{isUpcoming ? 'Upcoming' : `${week.weekCompleted}/${week.weekTotal}`}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="analysis-card split-completion-card full-width-card">
                      <div className="completion-left">
                        <h3 className="card-title">Overall Completion</h3>
                        <p className="card-subtitle">This month's progress against the full-month target</p>
                        <div className="gd-ring-box">
                          <ProgressRing pct={completionPercentage} size={isPhone ? 170 : 190} stroke={isPhone ? 16 : 18} color="#207585" label={`Overall completion ${completionPercentage}%`}>
                            {completionPercentage >= 90 && <span className="gd-trophy" aria-hidden="true">🏆</span>}
                            <span className="big-pct">{completionPercentage}%</span>
                          </ProgressRing>
                        </div>
                      </div>
                      <div className="completion-right">
                        <h4 className="results-title">Overall Result</h4>
                        <div className="big-result-display"><span className={`dynamic-status-text ${statusClass}`}>{statusText}</span></div>
                        <ul className="gd-tiers">
                          {tiers.map(t => (
                            <li key={t.label} className={t === activeTier ? 'is-active' : ''}><span>{t.range}</span><strong>{t.label}</strong></li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="analysis-card large-card full-width-card gd-viz">
                      <div className="gd-viz-head">
                        <div className="gd-viz-title">
                          <h3 className="card-title">{VIEW_TEXT[dashboardVisualView][0]}</h3>
                          <p className="card-subtitle">{VIEW_TEXT[dashboardVisualView][1]}</p>
                        </div>
                        <div className="gd-tabs" role="tablist" aria-label="Chart type">
                          {[['rings', 'Rings'], ['heatmap', 'Heatmap'], ['line', 'Trend']].map(([id, label]) => (
                            <button key={id} type="button" role="tab" aria-selected={dashboardVisualView === id}
                              className={`gd-tab ${dashboardVisualView === id ? 'is-active' : ''}`} onClick={() => setDashboardVisualView(id)}>
                              {VIZ_ICONS[chartIds[id]]}<span>{label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {dashboardVisualView === 'rings' && (safeGoals.length === 0 ? (
                        <p className="gd-empty">Add a habit to see your rings.</p>
                      ) : (
                        <>
                          <div className="concentric-rings-layout gd-rings">
                            <div className="rings-visual-area gd-rings-area" style={{ width: ringSize, height: ringSize }}>
                              <RadialBarChart width={ringSize} height={ringSize} cx={ringSize / 2} cy={ringSize / 2}
                                innerRadius={safeGoals.length > 8 ? '14%' : '24%'} outerRadius="100%"
                                barSize={Math.max(5, Math.min(18, Math.round(18 - (safeGoals.length - 5) * 1.2)))}
                                data={ringChartData} startAngle={90} endAngle={-270} accessibilityLayer={false}>
                                <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
                                <RadialBar background={{ fill: concentricRingBgColor }} dataKey="value" cornerRadius={10} isAnimationActive={false}
                                  onClick={(d) => { const id = d?.payload?.id ?? d?.id; if (id) setPickedRingId(prev => (prev === id ? null : id)); }} />
                              </RadialBarChart>
                            </div>
                            <div className="rings-side-legend">
                              {radialData.slice().reverse().map((item) => (
                                <button type="button" key={item.id} className={`legend-row ${pickedRing && pickedRing.id === item.id ? 'is-picked' : ''} ${pickedRing && pickedRing.id !== item.id ? 'is-dim' : ''}`}
                                  aria-pressed={pickedRing?.id === item.id} onClick={() => setPickedRingId(prev => (prev === item.id ? null : item.id))}>
                                  <span className="legend-indicator" style={{ backgroundColor: item.fill }}></span>
                                  <span className="legend-info">
                                    <span className="legend-name">{item.name}</span>
                                    <span className="legend-count">{item.checked}/{item.target} days · {item.value}%</span>
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                          <p className="gd-caption" aria-live="polite">
                            {pickedRing
                              ? <><strong>{pickedRing.name}</strong> · {pickedRing.checked} of {pickedRing.target} days done ({pickedRing.value}%)</>
                              : 'Tap a ring or a habit to see its details.'}
                          </p>
                        </>
                      ))}

                      {dashboardVisualView === 'heatmap' && <HeatmapCalendar data={buildHeatmapData()} />}

                      {dashboardVisualView === 'line' && (
                        <div className="gd-trend">
                          <p className="gd-caption gd-caption-top" aria-live="polite">
                            {trendPoint
                              ? (trendPoint.Completions === null
                                ? <><strong>{monthShort} {trendPoint.day}</strong> · not here yet</>
                                : <><strong>{monthShort} {trendPoint.day}</strong> · {trendPoint.Completions} of {safeGoals.length} habits done</>)
                              : pastDays.length
                                ? <>Average <strong>{trendAvg.toFixed(1)}</strong> habits a day · best day <strong>{monthShort} {trendBest.day}</strong> ({trendBest.Completions})</>
                                : 'This month has not started yet.'}
                          </p>
                          <div className="gd-trend-chart">
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart data={trendData} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}
                                onMouseMove={pickTrend} onClick={pickTrend} onMouseLeave={() => setTrendIdx(null)}>
                                <defs>
                                  <linearGradient id="gdTrendFill" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor="#207585" stopOpacity={0.35} />
                                    <stop offset="100%" stopColor="#207585" stopOpacity={0} />
                                  </linearGradient>
                                </defs>
                                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke={isDarkMode ? '#1e293b' : '#e2e8f0'} />
                                <XAxis dataKey="day" ticks={trendTicks} stroke={isDarkMode ? '#94a3b8' : '#64748b'} fontSize={11} tickLine={false} axisLine={false} />
                                <YAxis stroke={isDarkMode ? '#94a3b8' : '#64748b'} fontSize={11} allowDecimals={false} tickLine={false} axisLine={false}
                                  domain={[0, Math.max(1, safeGoals.length)]} />
                                <Tooltip content={() => null} cursor={{ stroke: isDarkMode ? '#475569' : '#94a3b8', strokeDasharray: '4 4' }} />
                                <Area type="monotone" dataKey="Completions" stroke="#207585" strokeWidth={2.5} fill="url(#gdTrendFill)"
                                  connectNulls={false} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: isDarkMode ? '#111e36' : '#ffffff' }} isAnimationActive={false} />
                              </AreaChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </>
      )}

      {showMiniWidget && (
        <MiniWidget
          goals={safeGoals}
          progress={progress}
          onToggle={toggleDay}
          today={today}
          selectedYear={selectedYear}
          selectedMonth={selectedMonth}
          isDarkMode={isDarkMode}
          isPremium={isPremium}
          isMonthLocked={isMonthLocked}
          onClose={() => setShowMiniWidget(false)}
        />
      )}

      <InfoPage
        page={infoPage}
        onClose={() => setInfoPage(null)}
        onNavigate={setInfoPage}
        isDarkMode={isDarkMode}
      />

      {microConfetti.map(p => (
        <div
          key={p.id}
          className="micro-confetti-dot"
          style={{
            position: 'fixed',
            left: `${p.x}px`,
            top: `${p.y}px`,
            width: `${p.size}px`,
            height: `${p.size}px`,
            backgroundColor: p.color,
            borderRadius: '50%',
            pointerEvents: 'none',
            zIndex: 99999,
            transform: `translate(${Math.cos(p.angle) * p.speed * 15}px, ${Math.sin(p.angle) * p.speed * 15}px)`
          }}
        />
      ))}

      {showExitHint && <div className="exit-hint-toast" role="status">Press back again to exit</div>}
      {showCelebrationPopup && (
        <div className="celebration-full-screen-modal-overlay" onClick={() => setShowCelebrationPopup(false)}>
          <div className="confetti-sky-canvas-container" style={{ pointerEvents: 'none' }}>{confettiParticles.map(p => (<div key={p.id} className="confetti-particle-node" style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, backgroundColor: p.color, width: `${p.size}px`, height: `${p.size}px` }} />))}</div>
          <div className="celebration-card-popup-panel" onClick={e => e.stopPropagation()}>
            {(() => {
              const tier = getMonthResultTier(completionPercentage, safeGoals.length);
              const ranked = [...radialData].filter(g => g.target > 0).sort((x, y) => y.value - x.value);
              const best = ranked[0];
              const weakest = ranked.length > 1 ? ranked[ranked.length - 1] : null;
              return (
                <div className={`month-result month-result-${tier.key}`}>
                  <span className="month-result-icon" aria-hidden="true">{tier.icon}</span>
                  <h2>{tier.title}</h2>
                  <p className="month-result-sub">{months[selectedMonth]} {selectedYear} is now marked as completed.</p>
                  {safeGoals.length > 0 && (
                    <div className="month-result-score" style={{ '--mr-accent': tier.accent }}>
                      <div className="month-result-pct">{completionPercentage}%</div>
                      <div className="month-result-bar"><span style={{ width: `${Math.min(100, completionPercentage)}%` }} /></div>
                      <div className="month-result-count">{totalMonthCompleted} of {totalMonthTarget} check-ins done</div>
                    </div>
                  )}
                  <p className="month-result-msg">{tier.message}</p>
                  {safeGoals.length > 0 && (
                    <div className="celebration-popup-stats-row">
                      <div className="stat-pop-box"><span className="stat-pop-val">{safeGoals.length}</span><span className="stat-pop-lbl">Habits tracked</span></div>
                      <div className="stat-pop-box"><span className="stat-pop-val" style={{ color: tier.accent }}>{statusText}</span><span className="stat-pop-lbl">Result</span></div>
                    </div>
                  )}
                  {best && best.value > 0 && (
                    <div className="month-result-habits">
                      <div><span>Strongest habit</span><strong>{best.name}</strong><em>{best.value}%</em></div>
                      {weakest && weakest.name !== best.name && weakest.value < best.value && (
                        <div><span>Needs attention</span><strong>{weakest.name}</strong><em>{weakest.value}%</em></div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
            <button onClick={() => setShowCelebrationPopup(false)} className="btn-close-celebration-popup">Done</button>
          </div>
        </div>
      )}
      {levelUpLevel && (
        <div 
          className="celebration-full-screen-modal-overlay" 
          style={{ zIndex: 100010 }}
          onClick={() => setLevelUpLevel(null)}
        >
          <div className="confetti-sky-canvas-container" style={{ pointerEvents: 'none' }}>
            {Array.from({ length: 40 }).map((_, i) => {
              const leftVal = (i * 37 + 11) % 100;
              const delayVal = ((i * 17) % 20) / 10;
              const sizeVal = 6 + ((i * 13) % 8);
              const colorVal = ['#207585', '#10b981', '#f48c24', '#e11d48', '#7c3aed'][i % 5];
              return (
                <div 
                  key={`lvl-up-confetti-${i}`} 
                  className="confetti-particle-node" 
                  style={{ 
                    left: `${leftVal}%`, 
                    animationDelay: `${delayVal}s`, 
                    backgroundColor: colorVal, 
                    width: `${sizeVal}px`, 
                    height: `${sizeVal}px` 
                  }} 
                />
              );
            })}
          </div>
          <div 
            className="celebration-card-popup-panel level-up-celebration-card" 
            style={{ 
              border: '2px solid #207585', 
              boxShadow: '0 10px 40px rgba(32, 117, 133, 0.3)',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLevelUpLevel(null)}
              style={{
                position: 'absolute',
                top: '12px',
                right: '12px',
                background: 'rgba(0,0,0,0.06)',
                border: 'none',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '16px',
                color: isDarkMode ? '#94a3b8' : '#64748b'
              }}
              aria-label="Close"
            >
              ✕
            </button>
            <span className="celebration-badge-trophy-emblem" style={{ animation: 'bounce 1s infinite alternate', fontSize: '50px', marginBottom: '8px' }}>⚡</span>
            <h2 style={{ color: '#207585', fontSize: '24px', fontWeight: '800', margin: '8px 0' }}>LEVEL UP!</h2>
            <p style={{ margin: '0 0 8px 0', fontSize: '15px' }}>Outstanding progress! You have successfully reached <strong>Level {levelUpLevel}</strong>.</p>
            <p style={{ fontSize: '13px', color: '#64748b', marginTop: '4px', marginBottom: '16px' }}>Keep building consistency to unlock new badges and climb the leaderboards!</p>
            <button 
              onClick={() => setLevelUpLevel(null)} 
              className="btn-close-celebration-popup" 
              style={{ 
                backgroundColor: '#207585', 
                border: 'none', 
                color: '#ffffff', 
                padding: '12px 24px', 
                borderRadius: '10px', 
                cursor: 'pointer', 
                fontWeight: 'bold', 
                width: '100%',
                maxWidth: '240px'
              }}
            >
              Awesome!
            </button>
          </div>
        </div>
      )}

      {customAlert.show && (
        <div className="custom-dialog-overlay" onClick={() => setCustomAlert({ ...customAlert, show: false })}>
          <div className="custom-dialog-card alert" onClick={e => e.stopPropagation()}>
            <div className="custom-dialog-header">
              <h3>{customAlert.title}</h3>
              <button className="custom-dialog-close" onClick={() => setCustomAlert({ ...customAlert, show: false })}>&times;</button>
            </div>
            <div className="custom-dialog-body">
              <p>{customAlert.message}</p>
            </div>
            <div className="custom-dialog-footer">
              <button className="custom-dialog-btn primary" onClick={() => setCustomAlert({ ...customAlert, show: false })}>OK</button>
            </div>
          </div>
        </div>
      )}

      {customConfirm.show && (
        <div className="custom-dialog-overlay">
          <div className="custom-dialog-card confirm">
            <div className="custom-dialog-header">
              <h3>{customConfirm.title}</h3>
            </div>
            <div className="custom-dialog-body">
              <p>{customConfirm.message}</p>
            </div>
            <div className="custom-dialog-footer">
              <button 
                className="custom-dialog-btn secondary" 
                onClick={() => {
                  customConfirm.resolve(false);
                  setCustomConfirm({ show: false, message: '', title: '', resolve: null });
                }}
              >
                No
              </button>
              <button 
                className="custom-dialog-btn primary" 
                onClick={() => {
                  customConfirm.resolve(true);
                  setCustomConfirm({ show: false, message: '', title: '', resolve: null });
                }}
              >
                Yes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const MonthlyPlannerWithSafety = (props) => { return (<PlannerErrorBoundary><MonthlyPlanner {...props} /></PlannerErrorBoundary>); };
export default MonthlyPlannerWithSafety;