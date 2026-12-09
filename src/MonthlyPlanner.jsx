// src/MonthlyPlanner.jsx
import React, { useState, useEffect } from 'react';
import {
  RadialBarChart, RadialBar, PolarAngleAxis,
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
  LineChart, Line, XAxis, YAxis, CartesianGrid
} from 'recharts';
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, onSnapshot, serverTimestamp } from "firebase/firestore";
import { signOut } from "firebase/auth";
import { db, auth } from "./firebase";
import './MonthlyPlanner.css';
import PrivacyPolicy from './legal/PrivacyPolicy';
import HeatmapCalendar from './HeatmapCalendar';
import MiniWidget from './MiniWidget';
import LoadingScreen from './LoadingScreen';
import { syncHabitsToNativeWidget, checkAndSyncPendingWidgetToggles } from './widgetBridge';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { NativePurchases, PURCHASE_TYPE } from '@capgo/native-purchases';
import { reportCrash } from './services/crashTelemetry';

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

const HABIT_SUGGESTIONS_POOL = [
  { name: "⏰ Wake up early at 5:00 AM", freqType: "daily", freqValue: 1 },
  { name: "💪 1 Hour full gym workout session", freqType: "weekly", freqValue: 5 },
  { name: "🏊‍♂️ 30 Minutes of swimming laps", freqType: "weekly", freqValue: 3 },
  { name: "🚶‍♂️ Walk 5,000 steps throughout the day", freqType: "daily", freqValue: 1 },
  { name: "🏃‍♂️ Jog or run for 20 minutes outside", freqType: "weekly", freqValue: 4 },
  { name: "💧 Drink 4 liters of pure water", freqType: "daily", freqValue: 1 },
  { name: "🧘‍♂️ 15 Minutes of full-body stretching / yoga", freqType: "daily", freqValue: 1 },
  { name: "🥗 Eat a healthy green salad or vegetables", freqType: "daily", freqValue: 1 },
  { name: "🍎 Swap junk food snacks for a fresh fruit", freqType: "daily", freqValue: 1 },
  { name: "🛌 Get 7 to 8 hours of restful sleep", freqType: "daily", freqValue: 1 },
  { name: "🚫 Avoid all processed sugary drinks and sodas", freqType: "daily", freqValue: 1 },
  { name: "🚴‍♂️ 30 Minutes of outdoor cycling or stationary bike", freqType: "weekly", freqValue: 3 },
  { name: "🛹 10 Minutes of core strengthening exercises", freqType: "daily", freqValue: 1 },
  { name: "🦷 Floss and brush teeth thoroughly before bed", freqType: "daily", freqValue: 1 },
  { name: "🥛 Drink a warm glass of water right after waking up", freqType: "daily", freqValue: 1 },
  { name: "💻 1 Hour of dedicated coding practice", freqType: "weekly", freqValue: 5 },
  { name: "📚 Read 20 pages of an educational book", freqType: "daily", freqValue: 1 },
  { name: "🎧 Listen to 30 minutes of a learning podcast", freqType: "daily", freqValue: 1 },
  { name: "📐 Solve 1 logical programming math puzzle", freqType: "daily", freqValue: 1 },
  { name: "📝 Spend 5 minutes planning tomorrow's top goals", freqType: "daily", freqValue: 1 },
  { name: "💼 45 Minutes of completely focused deep work", freqType: "weekly", freqValue: 5 },
  { name: "💸 Log all of today's personal cash expenses", freqType: "daily", freqValue: 1 },
  { name: "🗣️ Practice speaking or learning a foreign language", freqType: "daily", freqValue: 1 },
  { name: "🎨 Spend 20 minutes sketching design concepts", freqType: "weekly", freqValue: 3 },
  { name: "🧹 Clear and organize your digital desktop files", freqType: "weekly", freqValue: 1 },
  { name: "📱 Stay off your phone for 1 hour after waking up", freqType: "daily", freqValue: 1 },
  { name: "🤝 Focus fully on active listening without interrupting", freqType: "daily", freqValue: 1 },
  { name: "✍️ Write down 3 simple things you are grateful for", freqType: "daily", freqValue: 1 },
  { name: "🌬️ Take 3 deep slow breaths when feeling stressed", freqType: "daily", freqValue: 1 },
  { name: "☀️ Get 10 minutes of direct morning sunlight", freqType: "daily", freqValue: 1 },
  { name: "🧼 Spend 10 minutes cleaning up your living room", freqType: "daily", freqValue: 1 },
  { name: "📞 Call or text a close friend or family member", freqType: "weekly", freqValue: 3 },
  { name: "🤐 Complete 24 hours without complaining out loud", freqType: "daily", freqValue: 1 },
  { name: "🪴 Do one kind random favor for another person", freqType: "weekly", freqValue: 2 },
  { name: "🛑 No screen time or phones 30 minutes before sleep", freqType: "daily", freqValue: 1 },
  { name: "🧘‍♂️ 10 Minutes of quiet sitting or breathing meditation", freqType: "daily", freqValue: 1 },
  { name: "🥬 Drink one cup of green tea or healthy herbal tea", freqType: "daily", freqValue: 1 },
  { name: "🚶‍♂️ Walk for 10 minutes right after eating dinner", freqType: "daily", freqValue: 1 },
  { name: "🧺 Wash your laundry and arrange your wardrobe", freqType: "weekly", freqValue: 1 },
  { name: "🏆 Review your main vision goals for this year", freqType: "weekly", freqValue: 1 }
];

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

  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);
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
  const [isLoading, setIsLoading] = useState(true);
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const [activeMobileDay, setActiveMobileDay] = useState(currentRealDayNum);

  const [userDataProfile, setUserDataProfile] = useState({ username: 'User', dob: '', profilePic: 'https://api.dicebear.com/7.x/bottts/svg?seed=default' });
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editDob, setEditDob] = useState('');
  const [editProfilePic, setEditProfilePic] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);

  const [showUserDirectory, setShowUserDirectory] = useState(false);
  const [allUsersList, setAllUsersList] = useState([]);
  const [viewingUser, setViewingUser] = useState(null);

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
  const [newGoal, setNewGoal] = useState('');
  const [freqType, setFreqType] = useState('daily');
  const [freqValue, setFreqValue] = useState(1);
  const [progress, setProgress] = useState({});
  const [editingId, setEditingId] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [editingFreqType, setEditingFreqType] = useState('daily');
  const [editingFreqValue, setEditingFreqValue] = useState(1);
  const [unlockedBoxes, setUnlockedBoxes] = useState({});

  const [doubleClickModal, setDoubleClickModal] = useState({ show: false, key: '', goalId: '', day: '' });
  const [reasonNotes, setReasonNotes] = useState({});
  const [reasonInput, setReasonInput] = useState('');
  const [draggedGoalIndex, setDraggedGoalIndex] = useState(null);
  const [mobileLayoutMode, setMobileLayoutMode] = useState('daily');

  const [isPremium, setIsPremium] = useState(false);
  const [trialActivationDate, setTrialActivationDate] = useState(null);
  const [isTrialExpiredPopupOpen, setIsTrialExpiredPopupOpen] = useState(false);
  const [xp, setXp] = useState(0);
  const [levelUpLevel, setLevelUpLevel] = useState(null);
  const [dashboardVisualView, setDashboardVisualView] = useState('rings');
  const [yearlyCompletionData, setYearlyCompletionData] = useState({});
  const [isPaywallOpen, setIsPaywallOpen] = useState(false);
  const [paywallReason, setPaywallReason] = useState('');
  const [selectedBillingPeriod, setSelectedBillingPeriod] = useState('monthly');
  const selectedBillingPeriodRef = React.useRef(selectedBillingPeriod);
  React.useEffect(() => { selectedBillingPeriodRef.current = selectedBillingPeriod; }, [selectedBillingPeriod]);
  const [renderNowMs] = useState(() => Date.now());
  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);
  const [subscriptionDetails, setSubscriptionDetails] = useState({ id: '', status: '', planTier: '', activationDate: '', cancelledDate: '', cancelAtCycleEnd: false, paymentProvider: 'razorpay', expiryTime: '' });
  const [cancellingSubscription, setCancellingSubscription] = useState(false);
  const [playPrices, setPlayPrices] = useState({ monthly: null, yearly: null });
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
  const activeUid = viewingUser ? (viewingUser.uid || viewingUser.user || safeUserId) : safeUserId;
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
    if (Capacitor.isNativePlatform() && !viewingUser && !isLoading && isCurrentMonth) {
      syncHabitsToNativeWidget(user, goals, progress);
    }
  }, [user, goals, progress, viewingUser, isLoading, selectedYear, selectedMonth]);

  // Check for and apply any habit toggles performed directly on the Android home screen widget
  useEffect(() => {
    if (Capacitor.isNativePlatform() && user && user.uid && !viewingUser) {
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
  }, [user, viewingUser]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      const backButtonListener = App.addListener('backButton', () => {
        if (customAlert.show) {
          setCustomAlert(prev => ({ ...prev, show: false }));
        } else if (customConfirm.show) {
          customConfirm.resolve(false);
          setCustomConfirm(prev => ({ ...prev, show: false, resolve: null }));
        } else if (isLegalModalOpen) {
          setIsLegalModalOpen(false);
        } else {
          App.minimizeApp();
        }
      });

      return () => {
        backButtonListener.then(l => l.remove());
      };
    }
  }, [customAlert, customConfirm, isLegalModalOpen]);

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
      if (isMenuOpen && !e.target.closest('.menu-dropdown-drawer') && !e.target.closest('.menu-hamburger-btn')) setIsMenuOpen(false);
      if (showNotifications && !e.target.closest('.notification-bell-wrapper') && !e.target.closest('.notifications-dropdown')) setShowNotifications(false);
    };
    document.addEventListener('click', handleGlobalClick);
    return () => document.removeEventListener('click', handleGlobalClick);
  }, [isMenuOpen, showNotifications]);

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
        dob: pData.dob || '',
        profilePic: pData.profilePic || 'https://api.dicebear.com/7.x/bottts/svg?seed=Guest'
      });
      setEditUsername(activeAccountName);
      setEditDob(pData.dob || '');
      setEditProfilePic(pData.profilePic || 'https://api.dicebear.com/7.x/bottts/svg?seed=Guest');
      setSystemAlertLogs([]);
      setDailyTasks(pData.dailyTasks || []);
      setSubscriptionDetails({
        id: '', status: '', planTier: '', activationDate: '', cancelledDate: '', cancelAtCycleEnd: false, paymentProvider: 'razorpay', expiryTime: ''
      });
      
      const guestTrialDate = pData.trialActivationDate || null;
      setTrialActivationDate(guestTrialDate);
      const parsedGuestTrialDate = parseDateSafely(guestTrialDate);
      const now = Date.now();
      const hasActiveTrial = parsedGuestTrialDate && (now - parsedGuestTrialDate.getTime() < 3 * 24 * 60 * 60 * 1000);
      setIsPremium(hasActiveTrial);
      setXp(pData.xp || 0);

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
      if (profileSnap.exists()) {
        // 'estimate' so a just-written serverTimestamp (trial start) isn't read as null
        const pData = profileSnap.data({ serverTimestamps: 'estimate' });
        const activeAccountName = resolveProfileName(pData);

        setUserDataProfile({
          username: activeAccountName,
          dob: pData.dob || '',
          profilePic: pData.profilePic || 'https://api.dicebear.com/7.x/bottts/svg?seed=default'
        });
        setEditUsername(activeAccountName);
        setEditDob(pData.dob || '');
        setEditProfilePic(pData.profilePic || 'https://api.dicebear.com/7.x/bottts/svg?seed=default');
        setSystemAlertLogs(pData.systemAlertLogs || []);
        setAlertsLastSeenAt(pData.alertsLastSeenAt || null);
        setDailyTasks(pData.dailyTasks || []);

        setSubscriptionDetails({
          id: pData.razorpaySubscriptionId || pData.playOrderId || '',
          status: pData.subscriptionStatus || '',
          planTier: pData.premiumPlanTier || '',
          activationDate: pData.premiumActivationDate || '',
          cancelledDate: pData.premiumCancelledDate || '',
          cancelAtCycleEnd: pData.cancelAtCycleEnd || false,
          paymentProvider: pData.paymentProvider || (pData.playPurchaseToken ? 'google_play' : 'razorpay'),
          expiryTime: pData.playExpiryTime || ''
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
        setXp(pData.xp || 0);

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
        if (viewingUser) {
          setGoals([]); setProgress(loadedProgress); setIsMonthLocked(loadedLockState); setReasonNotes(loadedNotes);
          setIsLoading(false);
        } else {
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
  }, [selectedMonth, selectedYear, activeUid, safeUserId, user, viewingUser]);

  useEffect(() => {
    if (!user) return;

    if (isGuest) {
      const heatmapMap = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('guest_planner_data_')) {
          try {
            const data = JSON.parse(localStorage.getItem(key));
            const progressObj = data.progress || {};
            Object.keys(progressObj).forEach(k => {
              if (progressObj[k]) {
                const parts = k.split('-');
                if (parts.length >= 4) {
                  const y = parts[0];
                  const m = String(Number(parts[1]) + 1).padStart(2, '0');
                  const d = String(parts[parts.length - 1]).padStart(2, '0');
                  const dateStr = `${y}-${m}-${d}`;
                  heatmapMap[dateStr] = (heatmapMap[dateStr] || 0) + 1;
                }
              }
            });
          } catch (e) {
            console.error("Failed to parse guest planner data for heatmap:", e);
          }
        }
      }
      setYearlyCompletionData(heatmapMap);
      return;
    }

    const fetchYearlyData = async () => {
      try {
        const plannerDataColRef = collection(db, "users", activeUid, "planner_data");
        const querySnapshot = await getDocs(plannerDataColRef);
        const heatmapMap = {};

        querySnapshot.forEach(docSnap => {
          const docData = docSnap.data();
          const progressObj = docData.progress || {};
          Object.keys(progressObj).forEach(k => {
            if (progressObj[k]) {
              const parts = k.split('-');
              if (parts.length >= 4) {
                const y = parts[0];
                const m = String(Number(parts[1]) + 1).padStart(2, '0');
                const d = String(parts[parts.length - 1]).padStart(2, '0');
                const dateStr = `${y}-${m}-${d}`;
                heatmapMap[dateStr] = (heatmapMap[dateStr] || 0) + 1;
              }
            }
          });
        });

        setYearlyCompletionData(heatmapMap);
      } catch (err) {
        console.error("Failed to fetch yearly planner data for heatmap:", err);
      }
    };

    fetchYearlyData();
  }, [user, activeUid, isGuest, progress]);

  const handleNavigateHome = () => { setViewingUser(null); setShowUserDirectory(false); setCurrentActiveView('matrix'); setIsMenuOpen(false); };
  const handleGoToPreviousMonth = () => { if (selectedMonth === 0) { setSelectedMonth(11); setSelectedYear(prev => prev - 1); } else { setSelectedMonth(prev => prev - 1); } };
  const handleAdvanceToNextMonth = () => { if (selectedMonth === 11) { setSelectedMonth(0); setSelectedYear(prev => prev + 1); } else { setSelectedMonth(prev => prev + 1); } };

  const triggerPremiumBlockGate = (reasonText) => {
    setPaywallReason(reasonText);
    setIsPaywallOpen(true);
    return false;
  };

  // Alert time: sentAt (newer alerts) or the millisecond stamp in the id ("admin-alert-<ms>").
  const getAlertTime = (alertLog) => {
    const fromSentAt = Date.parse(alertLog?.sentAt || '');
    if (!isNaN(fromSentAt)) return fromSentAt;
    const fromId = Number(String(alertLog?.id || '').split('-').pop());
    return Number.isFinite(fromId) ? fromId : 0;
  };
  const lastSeenMs = Date.parse(alertsLastSeenAt || '') || 0;
  const unreadAlertCount = systemAlertLogs.filter(a => getAlertTime(a) > lastSeenMs).length;

  const handleToggleNotifications = () => {
    const opening = !showNotifications;
    setShowNotifications(opening);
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
    const nextXp = Math.max(0, xp + diff);
    setXp(nextXp);

    const currentLevel = calculateLevel(xp);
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

  const handleOpenUserDirectory = async () => {
    setIsMenuOpen(false); setViewingUser(null); setShowUserDirectory(true); setIsLoading(true);
    try {
      const snap = await getDocs(collection(db, "users"));
      const users = []; snap.forEach(d => users.push({ uid: d.id, ...d.data() })); setAllUsersList(users);
    } catch (err) { console.error(err); }
    setIsLoading(false);
  };

  const handleInspectUser = (u) => {
    const targetUid = u.uid || u.user;
    if (!targetUid) {
      console.error("Inspect user failed: no uid/user property found", u);
      return;
    }
    const mappedUserNode = { uid: targetUid, username: resolveProfileName(u), email: u.email, xp: u.xp || 0 };
    setViewingUser(mappedUserNode); setCurrentActiveView('matrix'); setShowUserDirectory(false); setIsMenuOpen(false);
  };



  const handleSaveProfile = async (e) => {
    e.preventDefault(); setProfileSaving(true);
    try {
      if (isGuest) {
        saveGuestProfile({ username: editUsername.trim(), dob: editDob, profilePic: editProfilePic });
        setUserDataProfile({ username: editUsername.trim(), dob: editDob, profilePic: editProfilePic });
        setIsProfileModalOpen(false);
      } else {
        await updateDoc(userProfileRef, { username: editUsername.trim(), dob: editDob, profilePic: editProfilePic });
        setUserDataProfile({ username: editUsername.trim(), dob: editDob, profilePic: editProfilePic }); setIsProfileModalOpen(false);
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
    if (viewingUser || isMonthLocked) return;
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
    const nextXp = Math.max(0, xp + diff);
    setXp(nextXp);

    const currentLevel = calculateLevel(xp);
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
    if (viewingUser || isMonthLocked) return;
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
    const updatedNotes = { ...reasonNotes, [key]: reasonInput.trim() }; setReasonNotes(updatedNotes);
    const updatedProgress = { ...progress, [key]: false }; setProgress(updatedProgress);
    setDoubleClickModal({ show: false, key: '', goalId: '', day: '' });
    await saveToFirebase(goals, updatedProgress, isMonthLocked, updatedNotes);
  };

  const handleAddGoal = async (e) => {
    e.preventDefault(); if (viewingUser || isMonthLocked) return;

    if (!isPremium && goals.length >= 4) {
      triggerPremiumBlockGate("The Free Plan allows up to 4 concurrent custom matrix habits. Upgrade to activate infinite growth.");
      return;
    }

    if (newGoal.trim() !== '') {
      const updatedGoals = [...goals, { id: Date.now().toString(), name: newGoal.trim(), frequencyType: freqType, frequencyValue: Number(freqValue) }];
      setGoals(updatedGoals); setNewGoal(''); setFreqType('daily'); setFreqValue(1); setIsGoalModalOpen(false);
      await saveToFirebase(updatedGoals, progress);
    }
  };

  const handleApplySuggestedHabit = async (suggested) => {
    if (viewingUser || isMonthLocked) return;

    if (!isPremium && goals.length >= 4) {
      triggerPremiumBlockGate("The Free Plan allows up to 4 concurrent custom matrix habits. Upgrade to activate infinite growth.");
      return;
    }

    const habitObjectNode = {
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      name: suggested.name,
      frequencyType: !suggested.freqType ? 'daily' : suggested.freqType,
      frequencyValue: !suggested.freqValue ? 1 : suggested.freqValue
    };

    const updatedGoalsList = [...goals, habitObjectNode];
    setGoals(updatedGoalsList);
    await saveToFirebase(updatedGoalsList, progress);
  };

  const handleDeleteGoal = async (idToDelete) => {
    if (viewingUser || isMonthLocked) return;
    const updatedGoals = goals.filter(g => idToDelete !== g.id); setGoals(updatedGoals); await saveToFirebase(updatedGoals, progress);
  };

  const handleSaveEdit = async (id) => {
    if (viewingUser || isMonthLocked) return;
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

  const handleFreqTypeChange = (type) => {
    setFreqType(type);
    if (type === 'daily') setFreqValue(1); if (type === 'weekly') setFreqValue(5);
    if (type === 'monthly') setFreqValue(20); if (type === 'alternate') setFreqValue(Math.ceil(daysInMonth / 2));
  };

  const handleUnlockMonth = async () => {
    if (viewingUser) return;
    setIsMonthLocked(false);
    await saveToFirebase(goals, progress, false);
  };

  const handleDrop = async (e, dropIndex) => {
    e.preventDefault(); if (draggedGoalIndex === null || draggedGoalIndex === dropIndex || viewingUser || isMonthLocked) return;
    const reorderedGoals = [...goals]; const [draggedItem] = reorderedGoals.splice(draggedGoalIndex, 1); reorderedGoals.splice(dropIndex, 0, draggedItem);
    setGoals(reorderedGoals); setDraggedGoalIndex(null); await saveToFirebase(reorderedGoals, progress);
  };
  const handleDragStart = (e, index) => { if (viewingUser || isMonthLocked) return; setDraggedGoalIndex(index); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", index); };
  const handleDragOver = (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; };

  const propagateGoalsToFutureMonths = async (updatedGoals) => {
    if (viewingUser) return;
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
    if (viewingUser) return;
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
  const executeMobileNativeIAP = async () => {
    if (isGuest || !user?.uid) {
      showAlert("In-App Purchases are only available for registered Cloud accounts. Please sign up to access subscription upgrades!", "Cloud Account Required", "warning");
      return;
    }

    try {
      setIsLoading(true);
      const { isBillingSupported } = await NativePurchases.isBillingSupported();
      if (!isBillingSupported) {
        showAlert("Google Play Billing is not supported or unavailable on this device.", "Billing Unavailable", "error");
        setIsLoading(false);
        return;
      }

      const productId = selectedBillingPeriod === 'monthly' ? 'monthly_premium' : 'yearly_premium';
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
        autoAcknowledgePurchases: true
      });

      await verifyAndActivateGooglePlayPurchase(transaction);
      setIsPaywallOpen(false);
      showAlert("🎉 Premium unlocked successfully via Google Play Billing!", "Purchase Successful", "success");
    } catch (err) {
      const errCode = err?.code || '';
      const errMsg = (err?.message || '').toLowerCase();
      if (errCode === 'USER_CANCELED' || errMsg.includes('cancel')) {
        showAlert("Subscription purchase cancelled.", "Purchase Cancelled", "info");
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

  const executeRazorpayPremiumCheckout = async () => {
    if (Capacitor.isNativePlatform()) {
      await executeMobileNativeIAP();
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
          planTier: selectedBillingPeriod,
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
            planTier: selectedBillingPeriod,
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
        description: `Automated Recurring ${selectedBillingPeriod === 'monthly' ? 'Monthly' : 'Yearly'} Pass Mandate`,
        image: "/logo.png",

        notes: {
          firebase_user_uid: user.uid,
          customer_email: user.email || "unknown_email",
          billing_period: selectedBillingPeriod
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
    if (viewingUser) return;
    setIsMonthLocked(true);
    const particlesArray = Array.from({ length: 120 }).map((_, i) => ({
      id: i, left: Math.random() * 100, delay: Math.random() * 3, size: Math.random() * 8 + 6,
      color: ['#f48c24', '#207585', '#10b981', '#e11d48', '#7c3aed', '#ffeb3b'][Math.floor(Math.random() * 6)]
    }));
    setConfettiParticles(particlesArray);
    setShowCelebrationPopup(true);
    saveToFirebase(goals, progress, true);
  };

  const safeGoals = (goals || []).filter(g => g && g.id);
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
  const chartRemainingColor = isDarkMode ? '#1e293b' : '#f1f5f9';
  const concentricRingBgColor = isDarkMode ? '#111e36' : '#f8fafc';
  const completionData = [{ name: 'Completed', value: totalMonthCompleted, fill: '#207585' }, { name: 'Remaining', value: Math.max(0, totalMonthTarget - totalMonthCompleted), fill: chartRemainingColor }];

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
    return { name: goal.name, checked: goalMonthChecked, target: goalMonthTarget, value: Math.min(goalMonthTarget === 0 ? 0 : Math.round((goalMonthChecked / goalMonthTarget) * 100), 100), fill: GOAL_COLORS[index % GOAL_COLORS.length] };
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
  const currentCompletionData = [{ name: 'Completed', value: totalCurrentCompleted, fill: '#f48c24' }, { name: 'Remaining', value: Math.max(0, totalCurrentTarget - totalCurrentCompleted), fill: chartRemainingColor }];
  let currentStatusText = "Action Required"; let currentStatusClass = "status-text-needs-work";
  if (currentProgressPercentage >= 90) { currentStatusText = "Excellent Pace"; currentStatusClass = "status-text-excellent"; }
  else if (currentProgressPercentage >= 75) { currentStatusText = "On Track"; currentStatusClass = "status-text-good"; }
  else if (currentProgressPercentage >= 50) { currentStatusText = "Behind Target"; currentStatusClass = "status-text-fair"; }

  const todaysChecklistTasks = dailyTasks.filter(t => !t.isCompleted);
  const historicSevenDayCompletedTasks = dailyTasks.filter(t => t.isCompleted);

  const activeXp = viewingUser ? (viewingUser.xp || 0) : xp;
  const progressInfo = getLevelProgressInfo(activeXp);

  const maxOverallStreak = Math.max(0, ...Object.values(goalStreaks));
  const totalMonthChecks = currentMonthCompletedKeys.length;
  const activeGoalsCount = safeGoals.length;

  const badgesList = [
    {
      id: 'streak_starter',
      name: 'Streak Starter',
      description: 'Achieve a habit streak of 5 days or more',
      icon: '🌱',
      color: '#10b981',
      isUnlocked: maxOverallStreak >= 5
    },
    {
      id: 'streak_master',
      name: 'Streak Master',
      description: 'Achieve a habit streak of 15 days or more',
      icon: '🔥',
      color: '#f48c24',
      isUnlocked: maxOverallStreak >= 15
    },
    {
      id: 'consistency_rookie',
      name: 'Consistency Rookie',
      description: 'Complete 10 checklist check-ins in the current month',
      icon: '⭐',
      color: '#3b82f6',
      isUnlocked: totalMonthChecks >= 10
    },
    {
      id: 'habit_warrior',
      name: 'Habit Warrior',
      description: 'Complete 50 checklist check-ins in the current month',
      icon: '⚔️',
      color: '#8b5cf6',
      isUnlocked: totalMonthChecks >= 50
    },
    {
      id: 'consistency_king',
      name: 'Consistency King',
      description: 'Complete 150 checklist check-ins in the current month',
      icon: '👑',
      color: '#e11d48',
      isUnlocked: totalMonthChecks >= 150
    },
    {
      id: 'habit_scholar',
      name: 'Habit Scholar',
      description: 'Have 5 or more active habits configured at once',
      icon: '🎓',
      color: '#06b6d4',
      isUnlocked: activeGoalsCount >= 5
    }
  ];

  if (!user || isLoading) return <LoadingScreen message="Syncing your habits…" />;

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

      {isPaywallOpen && (
        <div 
          className="profile-modal-overlay dynamic-premium-paywall-modal-container" 
          style={{ zIndex: 100000, overflowY: 'auto', padding: '16px', boxSizing: 'border-box' }}
          onClick={() => setIsPaywallOpen(false)}
        >
          <div 
            className="profile-modal-card premium-paywall-visual-card" 
            style={{ 
              maxWidth: '460px', 
              width: '100%',
              padding: windowWidth <= 600 ? '24px 20px' : '28px 28px', 
              minHeight: Capacitor.isNativePlatform() ? '500px' : 'auto',
              maxHeight: '92dvh',
              overflowY: 'auto',
              display: 'flex', 
              flexDirection: 'column', 
              gap: '12px',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button 
              type="button" 
              className="close-modal-x-btn" 
              onClick={() => setIsPaywallOpen(false)}
              style={{
                position: 'absolute',
                top: '12px',
                right: '12px',
                background: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
                border: 'none',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '16px',
                color: isDarkMode ? '#94a3b8' : '#64748b',
                zIndex: 10
              }}
              aria-label="Close"
            >
              ✕
            </button>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', paddingRight: '20px', paddingLeft: '20px' }}>
              <span style={{ fontSize: '22px' }}>👑</span>
              <h2 className="premium-paywall-headline" style={{ fontSize: '19px', margin: 0 }}>Activate Premium</h2>
            </div>
            
            <p className="paywall-triggered-reason-caption" style={{ fontSize: '12.5px', padding: '6px 10px', margin: 0, textAlign: 'center' }}>
              {paywallReason || "Unlock extensive metrics and infinite planning fields."}
            </p>

            <div style={{
              margin: '2px 0',
              padding: '12px 14px',
              backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc',
              border: `1px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}`,
              borderRadius: '8px',
              fontSize: '11.5px',
              color: isDarkMode ? '#cbd5e1' : '#475569',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              textAlign: 'left'
            }}>
              <strong style={{ color: isDarkMode ? '#f8fafc' : '#0f172a', display: 'block', fontSize: '12px' }}>
                🌟 Premium Member Benefits:
              </strong>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>✨ Infinite Habits & Matrix</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>📊 Advanced charts & Trends</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>☁️ Private Cloud Sync</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>✅ Daily Tasks & Checklist</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>🌙 Dark Mode & Themes</div>
                {!Capacitor.isNativePlatform() && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 'bold', color: '#f48c24' }}>📱 Android Mobile App</div>
                )}
              </div>
            </div>

            <div style={{ backgroundColor: 'rgba(16, 185, 129, 0.12)', border: '1px dashed #10b981', borderRadius: '6px', padding: '8px', fontSize: '12px', color: isDarkMode ? '#cbd5e1' : '#334155', fontWeight: '600', textAlign: 'center' }}>
              🔥 Save up to 83% on launch offer!
            </div>

            <div style={{ display: 'flex', gap: '6px', backgroundColor: isDarkMode ? '#0f172a' : '#f1f5f9', padding: '3px', borderRadius: '6px' }}>
              <button
                type="button"
                onClick={() => setSelectedBillingPeriod('monthly')}
                style={{ flex: 1, border: 'none', padding: '6px', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', fontWeight: '700', transition: 'all 0.2s', backgroundColor: selectedBillingPeriod === 'monthly' ? (isDarkMode ? '#207585' : '#ffffff') : 'transparent', color: selectedBillingPeriod === 'monthly' ? (isDarkMode ? '#ffffff' : '#207585') : '#64748b', boxShadow: selectedBillingPeriod === 'monthly' && !isDarkMode ? '0 1px 2px rgba(0,0,0,0.1)' : 'none' }}
              >
                📅 Monthly Pass
              </button>
              <button
                type="button"
                onClick={() => setSelectedBillingPeriod('yearly')}
                style={{ flex: 1, border: 'none', padding: '6px', borderRadius: '4px', cursor: 'pointer', fontSize: '12px', fontWeight: '700', transition: 'all 0.2s', backgroundColor: selectedBillingPeriod === 'yearly' ? (isDarkMode ? '#207585' : '#ffffff') : 'transparent', color: selectedBillingPeriod === 'yearly' ? (isDarkMode ? '#ffffff' : '#207585') : '#64748b', boxShadow: selectedBillingPeriod === 'yearly' && !isDarkMode ? '0 1px 2px rgba(0,0,0,0.1)' : 'none' }}
              >
                🚀 Yearly Pass
              </button>
            </div>

            <div className="paywall-pricing-tier-box" style={{ margin: 0, padding: '10px', textAlign: 'center' }}>
              {selectedBillingPeriod === 'monthly' ? (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginBottom: '2px' }}>
                    <span style={{ fontSize: '13px', color: '#64748b', textDecoration: 'line-through', fontWeight: '600' }}>₹79</span>
                    <span style={{ fontSize: '11px', color: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.15)', padding: '1px 4px', borderRadius: '4px', fontWeight: '700' }}>Save 75%</span>
                  </div>
                  <div className="tier-price-row" style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: '2px' }}>
                    {Capacitor.isNativePlatform() && playPrices.monthly ? (
                      <span className="price-integer" style={{ fontSize: '24px', fontWeight: '800' }}>{playPrices.monthly}</span>
                    ) : (
                      <>
                        <span className="price-symbol" style={{ fontSize: '14px', fontWeight: 'bold' }}>₹</span>
                        <span className="price-integer" style={{ fontSize: '24px', fontWeight: '800' }}>19</span>
                      </>
                    )}
                    <span className="price-frequency" style={{ fontSize: '12px', color: '#64748b' }}>/ month</span>
                  </div>
                </div>
              ) : (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginBottom: '2px' }}>
                    <span style={{ fontSize: '13px', color: '#64748b', textDecoration: 'line-through', fontWeight: '600' }}>₹799</span>
                    <span style={{ fontSize: '11px', color: '#f48c24', backgroundColor: 'rgba(244, 140, 36, 0.15)', padding: '1px 4px', borderRadius: '4px', fontWeight: '700' }}>Save 83%</span>
                  </div>
                  <div className="tier-price-row" style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: '2px' }}>
                    {Capacitor.isNativePlatform() && playPrices.yearly ? (
                      <span className="price-integer" style={{ fontSize: '24px', fontWeight: '800' }}>{playPrices.yearly}</span>
                    ) : (
                      <>
                        <span className="price-symbol" style={{ fontSize: '14px', fontWeight: 'bold' }}>₹</span>
                        <span className="price-integer" style={{ fontSize: '24px', fontWeight: '800' }}>129</span>
                      </>
                    )}
                    <span className="price-frequency" style={{ fontSize: '12px', color: '#64748b' }}>/ year</span>
                  </div>
                </div>
              )}
            </div>

            <div className="modal-action-buttons-wrapper paywall-action-layout" style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
              <button
                type="button"
                className="btn-modal-save primary-paywall-checkout-trigger"
                onClick={executeRazorpayPremiumCheckout}
                disabled={isLoading || restoringPurchases}
                style={{ width: '100%', height: '36px', fontSize: '13px', fontWeight: 'bold', background: '#f48c24', borderColor: '#f48c24', borderRadius: '6px', cursor: (isLoading || restoringPurchases) ? 'not-allowed' : 'pointer', opacity: (isLoading || restoringPurchases) ? 0.7 : 1 }}
              >
                {isLoading ? "⏳ Opening Checkout..." : "🚀 Start Premium Membership"}
              </button>
              {Capacitor.isNativePlatform() && (
                <button
                  type="button"
                  onClick={handleRestorePlayPurchases}
                  disabled={restoringPurchases || isLoading}
                  style={{ width: '100%', border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`, background: 'transparent', color: isDarkMode ? '#cbd5e1' : '#334155', fontSize: '12px', fontWeight: '600', borderRadius: '6px', cursor: (restoringPurchases || isLoading) ? 'not-allowed' : 'pointer', padding: '7px 0', opacity: restoringPurchases ? 0.7 : 1 }}
                >
                  {restoringPurchases ? "⏳ Checking Google Play..." : "🔄 Restore Google Play Purchase"}
                </button>
              )}
              {!trialActivationDate && (
                <button
                  type="button"
                  className="btn-modal-save trial-paywall-checkout-trigger"
                  onClick={handleActivateTrial}
                  style={{ 
                    width: '100%', 
                    height: '36px', 
                    fontSize: '13px', 
                    fontWeight: 'bold', 
                    background: '#10b981', 
                    borderColor: '#10b981', 
                    color: '#ffffff', 
                    borderRadius: '6px', 
                    border: '1px solid #10b981', 
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px'
                  }}
                >
                  🎁 Activate 3-Day Free Trial
                </button>
              )}
              <button
                type="button"
                className="btn-modal-cancel close-paywall-gate-btn"
                onClick={() => setIsPaywallOpen(false)}
                style={{ width: '100%', border: 'none', background: 'transparent', color: '#64748b', fontSize: '11px', cursor: 'pointer', padding: '4px 0' }}
              >
                Continue with Limited Free Account
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="top-navigation-bar">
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
            <div className="header-text-column">
              <h1 className="main-app-title">Monthly Planner</h1>

              {isPremium ? (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setIsSubscriptionModalOpen(true); }}
                  className="premium-inline-badge-text unified-premium-badge"
                  style={{ cursor: 'pointer', border: 'none', display: 'inline-flex', alignItems: 'center', transition: 'transform 0.15s ease' }}
                  onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.05)'}
                  onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
                  title="Click to manage subscription"
                >
                  👑 PREMIUM
                </button>
              ) : (
                <button
                  onClick={(e) => { e.stopPropagation(); triggerPremiumBlockGate("Unlock infinite routines and smart analytics."); }}
                  className="submenu-link-btn highlight-submenu-btn upgrade-cta-topbar-button mobile-nested-upgrade-cta"
                >
                  ⭐ Go Premium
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

            {showNotifications && (
              <div className="notifications-dropdown">
                {systemAlertLogs.slice().reverse().map(alertLog => (
                  <div className="notification-item system-history-log-item" key={alertLog.id}>
                    <p style={{ color: '#475569', fontSize: '12px' }}>{alertLog.text}</p>
                    <span style={{ fontSize: '10px', opacity: 0.5, float: 'right' }}>
                      {alertLog.sentAt
                        ? new Date(alertLog.sentAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                        : alertLog.timestamp}
                    </span>
                  </div>
                ))}

                {systemAlertLogs.length === 0 && (
                  <p className="empty-notification-text">No new notifications</p>
                )}

                {systemAlertLogs.length > 0 && (
                  <button onClick={(e) => { e.stopPropagation(); handleClearSystemAlertLogs(); }} className="btn-clear-notifications-history">
                    Clear History Alerts
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="top-bar-profile-trigger" onClick={() => setIsProfileModalOpen(true)}><img src={userDataProfile.profilePic} alt="User Avatar" className="profile-trigger-avatar" /></div>
        </div>
      </div>

      {!showUserDirectory && (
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
              {viewingUser ? `Viewing: ${viewingUser.username} 🔍` : `Welcome, ${userDataProfile.username} 👋`}
            </h2>
            <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#64748b' }}>
              {viewingUser ? `Inspecting user activity and habits matrix` : `Manage your habits, goals and progress`}
            </p>
          </div>

          <div style={{ 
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
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 'bold' }}>
              <span>Lvl {progressInfo.level}</span>
              <span>{progressInfo.nextXp - progressInfo.currentXp} XP to next level</span>
              <span>Lvl {progressInfo.level + 1}</span>
            </div>
          </div>
        </div>
      )}

       {isMenuOpen && (
        <div className="menu-dropdown-drawer">
          <button onClick={handleNavigateHome} className="menu-nav-link-btn">📊 My Matrix</button>
          <button onClick={() => { setCurrentActiveView('badges'); setIsMenuOpen(false); }} className="menu-nav-link-btn">🏆 My Badges</button>
          {isPremium ? (
            <button
              onClick={() => {
                setIsSubscriptionModalOpen(true);
                setIsMenuOpen(false);
              }}
              className="menu-nav-link-btn"
              style={{ color: '#f48c24', fontWeight: 'bold' }}
            >
              👑 Manage Subscription
            </button>
          ) : (
            <button
              onClick={() => {
                triggerPremiumBlockGate("Unlock infinite routines and smart analytics.");
                setIsMenuOpen(false);
              }}
              className="menu-nav-link-btn"
              style={{ color: '#207585', fontWeight: 'bold' }}
            >
              ⭐ Go Premium
            </button>
          )}

          <button
            onClick={() => {
              if (!isPremium) {
                triggerPremiumBlockGate("Unlocks high-authority Daily Checklists and Rolling Archives.");
              } else {
                setCurrentActiveView('dailyTasks');
                setIsMenuOpen(false);
              }
            }}
            className="menu-nav-link-btn"
            style={{ opacity: !isPremium ? 0.75 : 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}
          >
            <span>✅ Daily Tasks {!isPremium && '🔒'}</span>
            {isPremium && todaysChecklistTasks.length > 0 && (
              <span style={{
                backgroundColor: '#ef4444',
                color: '#ffffff',
                fontSize: '11px',
                fontWeight: 'bold',
                padding: '2px 6px',
                borderRadius: '4px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: '16px'
              }}>
                {todaysChecklistTasks.length}
              </span>
            )}
          </button>

          {userRole === 'admin' && (
            <button onClick={() => { window.location.href = '/admin'; }} className="menu-nav-link-btn admin-link-btn" style={{ background: 'linear-gradient(135deg, #4f46e5, #9333ea)', color: '#fff', fontWeight: 'bold' }}>
              ⚡ Admin Dashboard
            </button>
          )}

          {userRole === 'admin' && (
            <button onClick={handleOpenUserDirectory} className="menu-nav-link-btn admin-link-btn">👥 Other Users</button>
          )}

          <button
            onClick={() => {
              if (!isPremium) {
                triggerPremiumBlockGate("Dark Theme is a Premium Feature. Upgrade to customize your planner appearance and unlock dark mode!");
              } else {
                toggleTheme();
              }
            }}
            className="menu-nav-link-btn theme-toggle-btn"
          >
            {isDarkMode ? '☀️ Light Mode' : '🌙 Dark Mode'} {!isPremium && '🔒'}
          </button>

          {/* Policies and support (moved here from the page footer) */}
          <button
            onClick={() => { setIsLegalModalOpen(true); setIsMenuOpen(false); }}
            className="menu-nav-link-btn"
          >
            📄 Privacy, Terms & Refunds
          </button>
          <a
            href="mailto:karthisethunathan@gmail.com?subject=Monthly%20Planner%20support"
            className="menu-nav-link-btn"
            style={{ display: 'block', textDecoration: 'none', boxSizing: 'border-box' }}
            onClick={() => setIsMenuOpen(false)}
          >
            ✉️ Contact Support
          </a>

          <button
            onClick={() => {
              document.body.classList.remove('dark-theme');
              if (isGuest) {
                onExitGuest();
              } else {
                signOut(auth).catch(err => console.error(err));
              }
            }}
            className="menu-signout-trigger-btn"
          >
            {isGuest ? '🔑 Sign In / Register' : '🚪 Log Out'}
          </button>
        </div>
      )}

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
            <div className="modal-avatar-preview-container"><img src={editProfilePic} alt="User Avatar" className="modal-avatar-big-preview" /></div>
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

      {isGoalModalOpen && (
        <div className="profile-modal-overlay">
          <div className="profile-modal-card" style={{ maxWidth: '520px' }}>
            <div className="profile-modal-header">
              <h3 style={{ color: isDarkMode ? '#f8fafc' : '#0f172a' }}>Add New Goal / Habit</h3>
              <button type="button" className="close-modal-x-btn" onClick={() => setIsGoalModalOpen(false)}>✕</button>
            </div>
            
            <form onSubmit={handleAddGoal} className="profile-modal-form" style={{ marginTop: '16px' }}>
              <div className="modal-input-group">
                <label style={{ color: isDarkMode ? '#cbd5e1' : '#475569' }}>Goal / Habit Name</label>
                <input 
                  type="text" 
                  placeholder="e.g. Morning Gym, Write Code, Read 15 mins..." 
                  value={newGoal} 
                  onChange={(e) => setNewGoal(e.target.value)} 
                  required 
                  autoFocus 
                />
              </div>

              <div className="modal-input-group" style={{ marginTop: '14px' }}>
                <label style={{ color: isDarkMode ? '#cbd5e1' : '#475569' }}>Frequency Type</label>
                <select 
                  value={freqType} 
                  onChange={(e) => handleFreqTypeChange(e.target.value)}
                >
                  <option value="daily">Daily (Every day)</option>
                  <option value="weekly">Weekly (Times per week)</option>
                  <option value="monthly">Monthly (Times per month)</option>
                  <option value="alternate">Alternate Days</option>
                </select>
              </div>

              {freqType !== 'daily' && freqType !== 'alternate' && (
                <div className="modal-input-group" style={{ marginTop: '14px' }}>
                  <label style={{ color: isDarkMode ? '#cbd5e1' : '#475569' }}>
                    {freqType === 'weekly' ? 'Times per week' : 'Times per month'}
                  </label>
                  <input 
                    type="number" 
                    min="1" 
                    max={freqType === 'weekly' ? 7 : 31} 
                    value={freqValue} 
                    onChange={(e) => setFreqValue(Number(e.target.value))} 
                    required 
                  />
                </div>
              )}

              <div style={{ marginTop: '18px', borderTop: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`, paddingTop: '12px' }}>
                <h4 style={{ margin: '0 0 8px 0', fontSize: '13.5px', color: isDarkMode ? '#cbd5e1' : '#475569' }}>💡 Suggested Habits</h4>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', maxHeight: '110px', overflowY: 'auto', paddingRight: '4px' }}>
                  {HABIT_SUGGESTIONS_POOL.map((suggested, idx) => {
                    const isAlreadyAdded = goals.some(g => g.name.toLowerCase().trim() === suggested.name.toLowerCase().trim());
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={isAlreadyAdded}
                        onClick={() => {
                          if (isAlreadyAdded) return;
                          handleApplySuggestedHabit(suggested);
                          setIsGoalModalOpen(false);
                        }}
                        style={{ 
                          fontSize: '11px', 
                          padding: '4px 8px', 
                          borderRadius: '12px', 
                          border: isAlreadyAdded
                            ? `1px dashed ${isDarkMode ? '#334155' : '#cbd5e1'}`
                            : `1px solid ${isDarkMode ? '#475569' : '#cbd5e1'}`, 
                          backgroundColor: isAlreadyAdded
                            ? (isDarkMode ? '#0f172a' : '#f1f5f9')
                            : (isDarkMode ? '#1e293b' : '#f8fafc'), 
                          color: isAlreadyAdded
                            ? (isDarkMode ? '#64748b' : '#94a3b8')
                            : (isDarkMode ? '#cbd5e1' : '#334155'), 
                          cursor: isAlreadyAdded ? 'not-allowed' : 'pointer',
                          opacity: isAlreadyAdded ? 0.6 : 1,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        {isAlreadyAdded && <span>✓ </span>}
                        {suggested.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="modal-action-buttons-wrapper" style={{ display: 'flex', justifyContent: 'space-between', marginTop: '20px' }}>
                <button type="button" className="btn-modal-cancel" onClick={() => setIsGoalModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn-modal-save">Add Goal</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isSubscriptionModalOpen && (
        <div className="profile-modal-overlay" style={{ zIndex: 100000 }}>
          <div className="profile-modal-card" style={{ 
            maxWidth: '650px', 
            width: '90%', 
            padding: '20px 24px', 
            maxHeight: '85vh', 
            overflowY: 'auto', 
            boxSizing: 'border-box' 
          }}>
            <div className="profile-modal-header">
              <h3 style={{ color: isDarkMode ? '#f8fafc' : '#0f172a', display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
                👑 Premium Subscription Pass
              </h3>
              <button type="button" className="close-modal-x-btn" onClick={() => setIsSubscriptionModalOpen(false)}>✕</button>
            </div>

            <div style={{ marginTop: '16px' }}>
              {isTrialUser ? (
                <>
                  <div style={{
                    background: isDarkMode ? '#0f172a' : '#f8fafc',
                    border: `2px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}`,
                    borderRadius: '12px',
                    padding: '16px',
                    marginBottom: '12px'
                  }}>
                    <h4 style={{ margin: '0 0 8px 0', fontSize: '15px', color: '#10b981' }}>🎁 Active 3-Day Trial Details</h4>
                    <div style={{ fontSize: '13.5px', color: isDarkMode ? '#cbd5e1' : '#334155', lineHeight: '1.6' }}>
                      <div>
                        <span style={{ display: 'block', color: '#64748b', fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase' }}>Trial Deadline</span>
                        <strong style={{ color: '#ef4444' }}>
                          {parsedTrialDateForUser ? new Date(parsedTrialDateForUser.getTime() + 3 * 24 * 60 * 60 * 1000).toLocaleString() : ''}
                        </strong>
                      </div>
                      <div style={{ marginTop: '8px', fontSize: '12.5px', color: '#64748b' }}>
                        You are currently enjoying unrestricted Premium features. After the trial period ends, access to custom matrix items and other premium tools will be locked.
                      </div>
                    </div>
                  </div>

                  <div style={{
                    border: `2px solid ${isDarkMode ? '#1e293b' : '#cbd5e1'}`,
                    borderRadius: '12px',
                    padding: '16px',
                    marginBottom: '12px',
                    backgroundColor: isDarkMode ? '#111e36' : '#ffffff'
                  }}>
                    <h4 style={{ margin: '0 0 8px 0', fontSize: '14px', color: isDarkMode ? '#f8fafc' : '#0f172a' }}>Activate Unlimited Premium Pass</h4>
                    <p style={{ fontSize: '12px', color: '#64748b', margin: '0 0 8px 0', lineHeight: '1.4' }}>
                      Upgrade now to maintain seamless access to your workspace and routines.
                    </p>
                    
                    <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', backgroundColor: isDarkMode ? '#0f172a' : '#f1f5f9', padding: '4px', borderRadius: '8px' }}>
                      <button
                        type="button"
                        onClick={() => setSelectedBillingPeriod('monthly')}
                        style={{ flex: 1, border: 'none', padding: '8px', borderRadius: '6px', cursor: 'pointer', fontSize: '12.5px', fontWeight: '700', transition: 'all 0.2s', backgroundColor: selectedBillingPeriod === 'monthly' ? (isDarkMode ? '#207585' : '#ffffff') : 'transparent', color: selectedBillingPeriod === 'monthly' ? (isDarkMode ? '#ffffff' : '#207585') : '#64748b', boxShadow: selectedBillingPeriod === 'monthly' && !isDarkMode ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}
                      >
                        📅 Monthly Pass
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedBillingPeriod('yearly')}
                        style={{ flex: 1, border: 'none', padding: '8px', borderRadius: '6px', cursor: 'pointer', fontSize: '12.5px', fontWeight: '700', transition: 'all 0.2s', backgroundColor: selectedBillingPeriod === 'yearly' ? (isDarkMode ? '#207585' : '#ffffff') : 'transparent', color: selectedBillingPeriod === 'yearly' ? (isDarkMode ? '#ffffff' : '#207585') : '#64748b', boxShadow: selectedBillingPeriod === 'yearly' && !isDarkMode ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}
                      >
                        🚀 Yearly Pass 🔥
                      </button>
                    </div>

                    <div className="paywall-pricing-tier-box" style={{ margin: '0 0 14px 0', padding: '12px', textAlign: 'center', backgroundColor: isDarkMode ? '#1e293b' : '#f8fafc', borderRadius: '8px', border: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}` }}>
                      {selectedBillingPeriod === 'monthly' ? (
                        <div>
                          <span style={{ fontSize: '12px', color: '#64748b', textDecoration: 'line-through' }}>₹79</span>{' '}
                          <span style={{ fontSize: '11px', color: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.15)', padding: '2px 4px', borderRadius: '4px', fontWeight: '700' }}>Save 75%</span>
                          <div style={{ fontSize: '18px', fontWeight: 'bold', color: isDarkMode ? '#ffffff' : '#0f172a', marginTop: '4px' }}>
                            {Capacitor.isNativePlatform() && playPrices.monthly ? playPrices.monthly : '₹19'}{' '}
                            <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 'normal' }}>/ month</span>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <span style={{ fontSize: '12px', color: '#64748b', textDecoration: 'line-through' }}>₹799</span>{' '}
                          <span style={{ fontSize: '11px', color: '#f48c24', backgroundColor: 'rgba(244, 140, 36, 0.15)', padding: '2px 4px', borderRadius: '4px', fontWeight: '700' }}>Save 83%</span>
                          <div style={{ fontSize: '18px', fontWeight: 'bold', color: isDarkMode ? '#ffffff' : '#0f172a', marginTop: '4px' }}>
                            {Capacitor.isNativePlatform() && playPrices.yearly ? playPrices.yearly : '₹129'}{' '}
                            <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 'normal' }}>/ year</span>
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setIsSubscriptionModalOpen(false);
                        executeRazorpayPremiumCheckout();
                      }}
                      style={{
                        background: '#f48c24',
                        color: 'white',
                        border: 'none',
                        padding: '10px 16px',
                        borderRadius: '8px',
                        fontSize: '13px',
                        fontWeight: 'bold',
                        cursor: 'pointer',
                        width: '100%'
                      }}
                    >
                      🚀 Activate Full Premium Membership
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: '12px', marginTop: '16px', borderTop: `1px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}`, paddingTop: '16px' }}>
                    <button 
                      type="button" 
                      className="btn-modal-cancel" 
                      onClick={() => setIsSubscriptionModalOpen(false)}
                      style={{ flex: 1 }}
                    >
                      Close
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div style={{
                    background: isDarkMode ? '#0f172a' : '#f8fafc',
                    border: `2px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}`,
                    borderRadius: '12px',
                    padding: '16px',
                    marginBottom: '12px'
                  }}>
                    <h4 style={{ margin: '0 0 8px 0', fontSize: '15px', color: '#f48c24' }}>Current Plan Details</h4>
                    <div style={{ display: 'grid', gridTemplateColumns: windowWidth <= 600 ? '1fr 1fr' : '1fr 1fr 1fr 1fr', gap: '12px', fontSize: '13.5px' }}>
                      <div>
                        <span style={{ display: 'block', color: '#64748b', fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase' }}>Plan Tier</span>
                        <strong style={{ textTransform: 'capitalize', color: isDarkMode ? '#cbd5e1' : '#334155' }}>
                          {subscriptionDetails.planTier === 'monthly' ? '📅 Monthly Pass' : '🚀 Yearly Pass'}
                        </strong>
                      </div>
                      <div>
                        <span style={{ display: 'block', color: '#64748b', fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase' }}>Status</span>
                        <span style={{ 
                          fontWeight: 'bold', 
                          color: subscriptionDetails.status === 'active' || subscriptionDetails.status === 'authenticated' ? '#10b981' : '#ef4444',
                          textTransform: 'capitalize'
                        }}>
                          {subscriptionDetails.status || 'Active'} {subscriptionDetails.cancelAtCycleEnd && ' (Cancelled)'}
                        </span>
                      </div>
                      <div>
                        <span style={{ display: 'block', color: '#64748b', fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase' }}>Activated On</span>
                        <span style={{ color: isDarkMode ? '#cbd5e1' : '#334155' }}>
                          {formatSubscriptionDate(subscriptionDetails.activationDate)}
                        </span>
                      </div>
                      <div>
                        <span style={{ display: 'block', color: '#64748b', fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase' }}>
                          {subscriptionDetails.paymentProvider === 'google_play' ? 'Google Play Order ID' : 'Auto-Pay ID'}
                        </span>
                        <span style={{ fontFamily: 'monospace', fontSize: '12px', color: isDarkMode ? '#94a3b8' : '#64748b' }}>
                          {subscriptionDetails.id ? `${subscriptionDetails.id.substring(0, 12)}...` : 'N/A'}
                        </span>
                      </div>
                    </div>

                    {subscriptionDetails.cancelAtCycleEnd && (
                      <div style={{
                        marginTop: '14px',
                        backgroundColor: 'rgba(239, 68, 68, 0.08)',
                        border: '1px dashed #ef4444',
                        borderRadius: '8px',
                        padding: '8px 12px',
                        fontSize: '12.5px',
                        color: '#ef4444',
                        fontWeight: '600'
                      }}>
                        ⚠️ Auto-renewal is off. Premium stays fully active until <strong>{getPremiumEndDate()}</strong>, and you won't be charged again.
                        {subscriptionDetails.paymentProvider === 'google_play'
                          ? ' Changed your mind? Resubscribe in Google Play before then to keep Premium without a break.'
                          : ' You can subscribe again once this date has passed.'}
                      </div>
                    )}

                    {subscriptionDetails.cancelAtCycleEnd && subscriptionDetails.paymentProvider === 'google_play' && (
                      <button
                        type="button"
                        onClick={handlePlayResubscribe}
                        style={{
                          marginTop: '12px',
                          width: '100%',
                          background: '#10b981',
                          color: '#ffffff',
                          border: 'none',
                          padding: '10px 16px',
                          borderRadius: '10px',
                          fontSize: '14px',
                          fontWeight: '700',
                          cursor: 'pointer'
                        }}
                      >
                        🔄 Resubscribe in Google Play
                      </button>
                    )}
                  </div>

                  {subscriptionDetails.planTier === 'monthly' && !subscriptionDetails.cancelAtCycleEnd && (
                    <div style={{
                      border: `2px solid ${isDarkMode ? '#1e293b' : '#cbd5e1'}`,
                      borderRadius: '12px',
                      padding: '16px',
                      marginBottom: '12px',
                      backgroundColor: isDarkMode ? '#111e36' : '#ffffff'
                    }}>
                      <h4 style={{ margin: '0 0 4px 0', fontSize: '14px', color: isDarkMode ? '#f8fafc' : '#0f172a' }}>🚀 Save More: Upgrade to Yearly Pass</h4>
                      <p style={{ fontSize: '12px', color: '#64748b', margin: '0 0 8px 0', lineHeight: '1.4' }}>
                        Switch to the Yearly Pass for just <strong>₹129/year</strong> (an 83% discount). You can transition directly via checkout.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setIsSubscriptionModalOpen(false);
                          setSelectedBillingPeriod('yearly');
                          triggerPremiumBlockGate("Transition to the Yearly Pass for maximum benefits.");
                        }}
                        style={{
                          background: '#10b981',
                          color: 'white',
                          border: 'none',
                          padding: '8px 16px',
                          borderRadius: '8px',
                          fontSize: '12.5px',
                          fontWeight: 'bold',
                          cursor: 'pointer',
                          width: '100%'
                        }}
                      >
                        ⚡ Switch to Yearly Pass (Save 83%)
                      </button>
                    </div>
                  )}

                  {!Capacitor.isNativePlatform() && (
                    <div style={{
                      marginBottom: '12px',
                      padding: '12px 16px',
                      borderRadius: '12px',
                      backgroundColor: isDarkMode ? '#0f172a' : '#f0fdf4',
                      border: `2px solid ${isDarkMode ? '#1e293b' : '#bbf7d0'}`,
                      textAlign: 'center',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px'
                    }}>
                      <div style={{ fontSize: '14px', fontWeight: 'bold', color: isDarkMode ? '#f8fafc' : '#166534', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                        📱 Get the Android Mobile App
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#64748b', lineHeight: '1.4' }}>
                        Sync your habits, progress, and daily routine on the go. Download and install our Android app package directly.
                      </div>
                      <a 
                        href="https://github.com/karthisethunathan-lab/my-planner/releases/download/v1.3.0/monthlyplanner.apk" 
                        download="monthlyplanner.apk"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          backgroundColor: '#207585',
                          color: '#ffffff',
                          textDecoration: 'none',
                          padding: '8px 14px',
                          borderRadius: '8px',
                          fontSize: '12.5px',
                          fontWeight: 'bold',
                          marginTop: '4px',
                          cursor: 'pointer',
                          transition: 'background-color 0.2s',
                          boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
                        }}
                        onMouseOver={(e) => e.currentTarget.style.backgroundColor = '#185d6b'}
                        onMouseOut={(e) => e.currentTarget.style.backgroundColor = '#207585'}
                      >
                        📥 Download Mobile APK
                      </a>
                    </div>
                  )}

                  <div style={{ marginBottom: '16px' }}>
                    <h4 style={{ margin: '0 0 6px 0', fontSize: '13px', color: isDarkMode ? '#cbd5e1' : '#475569' }}>💡 Membership Support Desk</h4>
                    <div style={{ fontSize: '12px', color: '#64748b', lineHeight: '1.4', display: 'grid', gridTemplateColumns: windowWidth <= 600 ? '1fr' : '1fr 1fr', gap: '12px' }}>
                      <div>
                        <strong>When will I be charged?</strong>
                        <div style={{ marginTop: '2px', fontSize: '11.5px' }}>
                          {subscriptionDetails.paymentProvider === 'google_play'
                            ? (subscriptionDetails.cancelAtCycleEnd
                              ? 'Never again, unless you resubscribe. Auto-renewal is off.'
                              : 'Google Play renews your plan automatically at the end of each billing period.')
                            : 'Razorpay schedules renewal automatically based on your activation date.'}
                        </div>
                      </div>
                      <div>
                        <strong>How do I get invoices?</strong>
                        <div style={{ marginTop: '2px', fontSize: '11.5px' }}>
                          {subscriptionDetails.paymentProvider === 'google_play'
                            ? 'Google Play emails a receipt to your Google account for every payment. Your order history is in Play Store → Payments & subscriptions.'
                            : `Transaction receipts are sent to your registered email ${user?.email || ''} automatically.`}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', marginTop: '16px', borderTop: `1px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}`, paddingTop: '16px' }}>
                    <button 
                      type="button" 
                      className="btn-modal-cancel" 
                      onClick={() => setIsSubscriptionModalOpen(false)}
                      style={{ flex: 1 }}
                    >
                      Close
                    </button>
                    
                    {!subscriptionDetails.cancelAtCycleEnd && (
                      <button 
                        type="button" 
                        onClick={handleCancelSubscription}
                        disabled={cancellingSubscription}
                        style={{ 
                          flex: 1,
                          backgroundColor: '#ef4444', 
                          color: '#ffffff', 
                          border: 'none', 
                          borderRadius: '10px', 
                          fontSize: '14px', 
                          fontWeight: '700', 
                          cursor: 'pointer' 
                        }}
                      >
                        {cancellingSubscription ? 'Cancelling...' : 'Cancel Subscription'}
                      </button>
                    )}
                  </div>
                </>
              )}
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

      {viewingUser && (
        <div className="admin-inspection-alert-banner">
          <div className="inspection-alert-text">
            <span>⚠️ Viewing Progress For: <strong>{viewingUser.username || viewingUser.name || "Anonymous"}</strong>
              {viewingUser.isPremium && <span className="premium-inline-badge-text">👑 PREMIUM</span>}
            </span>
          </div>
          <button onClick={handleNavigateHome} className="btn-admin-return-directory">← Return to My Workspace</button>
        </div>
      )}

      {showUserDirectory ? (
        <div className="planner-main-card admin-directory-card">
          <div className="directory-card-header"><h2 className="directory-main-title">Registered Users Directory</h2><button onClick={() => setShowUserDirectory(false)} className="btn-close-directory">✕ Close Directory</button></div>
          <p className="directory-subtitle">Select any individual profile node to view their monthly calendar tracker statistics details.</p>
          <div className="admin-directory-table-wrapper">
            <table className="admin-users-data-table">
              <thead><tr><th>Avatar</th><th>Username</th><th>Email Account</th><th>Level / XP</th><th>System Access Authority</th><th>Inspection Actions</th></tr></thead>
              <tbody>
                {allUsersList.map((u) => (
                  <tr className={u.uid === user?.uid ? "highlight-current-admin-row" : ""} key={u.uid}>
                    <td><img src={u.profilePic || 'https://api.dicebear.com/7.x/bottts/svg?seed=default'} alt="User Avatar" className="directory-avatar-thumbnail" /></td>
                    <td>
                      <strong>{resolveProfileName(u)}</strong>
                      {u.isPremium && <span className="premium-inline-badge-text">👑 PREMIUM</span>}
                      {u.uid === user?.uid && " (You)"}
                    </td>
                    <td>{u.email}</td>
                    <td>
                      <span style={{ fontWeight: 'bold', color: '#207585' }}>
                        Lvl {calculateLevel(u.xp)}
                      </span>
                      <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>
                        ({u.xp || 0} XP)
                      </span>
                    </td>
                    <td><span className={`role-badge ${u.role === 'admin' ? 'role-admin' : 'role-user'}`}>{u.role || 'user'}</span></td>
                    <td><button onClick={() => handleInspectUser(u)} className="btn-inspect-user-metrics">🔍 Inspect Activity</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : currentActiveView === 'badges' ? (
        <div className="badges-view-layout-container" style={{ maxWidth: '650px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="planner-main-card daily-tasks-container-panel" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`, paddingBottom: '12px' }}>
              <div>
                <h2 style={{ fontSize: '22px', fontWeight: '800', color: isDarkMode ? '#f8fafc' : '#0f172a', margin: 0 }}>
                  🏆 {viewingUser ? `${viewingUser.username || viewingUser.name}'s Badges` : 'My Achievement Badges'}
                </h2>
                <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0 0' }}>Dynamic consistency indicators and growth achievements</p>
              </div>
              {!(windowWidth <= 768 || Capacitor.isNativePlatform()) && (
                <button onClick={handleNavigateHome} className="submenu-link-btn highlight-submenu-btn" style={{ fontSize: '13px', padding: '6px 12px', background: isDarkMode ? '#1e293b' : '#f1f5f9', borderRadius: '8px' }}>
                  ← Return to Matrix
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginTop: '8px' }}>
              {badgesList.map(badge => {
                return (
                  <div 
                    key={badge.id} 
                    className="badge-card-item" 
                    style={{ 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '16px', 
                      padding: '16px', 
                      borderRadius: '12px', 
                      backgroundColor: isDarkMode ? '#1e293b' : '#f8fafc', 
                      border: badge.isUnlocked 
                        ? `2px solid ${badge.color}` 
                        : `2px dashed ${isDarkMode ? '#334155' : '#e2e8f0'}`,
                      opacity: badge.isUnlocked ? 1 : 0.6,
                      transition: 'transform 0.2s, box-shadow 0.2s',
                      boxShadow: badge.isUnlocked ? `0 4px 12px rgba(0,0,0,0.05)` : 'none'
                    }}
                    onMouseOver={(e) => { if (badge.isUnlocked) { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = `0 6px 16px rgba(0,0,0,0.1)`; } }}
                    onMouseOut={(e) => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = badge.isUnlocked ? `0 4px 12px rgba(0,0,0,0.05)` : 'none'; }}
                  >
                    <div 
                      style={{ 
                        width: '56px', 
                        height: '56px', 
                        borderRadius: '50%', 
                        display: 'flex', 
                        alignItems: 'center', 
                        justifyContent: 'center', 
                        fontSize: '28px', 
                        backgroundColor: badge.isUnlocked ? `${badge.color}20` : (isDarkMode ? '#0f172a' : '#e2e8f0'),
                        color: badge.isUnlocked ? badge.color : '#94a3b8',
                        flexShrink: 0
                      }}
                    >
                      {badge.isUnlocked ? badge.icon : '🔒'}
                    </div>
                    <div style={{ flex: 1, textAlign: 'left' }}>
                      <h4 style={{ margin: '0 0 4px 0', fontSize: '15px', fontWeight: 'bold', color: badge.isUnlocked ? (isDarkMode ? '#f8fafc' : '#0f172a') : '#64748b' }}>
                        {badge.name}
                      </h4>
                      <p style={{ margin: 0, fontSize: '12px', color: '#64748b', lineHeight: '1.4' }}>
                        {badge.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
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
              {!viewingUser && !isMonthLocked && (
                <div className="header-add-goal-container">
                  <button onClick={() => setIsGoalModalOpen(true)} className="primary-add-button single-modal-trigger-btn">
                    ➕ Add Habit
                  </button>
                </div>
              )}
            </div>

            <div className="matrix-topic-container">
              <h2 className="matrix-topic-title">{viewingUser ? `${viewingUser.username || viewingUser.name}'s Matrix:` : "Tracking Matrix:"} {months[selectedMonth]} {selectedYear}</h2>

              {windowWidth <= 768 && (
                <div className="mobile-layout-control-banner">
                  <button
                    type="button"
                    onClick={() => setMobileLayoutMode(mobileLayoutMode === 'matrix' ? 'daily' : 'matrix')}
                    className="submenu-link-btn highlight-submenu-btn mobile-layout-toggle-cta"
                  >
                    {mobileLayoutMode === 'matrix' ? '🔄 Switch to Compact Single Day View' : '📅 View Full Month Calendar Grid'}
                  </button>
                </div>
              )}
            </div>

            {safeGoals.length === 0 ? (
              <div className="empty-metrics-fallback-box">No logged goals available for this timeline.</div>
            ) : (windowWidth > 768 || mobileLayoutMode === 'matrix') ? (
              <div className="horizontal-table-container">
                <table className="planner-data-table">
                  <thead>
                    <tr>
                      <th rowSpan={2} className="sticky-goal-header">Goals & Actions</th>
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
                    {safeGoals.map((goal, index) => {
                      const isLimitLocked = !isPremium && index >= 4;
                      return (
                        <tr
                          key={goal.id}
                          draggable={!viewingUser && !isMonthLocked && !isLimitLocked && editingId !== goal.id}
                          onDragStart={(e) => handleDragStart(e, index)}
                          onDragOver={(e) => handleDragOver(e, index)}
                          onDrop={(e) => handleDrop(e, index)}
                          onDragEnd={handleDrop}
                          style={draggedGoalIndex === index ? { opacity: 0.5, backgroundColor: isDarkMode ? '#1e293b' : '#f1f5f9' } : { transition: 'background-color 0.2s' }}
                        >
                          <td className="sticky-goal-cell">
                            {editingId === goal.id && !viewingUser && !isMonthLocked ? (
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
                                {!viewingUser && !isMonthLocked && !isLimitLocked && (
                                  <span style={{ cursor: 'grab', marginRight: '8px', opacity: 0.4, fontSize: '14px' }}>⋮⋮</span>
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
                                  {!viewingUser && !isMonthLocked && !isLimitLocked && (
                                    <div className="row-action-buttons">
                                      <button onClick={() => { setEditingId(goal.id); setEditingText(goal.name); setEditingFreqType(goal.frequencyType || 'daily'); setEditingFreqValue(goal.frequencyValue || 1); }} className="btn-edit">Edit</button>
                                      <button onClick={() => handleDeleteGoal(goal.id)} className="btn-delete">Del</button>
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
                                  disabled={!!viewingUser || isMonthLocked || isEffectivelyLocked || isLimitLocked || isFuture}
                                />
                                {(isEffectivelyLocked || isLimitLocked || isFuture) && (
                                  <div 
                                    onDoubleClick={() => { 
                                      if (isFuture) return;
                                      if (!viewingUser && !isMonthLocked && !isLimitLocked) setUnlockedBoxes(prev => ({ ...prev, [`${goal.id}-${day}`]: true })); 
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
                  {safeGoals.map((goal, index) => {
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
                      <div className={`mobile-list-card-row ${isChecked ? 'mobile-row-completed' : ''} ${customReason ? 'mobile-row-has-reason' : ''} ${isLimitLocked ? 'mobile-row-limit-locked' : ''}`} key={`mobile-list-item-${goal.id}`}>
                        <div className="mobile-list-left-details">
                          {editingId === goal.id && !viewingUser && !isMonthLocked ? (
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
                                {!viewingUser && !isMonthLocked && !isLimitLocked && (
                                  <div style={{ display: 'inline-flex', gap: '6px', marginLeft: '8px' }}>
                                    <button 
                                      type="button"
                                      onClick={() => { setEditingId(goal.id); setEditingText(goal.name); setEditingFreqType(goal.frequencyType || 'daily'); setEditingFreqValue(goal.frequencyValue || 1); }} 
                                      style={{ 
                                        background: isDarkMode ? '#1e293b' : '#f1f5f9', 
                                        border: `1px solid ${isDarkMode ? '#475569' : '#cbd5e1'}`, 
                                        borderRadius: '6px',
                                        cursor: 'pointer', 
                                        fontSize: '15px', 
                                        padding: '4px 8px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        color: isDarkMode ? '#cbd5e1' : '#334155'
                                      }}
                                      title="Edit Goal"
                                    >
                                      ✏️
                                    </button>
                                    <button 
                                      type="button"
                                      onClick={async () => {
                                        if (await showConfirm(`Are you sure you want to delete "${goal.name}"?`, "Delete Habit")) {
                                          handleDeleteGoal(goal.id);
                                        }
                                      }}
                                      style={{ 
                                        background: isDarkMode ? '#1e293b' : '#f1f5f9', 
                                        border: `1px solid ${isDarkMode ? '#475569' : '#cbd5e1'}`, 
                                        borderRadius: '6px',
                                        cursor: 'pointer', 
                                        fontSize: '15px', 
                                        padding: '4px 8px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        color: isDarkMode ? '#cbd5e1' : '#334155'
                                      }}
                                      title="Delete Goal"
                                    >
                                      🗑️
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
                            disabled={!!viewingUser || isMonthLocked || isEffectivelyLocked || isLimitLocked || isMobileDayFuture}
                            style={{ width: '28px', height: '28px', cursor: (isLimitLocked || isMobileDayFuture) ? 'not-allowed' : 'pointer', accentColor: '#207585', opacity: isMobileDayFuture ? 0.35 : 1 }}
                          />
                          {(isEffectivelyLocked || isLimitLocked || isMobileDayFuture) && (
                            <div 
                              onDoubleClick={() => { 
                                if (isMobileDayFuture) return;
                                if (!viewingUser && !isMonthLocked && !isLimitLocked) setUnlockedBoxes(prev => ({ ...prev, [`${goal.id}-${activeMobileDay}`]: true })); 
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
              <button onClick={handleLockMonthJourney} className="btn-finalize-month-journey" disabled={isMonthLocked || !!viewingUser}>{isMonthLocked ? '🔒 Month Verified' : '🏁 Finish This Month'}</button>
              {isMonthLocked && !viewingUser && (<button onClick={handleUnlockMonth} className="btn-advance-calendar-month btn-matrix-unlock">🔓 Unlock Month</button>)}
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
            <div className="charts-grid-layout">
              <div className="analysis-card split-completion-card full-width-card">
                <div className="completion-left"><h3 className="card-title">Current Progress (Up to Date)</h3><p className="card-subtitle">{selectedYear === today.getFullYear() && selectedMonth === today.getMonth() ? `Prorated habit execution pace from Day 1 through Day ${currentDayCutoff}` : `Historical completion performance log data snapshot parameters`}</p><div className="percentage-chart-box"><ResponsiveContainer width="100%" height={200}><PieChart><Pie data={currentCompletionData} innerRadius={70} outerRadius={90} startAngle={90} endAngle={-270} dataKey="value" stroke="none" cornerRadius={10}>{currentCompletionData.map((entry, index) => <Cell fill={entry.fill} key={`cell-${index}`} />)}</Pie><Tooltip formatter={(val) => [`${Math.round(val)} units`]} /></PieChart></ResponsiveContainer><div className="center-percentage-label"><span className="big-pct">{currentProgressPercentage}%</span></div></div></div>
                <div className="completion-right"><h4 className="results-title">Pace Analysis</h4><div className="big-result-display"><span className={`dynamic-status-text ${currentStatusClass}`}>{currentStatusText}</span></div><div className="rubric-small-text" style={{ textAlign: 'center', width: '100%', maxWidth: 'none' }}><p style={{ justifyContent: 'center', gap: '8px', fontSize: '14px' }}><span>Target: <strong>{totalCurrentTarget}</strong></span> | <span>Achieved: <strong>{totalCurrentCompleted}</strong></span></p></div></div>
              </div>
              <div className="analysis-card full-width-card">
                <h3 className="card-title">Weekly Progress</h3><p className="card-subtitle">Breakdown of completion rates week by week relative to goals</p>
                <div className="weekly-donuts-container">
                  {weeksData.map((week) => {
                    const ringColor = ['#2563eb', '#16a34a', '#d97706', '#e11d48', '#7c3aed'][(week.weekNumber - 1) % 5];
                    return (
                      <div className="weekly-donut-item" key={`donut-week-${week.weekNumber}`}>
                        <h4 className="weekly-donut-title">Week {week.weekNumber} {weeksWithFiveDayStreak.has(week.weekNumber) && '🔥'}</h4>
                        <div className="weekly-donut-chart-box">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart margin={{ top: 5, right: 5, bottom: 5, left: 5 }}>
                              <Pie
                                data={[{ name: 'Completed', value: week.weekCompleted, fill: '#207585' }, { name: 'Remaining', value: Math.max(0, week.weekTotal - week.weekCompleted), fill: chartRemainingColor }]}
                                innerRadius={36}
                                outerRadius={46}
                                startAngle={90}
                                endAngle={-270}
                                dataKey="value"
                                stroke="none"
                                cornerRadius={6}
                              >
                                <Cell fill={ringColor} />
                                <Cell fill={chartRemainingColor} />
                              </Pie>
                              <Tooltip />
                            </PieChart>
                          </ResponsiveContainer>
                          <div className="donut-center-label"><span style={{ color: ringColor }}>{week.weekPct}%</span></div>
                        </div>
                        <span className="weekly-donut-subtext">{week.weekCompleted} / {week.weekTotal} Targets</span>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="analysis-card split-completion-card full-width-card">
                <div className="completion-left"><h3 className="card-title">Overall Completion</h3><p className="card-subtitle">Total month progress against target</p><div className="percentage-chart-box"><ResponsiveContainer width="100%" height={200}><PieChart><Pie data={completionData} innerRadius={70} outerRadius={90} startAngle={90} endAngle={-270} dataKey="value" stroke="none" cornerRadius={10}>{completionData.map((entry, index) => <Cell fill={entry.fill} key={`cell-${index}`} />)}</Pie><Tooltip formatter={(val) => [`${Math.round(val)} units`]} /></PieChart></ResponsiveContainer><div className="center-percentage-label"><div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '2px' }}>{completionPercentage >= 90 && <span className="trophy-cup-chart-icon" style={{ fontSize: '32px' }}>🏆</span>}<span className="big-pct">{completionPercentage}%</span></div></div></div></div>
                <div className="completion-right"><h4 className="results-title">Overall Result</h4><div className="big-result-display"><span className={`dynamic-status-text ${statusClass}`}>{statusText}</span></div><div className="rubric-small-text"><p><span>90% & Above:</span> <span>Excellent</span></p><p><span>75% - 89%:</span> <span>Good</span></p><p><span>50% - 74%:</span> <span>Average</span></p><p><span>Below 50%:</span> <span>Needs Improvement</span></p></div></div>
              </div>
              <div className="analysis-card large-card full-width-card" style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', borderBottom: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`, paddingBottom: '12px', marginBottom: '16px' }}>
                  <div style={{ textAlign: 'left' }}>
                    <h3 className="card-title" style={{ margin: 0 }}>
                      {dashboardVisualView === 'rings' && 'Overall Monthly Progress'}
                      {dashboardVisualView === 'heatmap' && 'Yearly Habits Heatmap'}
                      {dashboardVisualView === 'line' && 'Daily Habit Growth Trend'}
                    </h3>
                    <p className="card-subtitle" style={{ margin: '4px 0 0 0' }}>
                      {dashboardVisualView === 'rings' && 'Habit consistency (Full ring = 100% target met)'}
                      {dashboardVisualView === 'heatmap' && 'GitHub-style 12-month contributions calendar grid'}
                      {dashboardVisualView === 'line' && 'Habit completion timeline metrics for selected month'}
                    </p>
                  </div>

                  <div style={{ display: 'inline-flex', gap: '6px', backgroundColor: isDarkMode ? '#0f172a' : '#f1f5f9', padding: '4px', borderRadius: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setDashboardVisualView('rings')}
                      style={{ border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: '700', backgroundColor: dashboardVisualView === 'rings' ? (isDarkMode ? '#207585' : '#ffffff') : 'transparent', color: dashboardVisualView === 'rings' ? '#ffffff' : '#64748b', transition: 'all 0.2s' }}
                    >
                      📊 Rings
                    </button>
                    <button
                      type="button"
                      onClick={() => setDashboardVisualView('heatmap')}
                      style={{ border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: '700', backgroundColor: dashboardVisualView === 'heatmap' ? (isDarkMode ? '#207585' : '#ffffff') : 'transparent', color: dashboardVisualView === 'heatmap' ? '#ffffff' : '#64748b', transition: 'all 0.2s' }}
                    >
                      📅 Heatmap
                    </button>
                    <button
                      type="button"
                      onClick={() => setDashboardVisualView('line')}
                      style={{ border: 'none', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: '700', backgroundColor: dashboardVisualView === 'line' ? (isDarkMode ? '#207585' : '#ffffff') : 'transparent', color: dashboardVisualView === 'line' ? '#ffffff' : '#64748b', transition: 'all 0.2s' }}
                    >
                      📈 Trend
                    </button>
                  </div>
                </div>

                {dashboardVisualView === 'rings' && (
                  <div className="concentric-rings-layout">
                    <div className="rings-visual-area" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '280px', position: 'relative', width: '100%', minWidth: '280px' }}>
                      <RadialBarChart width={280} height={280} cx={140} cy={140} innerRadius={safeGoals.length > 8 ? "10%" : "25%"} outerRadius="100%" barSize={Math.max(4, Math.min(18, Math.round(18 - (safeGoals.length - 5) * 1.2)))} data={radialData} startAngle={90} endAngle={-270}>
                        <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
                        <RadialBar 
                          minAngle={15} 
                          background={{ fill: concentricRingBgColor }} 
                          clockWise 
                          dataKey="value" 
                          cornerRadius={10} 
                        />
                        <Tooltip 
                          shared={false} 
                          content={({ active, payload }) => {
                            if (active && payload && payload.length) {
                              const data = payload[0].payload;
                              return (
                                <div style={{
                                  backgroundColor: isDarkMode ? '#111e36' : '#ffffff',
                                  border: `1px solid ${isDarkMode ? '#1e293b' : '#cbd5e1'}`,
                                  padding: '8px 12px',
                                  borderRadius: '8px',
                                  boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
                                  color: isDarkMode ? '#f8fafc' : '#0f172a',
                                  fontSize: '13px',
                                  fontFamily: 'Inter, sans-serif'
                                }}>
                                  <div style={{ fontWeight: '700', marginBottom: '4px', color: payload[0].color || (isDarkMode ? '#f8fafc' : '#0f172a') }}>
                                    {data.name}
                                  </div>
                                  <div style={{ fontSize: '12px', opacity: 0.9 }}>
                                    {data.checked} / {data.target} Days Target completed ({data.value}%)
                                  </div>
                                </div>
                              );
                            }
                            return null;
                          }}
                        />
                      </RadialBarChart>
                    </div>
                    <div className="rings-side-legend">{radialData.slice().reverse().map((item, idx) => (<div className="legend-row" key={idx}><span className="legend-indicator" style={{ backgroundColor: item.fill }}></span><div className="legend-info"><span className="legend-name">{item.name}</span><span className="legend-count">{item.checked}/{item.target} Days Target</span></div></div>))}</div>
                  </div>
                )}

                {dashboardVisualView === 'heatmap' && (
                  <HeatmapCalendar data={yearlyCompletionData} isDarkMode={isDarkMode} />
                )}

                {dashboardVisualView === 'line' && (() => {
                  const lineChartData = daysArray.map(day => {
                    let completedCount = 0;
                    safeGoals.forEach(goal => {
                      const key = `${selectedYear}-${selectedMonth}-${goal.id}-${day}`;
                      if (progress[key]) {
                        completedCount++;
                      }
                    });
                    return {
                      day: day,
                      Completions: completedCount
                    };
                  });

                  return (
                    <div style={{ width: '100%', height: 280, marginTop: '8px' }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={lineChartData}
                          margin={{ top: 20, right: 30, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={isDarkMode ? '#1e293b' : '#e2e8f0'} />
                          <XAxis 
                            dataKey="day" 
                            stroke={isDarkMode ? '#94a3b8' : '#64748b'} 
                            fontSize={11}
                            tickLine={false}
                          />
                          <YAxis 
                            stroke={isDarkMode ? '#94a3b8' : '#64748b'} 
                            fontSize={11}
                            allowDecimals={false}
                            tickLine={false}
                            domain={[0, Math.max(1, safeGoals.length)]}
                          />
                          <Tooltip 
                            contentStyle={{ 
                              backgroundColor: isDarkMode ? '#111e36' : '#ffffff', 
                              borderColor: isDarkMode ? '#1e293b' : '#cbd5e1',
                              borderRadius: '8px',
                              color: isDarkMode ? '#f8fafc' : '#0f172a'
                            }} 
                            formatter={(value) => [`${value} completions`, 'Checked Habits']}
                          />
                          <Line 
                            type="monotone" 
                            dataKey="Completions" 
                            stroke="#207585" 
                            strokeWidth={3} 
                            activeDot={{ r: 6 }} 
                            dot={{ r: 4, stroke: '#207585', strokeWidth: 2, fill: isDarkMode ? '#111e36' : '#ffffff' }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  );
                })()}
              </div>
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
          viewingUser={viewingUser}
          onClose={() => setShowMiniWidget(false)}
        />
      )}

      <PrivacyPolicy
        isOpen={isLegalModalOpen}
        onClose={() => setIsLegalModalOpen(false)}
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

      {showCelebrationPopup && (
        <div className="celebration-full-screen-modal-overlay" onClick={() => setShowCelebrationPopup(false)}>
          <div className="confetti-sky-canvas-container" style={{ pointerEvents: 'none' }}>{confettiParticles.map(p => (<div key={p.id} className="confetti-particle-node" style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, backgroundColor: p.color, width: `${p.size}px`, height: `${p.size}px` }} />))}</div>
          <div className="celebration-card-popup-panel" onClick={e => e.stopPropagation()}>
            <span className="celebration-badge-trophy-emblem" style={{ fontSize: '48px', marginBottom: '8px' }}>🏆</span><h2>Month Completed successfully!</h2><p>Excellent execution! You finalized your tracking matrix logs for <strong>{months[selectedMonth]} {selectedYear}</strong> with a progress score of <strong>{completionPercentage}%</strong>.</p>
            <div className="celebration-popup-stats-row"><div className="stat-pop-box"><span className="stat-pop-val">{safeGoals.length}</span><span className="stat-pop-lbl">Habits Tracked</span></div><div className="stat-pop-box"><span className="stat-pop-val" style={{ color: statusClass === 'status-text-excellent' || statusClass === 'status-text-good' ? '#10b981' : '#f48c24' }}>{statusText}</span><span className="stat-pop-lbl">Performance Rank</span></div></div>
            <button onClick={() => setShowCelebrationPopup(false)} className="btn-close-celebration-popup">Return to Workspace</button>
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