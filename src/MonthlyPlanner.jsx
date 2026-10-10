// src/MonthlyPlanner.jsx
import React, { useState, useEffect } from 'react';
import {
  RadialBarChart, RadialBar, PolarAngleAxis,
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
  LineChart, Line, XAxis, YAxis, CartesianGrid
} from 'recharts';
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where, arrayUnion, arrayRemove, onSnapshot } from "firebase/firestore";
import { signOut } from "firebase/auth";
import { db, auth, functions } from "./firebase";
import { httpsCallable } from "firebase/functions";
import './MonthlyPlanner.css';
import PrivacyPolicy from './legal/PrivacyPolicy';
import HeatmapCalendar from './HeatmapCalendar';
import MiniWidget from './MiniWidget';
import { syncHabitsToNativeWidget, checkAndSyncPendingWidgetToggles } from './widgetBridge';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { App } from '@capacitor/app';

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

const WORKOUT_DATABASE = {
  'Chest (Pectorals)': {
    'Upper Chest (Clavicular Head)': [
      'Incline Barbell Bench Press (30° to 45° angle)',
      'Incline Dumbbell Bench Press',
      'Incline Smith Machine Press',
      'Low-to-High Cable Flyes',
      'Incline Dumbbell Flyes',
      'Incline Hammer Strength Press Machine',
      'Reverse-Grip Barbell Bench Press',
      'Deficit Incline Push-ups (Feet elevated)'
    ],
    'Mid & Lower Chest (Sternocostalis Head)': [
      'Flat Barbell Bench Press',
      'Flat Dumbbell Bench Press',
      'Chest Dips (Leaning forward, weighted)',
      'High-to-Low Cable Flyes',
      'Flat Bench Cable Flyes',
      'Decline Barbell Bench Press',
      'Decline Dumbbell Bench Press',
      'Pec-Dec Flye Machine',
      'Seated Machine Chest Press (Horizontal plane)',
      'Floor Press (Barbell or Dumbbell)',
      'Weighted Push-ups'
    ]
  },
  'Back': {
    'Latissimus Dorsi (Width & Lower Back)': [
      'Conventional Deadlifts',
      'Wide-Grip Pull-ups (Bodyweight or Weighted)',
      'Chin-ups (Underhand grip, hits lower lats)',
      'Wide-Grip Lat Pulldowns',
      'Close-Grip / V-Bar Lat Pulldowns',
      'Single-Arm Lat Pulldowns (Cable or Kneeing)',
      'Straight-Arm Cable Pull-overs',
      'Dumbbell Pull-overs',
      'Underhand Grip Lat Pulldowns'
    ],
    'Mid & Upper Back (Thickness - Rhomboids & Teres Major)': [
      'Bent-Over Barbell Rows (Overhand grip)',
      'Pendlay Rows (Strict, off the floor)',
      'One-Arm Dumbbell Rows',
      'Meadows Rows (Landmine setup)',
      'T-Bar Rows (Chest-supported or chest-free)',
      'Seated Cable Rows (Wide, medium, or close V-bar)',
      'Chest-Supported Dumbbell Rows (Incline bench)',
      'Smith Machine Rows',
      'Inverted Rows (Bodyweight/Weighted)'
    ],
    'Lower Back (Erector Spinae)': [
      'Rack Pulls (From just below or above the knee)',
      'Good Mornings (Barbell)',
      'Hyperextensions / Back Extensions (Weighted)',
      'Deficit Deadlifts'
    ]
  },
  'Shoulders (Deltoids)': {
    'Anterior Deltoids (Front Shoulders)': [
      'Overhead Barbell Press (Military Press - Standing or Seated)',
      'Seated Dumbbell Shoulder Press',
      'Arnold Press (Dumbbell rotating press)',
      'Smith Machine Overhead Press',
      'Dumbbell Front Raises (Alternating or simultaneous)',
      'Barbell Front Raises',
      'Cable Front Raises (Using rope or straight bar)'
    ],
    'Lateral Deltoids (Side Shoulders - For Width)': [
      'Standing Dumbbell Lateral Raises',
      'Seated Dumbbell Lateral Raises',
      'Cable Lateral Raises (Behind the back or in front)',
      'Single-Arm Lean-Away Cable Lateral Raises',
      'Machine Lateral Raises',
      'Dumbbell Upright Rows (Wide grip to minimize trap dominance)',
      'Barbell Upright Rows'
    ],
    'Posterior Deltoids (Rear Shoulders)': [
      'Face Pulls (With cable rope, pulling to forehead)',
      'Rear Delt Pec-Dec Flye Machine',
      'Bent-Over Dumbbell Rear Delt Raises',
      'Incline Bench Chest-Supported Rear Delt Flyes',
      'Seated Cable Rear Delt Flyes',
      'Band Pull-Aparts'
    ],
    'Trapezius (Traps)': [
      'Barbell Shrugs (Front or Behind the Back)',
      'Dumbbell Shrugs',
      'Smith Machine Shrugs',
      'Farmer’s Walks / Heavy Carries'
    ]
  },
  'Legs': {
    'Quadriceps (Front of Thighs)': [
      'Barbell Back Squats (High bar for quad emphasis)',
      'Barbell Front Squats',
      'Leg Press (Feet low on the platform)',
      'Hack Squats',
      'Pendulum Squats',
      'Bulgarian Split Squats (Torso upright, quad-focused)',
      'Smith Machine Squats (Feet under hips)',
      'Leg Extensions (Drop sets/Isometric holds)',
      'Walking Lunges (Short stride)',
      'Goblet Squats (Heavy Dumbbell/Kettlebell)',
      'Sissy Squats (Bodyweight or Weighted)'
    ],
    'Hamstrings (Back of Thighs)': [
      'Romanian Deadlifts (RDLs) (Barbell or Dumbbell)',
      'Stiff-Legged Deadlifts',
      'Lying Leg Curls (Machine)',
      'Seated Leg Curls (Machine)',
      'Standing Single-Arm Leg Curls',
      'Glute-Ham Raises (GHR)',
      'Nordic Hamstring Curls',
      'Stability Ball Leg Curls'
    ],
    'Glutes (Buttocks)': [
      'Barbell Hip Thrusts',
      'KAS Glute Bridges',
      'Deficit Reverse Lunges',
      'Bulgarian Split Squats (Leaning forward, glute-focused)',
      'Cable Kickbacks',
      'Abductor Machine (Outer thighs/glute medius)',
      'Sumo Deadlifts'
    ],
    'Calves': [
      'Standing Calf Raises (Machine or Smith Machine)',
      'Seated Calf Raises (Hits the Soleus muscle)',
      'Leg Press Calf Raises',
      'Donkey Calf Raises',
      'Single-Leg Dumbbell Calf Raises (On a step block)'
    ]
  },
  'Arms': {
    'Biceps (Brachii & Brachialis)': [
      'Standing Barbell Curls (Straight bar or EZ-bar)',
      'Incline Dumbbell Curls (Maximum stretch on long head)',
      'Dumbbell Hammer Curls (Hits brachialis & brachioradialis for thickness)',
      'Preacher Curls (EZ-Bar, Dumbbell, or Machine)',
      'Cable Bicep Curls (Straight bar or Rope)',
      'Concentration Curls (Seated, dumbbell against inner thigh)',
      'Spider Curls (Chest-supported on incline bench)',
      'Cross-Body Hammer Curls',
      '21s Curls Routine (7 lower half, 7 upper half, 7 full reps)',
      'Zottman Curls (Rotate wrists at the top)'
    ],
    'Triceps (Lateral, Long, and Medial Heads)': [
      'Close-Grip Barbell Bench Press',
      'Triceps Dips (Parallel bars, body upright)',
      'Weighted Bench Dips',
      'EZ-Bar Skull Crushers (Lying Tricep Extensions)',
      'Incline Dumbbell Skull Crushers',
      'Cable Overhead Tricep Extensions (With rope)',
      'Dumbbell Overhead Tricep Extensions (Single or double arm)',
      'Tricep Pushdowns (Straight Bar, V-Bar, or Rope)',
      'Single-Arm Cable Kickbacks (Without handles for better alignment)',
      'Diamond Push-ups'
    ],
    'Forearms': [
      'Barbell Wrist Curls (Palms up)',
      'Barbell Reverse Wrist Curls (Palms down)',
      'Reverse EZ-Bar Curls',
      'Behind-the-Back Barbell Wrist Curls',
      'Wrist Rollers (Using a weight plate suspended on a cord)'
    ]
  },
  'Core (Abs & Obliques)': {
    'Rectus Abdominis (Six-Pack - Upper & Lower Abs)': [
      'Hanging Leg Raises (Dead hang)',
      'Hanging Knee Raises',
      'Ab Wheel Rollouts',
      'Cable Crunches (Kneeling with rope attachment)',
      'Decline Bench Crunches (Weighted)',
      'Captains Chair Leg/Knee Raises',
      'V-Ups',
      'Reverse Crunches',
      'Weighted RKC Planks'
    ],
    'Obliques (Sides of the Core)': [
      'Cable Woodchoppers (High-to-low or low-to-high)',
      'Hanging Wiper Raises',
      'Weighted Russian Twists',
      'Dumbbell Side Bends',
      'Side Planks with Hip Dips',
      'Pallof Press (Cable or Resistance Band Anti-Rotation)'
    ]
  },
  'Cardio': {
    'High-Intensity Interval Training (HIIT)': [
      'Sprint Intervals',
      'Kettlebell Swings',
      'Burpees',
      'Mountain Climbers',
      'Jump Rope (Double Unders)',
      'Thrusters'
    ],
    'Low-Intensity Steady State (LISS)': [
      'Outdoor Running',
      'Treadmill Jogging',
      'Stationary Cycling',
      'Elliptical Training',
      'Rowing Machine',
      'Stair Climber',
      'Brisk Walking',
      'Swimming (Freestyle/Breaststroke)',
      'Hiking'
    ]
  }
};

const sortMuscleGroups = (muscles) => {
  const order = [
    'Chest (Pectorals)',
    'Back',
    'Shoulders (Deltoids)',
    'Legs',
    'Arms',
    'Core (Abs & Obliques)',
    'Cardio'
  ];
  return [...muscles].sort((a, b) => {
    let idxA = order.indexOf(a);
    let idxB = order.indexOf(b);
    if (idxA === -1) idxA = 999;
    if (idxB === -1) idxB = 999;
    if (idxA !== idxB) {
      return idxA - idxB;
    }
    return a.localeCompare(b);
  });
};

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
      try { pData = JSON.parse(guestProfileStr); } catch (e) {}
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

  const [showFriendsSubMenu, setShowFriendsSubMenu] = useState(false);
  const [isAddFriendModalOpen, setIsAddFriendModalOpen] = useState(false);
  const [friendSearchInput, setFriendSearchInput] = useState('');
  const [friendRequests, setFriendRequests] = useState([]);
  const [friendsList, setFriendsList] = useState([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [confirmFriendModal, setConfirmFriendModal] = useState({ show: false, request: null });
  const [alreadyFriendsUser, setAlreadyFriendsUser] = useState(null);

  const [currentActiveView, setCurrentActiveView] = useState('matrix');
  const [dailyTasks, setDailyTasks] = useState([]);
  const [newDailyTaskInput, setNewDailyTaskInput] = useState('');
  const [editingTaskId, setEditingTaskId] = useState(null);
  const [editingTaskText, setEditingTaskText] = useState('');
  const [systemAlertLogs, setSystemAlertLogs] = useState([]);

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

  // Workout Tracker State
  const [workoutSchedule, setWorkoutSchedule] = useState({});
  const [workoutModal, setWorkoutModal] = useState({
    show: false,
    day: 'Monday',
    selectedMuscles: [],
    selectedWorkouts: {}
  });
  const [expandedWorkoutsDropdown, setExpandedWorkoutsDropdown] = useState(null);
  const [expandedDays, setExpandedDays] = useState({});
  const [workoutHistory, setWorkoutHistory] = useState([]);
  const [cardViewMode, setCardViewMode] = useState({});
  const [cardDatePointer, setCardDatePointer] = useState({});
  const [touchStartVal, setTouchStartVal] = useState(0);
  const [touchEndVal, setTouchEndVal] = useState(0);

  const [isPremium, setIsPremium] = useState(false);
  const [trialActivationDate, setTrialActivationDate] = useState(null);
  const [isTrialExpiredPopupOpen, setIsTrialExpiredPopupOpen] = useState(false);
  const [xp, setXp] = useState(0);
  const [levelUpLevel, setLevelUpLevel] = useState(null);
  const [dashboardVisualView, setDashboardVisualView] = useState('rings');
  const [yearlyCompletionData, setYearlyCompletionData] = useState({});
  const [aiCoachReport, setAiCoachReport] = useState('');
  const [aiCoachLoading, setAiCoachLoading] = useState(false);
  const [aiCoachLoadingStep, setAiCoachLoadingStep] = useState('');
  const [aiLongTermGoal, setAiLongTermGoal] = useState('');
  const [aiSuggestedTasks, setAiSuggestedTasks] = useState([]);
  const [selectedSuggestedTasks, setSelectedSuggestedTasks] = useState([]);
  const [aiGoalReport, setAiGoalReport] = useState('');
  const [aiGoalLoading, setAiGoalLoading] = useState(false);
  const [aiGoalLoadingStep, setAiGoalLoadingStep] = useState('');
  const [isPaywallOpen, setIsPaywallOpen] = useState(false);
  const [paywallReason, setPaywallReason] = useState('');
  const [selectedBillingPeriod, setSelectedBillingPeriod] = useState('monthly');
  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);
  const [subscriptionDetails, setSubscriptionDetails] = useState({ id: '', status: '', planTier: '', activationDate: '', cancelledDate: '', cancelAtCycleEnd: false });
  const [cancellingSubscription, setCancellingSubscription] = useState(false);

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

  // Native Mobile StatusBar & Hardware Back Button Setup
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      const updateStatusBar = async () => {
        try {
          await StatusBar.setStyle({
            style: isDarkMode ? Style.Dark : Style.Light
          });
          await StatusBar.setBackgroundColor({
            color: isDarkMode ? '#0b1329' : '#207585'
          });
        } catch (e) {
          console.warn("StatusBar setup warning:", e);
        }
      };
      updateStatusBar();
    }
  }, [isDarkMode]);

  // Sync habits and progress to native Android home screen widget whenever they change
  useEffect(() => {
    if (Capacitor.isNativePlatform() && !viewingUser) {
      syncHabitsToNativeWidget(user, goals, progress);
    }
  }, [user, goals, progress, viewingUser]);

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

  useEffect(() => {
    if (Capacitor.isNativePlatform() && window.store) {
      const store = window.store;

      store.register({
        id: 'monthly_premium',
        type: store.PAID_SUBSCRIPTION,
      });
      store.register({
        id: 'yearly_premium',
        type: store.PAID_SUBSCRIPTION,
      });

      store.when('subscription').approved(async (p) => {
        try {
          const userProfileRef = doc(db, "users", safeUserId);
          const currentISOString = new Date().toISOString();
          await updateDoc(userProfileRef, {
            isPremium: true,
            subscriptionDetails: {
              id: p.transaction.id || 'iap_native_transaction',
              status: 'active',
              planTier: p.id === 'monthly_premium' ? 'monthly' : 'yearly',
              activationDate: currentISOString,
              cancelAtCycleEnd: false
            }
          });
          p.verify();
        } catch (dbErr) {
          console.error("Firestore update on IAP approval failed:", dbErr);
        }
      });

      store.when('subscription').verified((p) => {
        p.finish();
        setIsLoading(false);
        setIsPaywallOpen(false);
        showAlert("🎉 Premium unlocked successfully via Google Play Billing!", "Purchase Successful", "success");
      });

      store.when('subscription').cancelled((p) => {
        setIsLoading(false);
        showAlert("Subscription purchase cancelled.", "Purchase Cancelled", "info");
      });

      store.error((error) => {
        console.error("Store error:", error);
        setIsLoading(false);
      });

      store.refresh();
    }
  }, [user]);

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
        try { pData = JSON.parse(guestProfileStr); } catch (e) {}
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
      setFriendRequests([]);
      setFriendsList([]);
      setSystemAlertLogs([]);
      setDailyTasks(pData.dailyTasks || []);
      setSubscriptionDetails({
        id: '', status: '', planTier: '', activationDate: '', cancelledDate: '', cancelAtCycleEnd: false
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
      let loadedAiLongTermGoal = '';

      if (guestPlannerStr) {
        try {
          const data = JSON.parse(guestPlannerStr);
          loadedGoals = data.goals || [];
          loadedProgress = data.progress || {};
          loadedNotes = data.reasonNotes || {};
          loadedLockState = data.isLocked || false;
          loadedAiLongTermGoal = data.aiLongTermGoal || '';
          hasDoc = true;
        } catch (e) {}
      }

      if (hasDoc) {
        setGoals(loadedGoals);
        setProgress(loadedProgress);
        setReasonNotes(loadedNotes);
        setIsMonthLocked(loadedLockState);
        setAiLongTermGoal(loadedAiLongTermGoal);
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
        setWorkoutSchedule({});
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
        const pData = profileSnap.data();
        const activeAccountName = resolveProfileName(pData);

        setUserDataProfile({
          username: activeAccountName,
          dob: pData.dob || '',
          profilePic: pData.profilePic || 'https://api.dicebear.com/7.x/bottts/svg?seed=default'
        });
        setEditUsername(activeAccountName);
        setEditDob(pData.dob || '');
        setEditProfilePic(pData.profilePic || 'https://api.dicebear.com/7.x/bottts/svg?seed=default');
        setFriendRequests(pData.friendRequests || []);
        setFriendsList(pData.friends || []);
        setSystemAlertLogs(pData.systemAlertLogs || []);
        setDailyTasks(pData.dailyTasks || []);
        setWorkoutSchedule(pData.workoutTrackerSchedule || {});

        setSubscriptionDetails({
          id: pData.razorpaySubscriptionId || '',
          status: pData.subscriptionStatus || '',
          planTier: pData.premiumPlanTier || '',
          activationDate: pData.premiumActivationDate || '',
          cancelledDate: pData.premiumCancelledDate || '',
          cancelAtCycleEnd: pData.cancelAtCycleEnd || false
        });

        const cloudTrialDate = pData.trialActivationDate || null;
        setTrialActivationDate(cloudTrialDate);
        const parsedCloudTrialDate = parseDateSafely(cloudTrialDate);
        const now = Date.now();
        const hasActiveTrial = parsedCloudTrialDate && (now - parsedCloudTrialDate.getTime() < 3 * 24 * 60 * 60 * 1000);

        if (pData.isPremium === true || hasActiveTrial) {
          setIsPremium(true);
        } else {
          setIsPremium(false);
          if (isDarkModeRef.current) {
            toggleTheme();
          }
        }
        setXp(pData.xp || 0);

        const isTrialExpired = parsedCloudTrialDate && (now - parsedCloudTrialDate.getTime() >= 3 * 24 * 60 * 60 * 1000);
        if (isTrialExpired && pData.isPremium !== true && !hasActiveTrial && !sessionStorage.getItem('trial_expired_popup_shown')) {
          setIsTrialExpiredPopupOpen(true);
          sessionStorage.setItem('trial_expired_popup_shown', 'true');
        }
      } else {
        setTrialActivationDate(null);
        setIsPremium(false);
        setWorkoutSchedule({});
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
      let loadedAiLongTermGoal = '';

      if (matrixSnap.exists()) {
        const data = matrixSnap.data();
        loadedGoals = data.goals || [];
        loadedProgress = data.progress || {};
        loadedNotes = data.reasonNotes || {};
        loadedLockState = data.isLocked || false;
        loadedAiLongTermGoal = data.aiLongTermGoal || '';
      } else {
        documentNeedsInheritance = true;
      }

      if (!documentNeedsInheritance) {
        setGoals(loadedGoals);
        setProgress(loadedProgress);
        setReasonNotes(loadedNotes);
        setIsMonthLocked(loadedLockState);
        setAiLongTermGoal(loadedAiLongTermGoal);
        setIsLoading(false);
      } else {
        if (viewingUser) {
          setGoals([]); setProgress({}); setIsMonthLocked(false); setReasonNotes({});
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
              setProgress({});
              setReasonNotes({});
              setIsMonthLocked(false);

              await setDoc(docRef, {
                goals: cleanInheritedList,
                progress: {},
                reasonNotes: {},
                isLocked: false
              });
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

              await setDoc(docRef, { goals: fallbackDefaults, progress: {}, reasonNotes: {}, isLocked: false });
            }
          } catch (err) {
            console.error("Advanced multi-month structural inheritance processing failure:", err);
          }
          setIsLoading(false);
        }
      }
    });

    const workoutHistoryColRef = collection(db, "users", safeUserId, "workout_history");
    const unsubscribeHistory = onSnapshot(workoutHistoryColRef, (snapshot) => {
      const historyList = [];
      snapshot.forEach(docSnap => {
        historyList.push({ id: docSnap.id, ...docSnap.data() });
      });
      setWorkoutHistory(historyList);
    }, (error) => {
      console.error("Workout history subscription failure:", error);
    });

    return () => { 
      unsubscribeProfile(); 
      unsubscribeMatrix(); 
      unsubscribeHistory(); 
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

  const handleSendFriendRequest = async (e) => {
    e.preventDefault();
    if (!friendSearchInput.trim() || !user) return;

    try {
      const searchTerm = friendSearchInput.trim();
      let q = query(collection(db, "users"), where("email", "==", searchTerm));
      let snap = await getDocs(q);
      if (snap.empty) { q = query(collection(db, "users"), where("username", "==", searchTerm)); snap = await getDocs(q); }

      if (!snap.empty) {
        const targetUser = snap.docs[0];
        const targetData = targetUser.data();
        const targetUsername = resolveProfileName(targetData);

        if (targetUser.id === user.uid) { showAlert("You cannot add yourself."); return; }
        if (friendsList.some(f => (f.uid === targetUser.id || f.user === targetUser.id))) { setAlreadyFriendsUser(targetUsername); return; }

        await updateDoc(doc(db, "users", targetUser.id), {
          friendRequests: arrayUnion({ uid: user.uid, username: userDataProfile.username, email: user.email || 'No Email' })
        });
        showAlert(`Request sent to ${targetUsername}!`);
        setIsAddFriendModalOpen(false); setFriendSearchInput(''); setIsMenuOpen(false);
      } else { showAlert("User not found."); }
    } catch (err) { 
      console.error(err); 
      showAlert("Failed to send friend request: " + (err.message || err));
    }
  };

  const handleConfirmFriendship = async () => {
    const req = confirmFriendModal.request;
    if (!req || !user) return;
    try {
      const parsedFriendName = req.username || req.name || "Santhosh Kumar";
      const updatedFriendObject = { uid: req.uid, user: req.uid, username: parsedFriendName, email: req.email };

      await updateDoc(userProfileRef, {
        friends: arrayUnion(updatedFriendObject),
        friendRequests: arrayRemove(req)
      });

      try {
        await updateDoc(doc(db, "users", req.uid), {
          friends: arrayUnion({ uid: user.uid, user: user.uid, username: userDataProfile.username, email: user.email || 'No Email' }),
          systemAlertLogs: arrayUnion({ id: Date.now().toString(), text: `${userDataProfile.username} accepted your friend request!`, timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })
        });
      } catch (e) { console.warn("Cross-network notification sync handled.", e); }

      setConfirmFriendModal({ show: false, request: null });
    } catch (err) { console.error(err); }
  };

  const handleUnfriendUser = async (targetFriend, event) => {
    event.stopPropagation();
    if (!user || !targetFriend) return;
    const confirmChoice = await showConfirm(`Are you sure you want to remove ${targetFriend.username || "this friend"} from your network tracking?`);
    if (!confirmChoice) return;

    try {
      await updateDoc(userProfileRef, { friends: arrayRemove(targetFriend) });
      try {
        const friendUid = targetFriend.uid || targetFriend.user;
        if (friendUid) {
          const matchingFriendNodeRef = doc(db, "users", friendUid);
          const selfSnapshotObj = friendsList.find(f => (f.uid === user.uid || f.user === user.uid)) || { uid: user.uid, username: userDataProfile.username, email: user.email || 'No Email' };
          const selfSnapshotObj1 = { uid: user.uid, username: userDataProfile.username, email: user.email || 'No Email' };
          const selfSnapshotObj2 = { user: user.uid, username: userDataProfile.username, email: user.email || 'No Email' };
          const selfSnapshotObj3 = { uid: user.uid, user: user.uid, username: userDataProfile.username, email: user.email || 'No Email' };
          await updateDoc(matchingFriendNodeRef, {
            friends: arrayRemove(selfSnapshotObj, selfSnapshotObj1, selfSnapshotObj2, selfSnapshotObj3),
            systemAlertLogs: arrayUnion({
              id: Date.now().toString(),
              text: `${userDataProfile.username} removed you from their friends list.`,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            })
          });
        }
      } catch (innerErr) { console.warn("Remote sync warning.", innerErr); }
      if (viewingUser && (viewingUser.uid === targetFriend.uid || viewingUser.uid === targetFriend.user)) handleNavigateHome();
      showAlert("Friend profile removed successfully.");
    } catch (err) { console.error("Unfriend sync error:", err); }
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
    const friendUid = u.uid || u.user;
    if (!friendUid) {
      console.error("Inspect user failed: no uid/user property found", u);
      return;
    }
    const mappedFriendNode = { uid: friendUid, username: resolveProfileName(u), email: u.email, xp: u.xp || 0 };
    setViewingUser(mappedFriendNode); setCurrentActiveView('matrix'); setShowUserDirectory(false); setIsMenuOpen(false);
  };

  const compressImage = (file, callback) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target.result;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 300;
        const MAX_HEIGHT = 300;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.7);
        callback(compressedDataUrl);
      };
    };
  };

  const handleLocalImageUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 600000) { 
        showAlert("File under 600KB please.", "File Too Large", "warning"); 
        e.target.value = ""; 
        return; 
      }
      compressImage(file, (compressedResult) => {
        setEditProfilePic(compressedResult);
      });
    }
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

  const getLocalDateStringYMD = (dayName) => {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const targetIdx = days.indexOf(dayName);
    if (targetIdx === -1) return '';

    const today = new Date();
    const currentDayIdx = today.getDay(); // 0 is Sunday, 1 is Monday, etc.
    const adjustedCurrentIdx = currentDayIdx === 0 ? 6 : currentDayIdx - 1;

    const diff = targetIdx - adjustedCurrentIdx;
    const targetDate = new Date(today);
    targetDate.setDate(today.getDate() + diff);

    const yyyy = targetDate.getFullYear();
    const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
    const dd = String(targetDate.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const getLocalDateStringForDateNameFromYMD = (ymdStr) => {
    if (!ymdStr) return '';
    const parts = ymdStr.split('-');
    if (parts.length < 3) return '';
    const dateObj = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  const getLocalDateStringForDayName = (dayName) => {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const targetIdx = days.indexOf(dayName);
    if (targetIdx === -1) return '';

    const today = new Date();
    const currentDayIdx = today.getDay(); // 0 is Sunday, 1 is Monday, etc.
    const adjustedCurrentIdx = currentDayIdx === 0 ? 6 : currentDayIdx - 1;

    const diff = targetIdx - adjustedCurrentIdx;
    const targetDate = new Date(today);
    targetDate.setDate(today.getDate() + diff);

    return targetDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  // Auto-expand today's workout day on mount
  useEffect(() => {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const todayName = days[new Date().getDay()];
    setExpandedDays({ [todayName]: true });

    // Initialize card date pointers to current week's dates
    const dates = {};
    const weekDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    weekDays.forEach(d => {
      dates[d] = getLocalDateStringYMD(d);
    });
    setCardDatePointer(dates);
  }, []);

  // Workout Tracker Helper Handlers
  const handleModalDayChange = (newDay) => {
    const existingForDay = workoutSchedule[newDay] || {};
    const muscles = Object.keys(existingForDay);
    const selectedWorkoutsNames = {};
    muscles.forEach(muscle => {
      const list = existingForDay[muscle] || [];
      selectedWorkoutsNames[muscle] = list.map(e => typeof e === 'string' ? e : e.name);
    });

    setWorkoutModal(prev => ({
      ...prev,
      day: newDay,
      selectedMuscles: muscles,
      selectedWorkouts: selectedWorkoutsNames
    }));
    setExpandedWorkoutsDropdown(null);
  };

  const handleOpenWorkoutModal = (day = 'Monday') => {
    const existingForDay = workoutSchedule[day] || {};
    const muscles = Object.keys(existingForDay);
    const selectedWorkoutsNames = {};
    muscles.forEach(muscle => {
      const list = existingForDay[muscle] || [];
      selectedWorkoutsNames[muscle] = list.map(e => typeof e === 'string' ? e : e.name);
    });

    setWorkoutModal({
      show: true,
      day: day,
      selectedMuscles: muscles,
      selectedWorkouts: selectedWorkoutsNames
    });
    setExpandedWorkoutsDropdown(null);
  };

  const handleToggleWorkout = (muscle, exercise, checked) => {
    setWorkoutModal(prev => {
      const prevSelected = prev.selectedWorkouts[muscle] || [];
      let nextSelected;
      if (checked) {
        nextSelected = [...prevSelected, exercise];
      } else {
        nextSelected = prevSelected.filter(ex => ex !== exercise);
      }
      return {
        ...prev,
        selectedWorkouts: {
          ...prev.selectedWorkouts,
          [muscle]: nextSelected
        }
      };
    });
  };

  const handleSaveWorkouts = async () => {
    if (isGuest) return;
    const day = workoutModal.day;
    const dayData = {};
    workoutModal.selectedMuscles.forEach(muscle => {
      const exercises = workoutModal.selectedWorkouts[muscle] || [];
      if (exercises.length > 0) {
        dayData[muscle] = exercises.map(ex => {
          const exName = typeof ex === 'string' ? ex : ex.name;
          const existingList = workoutSchedule[day]?.[muscle] || [];
          const existingEx = existingList.find(e => (typeof e === 'string' ? e : e.name) === exName);
          
          if (existingEx && typeof existingEx === 'object') {
            return existingEx;
          } else {
            return {
              name: exName,
              setsCount: 0,
              sets: []
            };
          }
        });
      }
    });

    try {
      const userProfileRef = doc(db, "users", safeUserId);
      await updateDoc(userProfileRef, {
        [`workoutTrackerSchedule.${day}`]: dayData
      });
      setWorkoutModal(prev => ({ ...prev, show: false }));
    } catch (error) {
      console.error("Error saving workouts:", error);
      showAlert("Failed to save workouts.", "Error", "error");
    }
  };

  const handleClearWorkoutsForDay = async (day) => {
    const confirmed = await showConfirm(`Are you sure you want to clear all workouts for ${day}?`, "Clear Day Workouts");
    if (confirmed) {
      try {
        const userProfileRef = doc(db, "users", safeUserId);
        await updateDoc(userProfileRef, {
          [`workoutTrackerSchedule.${day}`]: {}
        });
      } catch (error) {
        console.error("Error clearing workouts:", error);
        showAlert("Failed to clear workouts.", "Error", "error");
      }
    }
  };

  const saveWorkoutScheduleToFirestore = async (day, dayData) => {
    if (isGuest) return;
    try {
      const userProfileRef = doc(db, "users", safeUserId);
      await updateDoc(userProfileRef, {
        [`workoutTrackerSchedule.${day}`]: dayData
      });
    } catch (error) {
      console.error("Error updating workout logs in Firestore:", error);
    }
  };

  const handleSetCountChange = (day, muscle, exIndex, count) => {
    setWorkoutSchedule(prev => {
      const nextSchedule = { ...prev };
      const dayData = { ...nextSchedule[day] };
      const exercises = [...(dayData[muscle] || [])];
      
      let exObj = exercises[exIndex];
      if (typeof exObj === 'string') {
        exObj = { name: exObj, setsCount: 0, sets: [] };
      } else {
        exObj = { ...exObj };
      }
      
      exObj.setsCount = count;
      const nextSets = [...(exObj.sets || [])];
      if (nextSets.length < count) {
        while (nextSets.length < count) {
          nextSets.push({ weight: '', reps: '' });
        }
      } else if (nextSets.length > count) {
        nextSets.splice(count);
      }
      exObj.sets = nextSets;
      exercises[exIndex] = exObj;
      dayData[muscle] = exercises;
      nextSchedule[day] = dayData;
      
      saveWorkoutScheduleToFirestore(day, dayData);
      return nextSchedule;
    });
  };

  const handleSetLogChange = (day, muscle, exIndex, setIdx, field, value) => {
    setWorkoutSchedule(prev => {
      const nextSchedule = { ...prev };
      const dayData = { ...nextSchedule[day] };
      const exercises = [...(dayData[muscle] || [])];
      
      let exObj = exercises[exIndex];
      if (typeof exObj === 'string') {
        exObj = { name: exObj, setsCount: 0, sets: [] };
      } else {
        exObj = { ...exObj };
      }
      
      const nextSets = [...(exObj.sets || [])];
      nextSets[setIdx] = { ...nextSets[setIdx], [field]: value };
      exObj.sets = nextSets;
      exercises[exIndex] = exObj;
      dayData[muscle] = exercises;
      nextSchedule[day] = dayData;
      
      saveWorkoutScheduleToFirestore(day, dayData);
      return nextSchedule;
    });
  };

  const resolveCardWorkouts = (day, dateStr) => {
    const currentDateStr = dateStr || cardDatePointer[day] || getLocalDateStringYMD(day);
    const sessionLog = workoutHistory.find(h => h.date === currentDateStr);
    
    if (sessionLog && sessionLog.workouts) {
      return sessionLog.workouts;
    }
    
    const scheduledData = workoutSchedule[day] || {};
    const resolvedData = {};
    Object.keys(scheduledData).forEach(muscle => {
      resolvedData[muscle] = (scheduledData[muscle] || []).map(ex => {
        if (typeof ex === 'string') {
          return { name: ex, setsCount: 0, sets: [] };
        }
        return ex;
      });
    });
    return resolvedData;
  };

  const handleWorkoutTabClick = (day, mode) => {
    const currentWeekYMD = getLocalDateStringYMD(day);
    if (mode === 'current') {
      setCardViewMode(prev => ({ ...prev, [day]: 'current' }));
      setCardDatePointer(prev => ({ ...prev, [day]: currentWeekYMD }));
    } else if (mode === 'previous') {
      setCardViewMode(prev => ({ ...prev, [day]: 'previous' }));
      
      const currentPointer = cardDatePointer[day] || currentWeekYMD;
      if (currentPointer === currentWeekYMD) {
        const date = new Date(currentWeekYMD);
        date.setDate(date.getDate() - 7);
        const yMD = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        setCardDatePointer(prev => ({ ...prev, [day]: yMD }));
      }
    }
  };

  const handleNavigateCardDate = (day, direction) => {
    setCardDatePointer(prev => {
      const currentDateStr = prev[day] || getLocalDateStringYMD(day);
      const currentDate = new Date(currentDateStr);
      
      if (direction === 'backward') {
        currentDate.setDate(currentDate.getDate() - 7);
      } else if (direction === 'forward') {
        const maxDateStr = getLocalDateStringYMD(day);
        if (currentDateStr >= maxDateStr) return prev;
        currentDate.setDate(currentDate.getDate() + 7);
      }
      
      const yyyy = currentDate.getFullYear();
      const mm = String(currentDate.getMonth() + 1).padStart(2, '0');
      const dd = String(currentDate.getDate()).padStart(2, '0');
      const nextDateStr = `${yyyy}-${mm}-${dd}`;
      
      const maxDateStr = getLocalDateStringYMD(day);
      setCardViewMode(vMode => ({
        ...vMode,
        [day]: nextDateStr === maxDateStr ? 'current' : 'previous'
      }));
      
      return {
        ...prev,
        [day]: nextDateStr
      };
    });
  };

  const handleCardSetCountChange = async (day, muscle, exIndex, count, targetDateStr) => {
    const currentDateStr = targetDateStr || cardDatePointer[day] || getLocalDateStringYMD(day);
    const dateLabel = getLocalDateStringForDateNameFromYMD(currentDateStr);
    const resolvedWorkouts = resolveCardWorkouts(day, currentDateStr);
    
    const nextWorkouts = {};
    Object.keys(resolvedWorkouts).forEach(m => {
      nextWorkouts[m] = resolvedWorkouts[m].map(ex => ({ ...ex }));
    });
    
    const exercises = nextWorkouts[muscle] || [];
    let exObj = exercises[exIndex];
    if (!exObj) return;
    
    exObj.setsCount = count;
    const nextSets = [...(exObj.sets || [])];
    const isCardio = muscle.toLowerCase() === 'cardio';
    if (nextSets.length < count) {
      while (nextSets.length < count) {
        nextSets.push(isCardio ? { time: '' } : { weight: '', reps: '' });
      }
    } else if (nextSets.length > count) {
      nextSets.splice(count);
    }
    exObj.sets = nextSets;
    exercises[exIndex] = exObj;
    nextWorkouts[muscle] = exercises;

    // Optimistically update local workoutHistory state
    setWorkoutHistory(prev => {
      const idx = prev.findIndex(h => h.date === currentDateStr);
      const updatedItem = {
        id: idx >= 0 ? prev[idx].id : `${currentDateStr}-${day}`,
        date: currentDateStr,
        dateLabel: dateLabel,
        day: day,
        workouts: nextWorkouts,
        loggedAt: new Date().toISOString()
      };
      if (idx >= 0) {
        const nextHistory = [...prev];
        nextHistory[idx] = updatedItem;
        return nextHistory;
      } else {
        return [...prev, updatedItem];
      }
    });
    
    if (isGuest) return;
    try {
      const sessionDocRef = doc(db, "users", safeUserId, "workout_history", currentDateStr);
      await setDoc(sessionDocRef, {
        date: currentDateStr,
        dateLabel: dateLabel,
        day: day,
        workouts: nextWorkouts,
        loggedAt: new Date().toISOString()
      }, { merge: true });
    } catch (error) {
      console.error("Error saving set count to history:", error);
    }
  };

  const handleCardSetLogChange = async (day, muscle, exIndex, setIdx, field, value, targetDateStr) => {
    const currentDateStr = targetDateStr || cardDatePointer[day] || getLocalDateStringYMD(day);
    const dateLabel = getLocalDateStringForDateNameFromYMD(currentDateStr);
    const resolvedWorkouts = resolveCardWorkouts(day, currentDateStr);
    
    const nextWorkouts = {};
    Object.keys(resolvedWorkouts).forEach(m => {
      nextWorkouts[m] = resolvedWorkouts[m].map(ex => ({ ...ex }));
    });
    
    const exercises = nextWorkouts[muscle] || [];
    let exObj = exercises[exIndex];
    if (!exObj) return;
    
    const nextSets = [...(exObj.sets || [])];
    nextSets[setIdx] = { ...nextSets[setIdx], [field]: value };
    exObj.sets = nextSets;
    exercises[exIndex] = exObj;
    nextWorkouts[muscle] = exercises;

    // Optimistically update local workoutHistory state
    setWorkoutHistory(prev => {
      const idx = prev.findIndex(h => h.date === currentDateStr);
      const updatedItem = {
        id: idx >= 0 ? prev[idx].id : `${currentDateStr}-${day}`,
        date: currentDateStr,
        dateLabel: dateLabel,
        day: day,
        workouts: nextWorkouts,
        loggedAt: new Date().toISOString()
      };
      if (idx >= 0) {
        const nextHistory = [...prev];
        nextHistory[idx] = updatedItem;
        return nextHistory;
      } else {
        return [...prev, updatedItem];
      }
    });
    
    if (isGuest) return;
    try {
      const sessionDocRef = doc(db, "users", safeUserId, "workout_history", currentDateStr);
      await setDoc(sessionDocRef, {
        date: currentDateStr,
        dateLabel: dateLabel,
        day: day,
        workouts: nextWorkouts,
        loggedAt: new Date().toISOString()
      }, { merge: true });
    } catch (error) {
      console.error("Error saving set logs to history:", error);
    }
  };

  const handleFinishWorkoutSession = async (day) => {
    const currentDateStr = cardDatePointer[day] || getLocalDateStringYMD(day);
    const dateLabel = getLocalDateStringForDateNameFromYMD(currentDateStr);
    const resolvedWorkouts = resolveCardWorkouts(day, currentDateStr);

    // Optimistically update local workoutHistory state
    setWorkoutHistory(prev => {
      const idx = prev.findIndex(h => h.date === currentDateStr);
      const updatedItem = {
        id: idx >= 0 ? prev[idx].id : `${currentDateStr}-${day}`,
        date: currentDateStr,
        dateLabel: dateLabel,
        day: day,
        workouts: resolvedWorkouts,
        isFinished: true,
        finishedAt: new Date().toISOString()
      };
      if (idx >= 0) {
        const nextHistory = [...prev];
        nextHistory[idx] = updatedItem;
        return nextHistory;
      } else {
        return [...prev, updatedItem];
      }
    });

    showAlert(`Workout session finished and progress saved for ${day} (${dateLabel})!`, "Workout Complete ✅", "success");
    setExpandedDays(prev => ({ ...prev, [day]: false }));

    if (isGuest) return;
    try {
      const sessionDocRef = doc(db, "users", safeUserId, "workout_history", currentDateStr);
      await setDoc(sessionDocRef, {
        date: currentDateStr,
        dateLabel: dateLabel,
        day: day,
        workouts: resolvedWorkouts,
        isFinished: true,
        finishedAt: new Date().toISOString()
      }, { merge: true });
    } catch (error) {
      console.error("Error finalizing workout session:", error);
    }
  };

  const handleUnlockWorkoutSession = async (day, dateStr) => {
    const currentDateStr = dateStr || cardDatePointer[day] || getLocalDateStringYMD(day);
    
    // Optimistically update local workoutHistory state
    setWorkoutHistory(prev => {
      const idx = prev.findIndex(h => h.date === currentDateStr);
      if (idx >= 0) {
        const nextHistory = [...prev];
        nextHistory[idx] = { ...nextHistory[idx], isFinished: false };
        return nextHistory;
      }
      return prev;
    });

    if (isGuest) return;
    try {
      const sessionDocRef = doc(db, "users", safeUserId, "workout_history", currentDateStr);
      await setDoc(sessionDocRef, {
        isFinished: false
      }, { merge: true });
    } catch (error) {
      console.error("Error unlocking workout session:", error);
    }
  };

  const handleTouchStart = (e) => {
    setTouchStartVal(e.targetTouches[0].clientX);
  };

  const handleTouchMove = (e) => {
    setTouchEndVal(e.targetTouches[0].clientX);
  };

  const handleTouchEnd = (day) => {
    if (!expandedDays[day]) return;
    if (!touchStartVal || !touchEndVal) return;
    const diffX = touchStartVal - touchEndVal;
    const threshold = 50;
    if (Math.abs(diffX) > threshold) {
      if (diffX > 0) {
        handleNavigateCardDate(day, 'forward');
      } else {
        handleNavigateCardDate(day, 'backward');
      }
    }
    setTouchStartVal(0);
    setTouchEndVal(0);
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
  const handleDragOver = (e, index) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; };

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
        isLocked: updatedLockState,
        aiLongTermGoal: aiLongTermGoal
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
        isLocked: updatedLockState,
        aiLongTermGoal: aiLongTermGoal
      }, { merge: true });
      await updateDoc(userProfileRef, {
        lastConfiguredGoals: updatedGoals.map(g => ({ id: g.id, name: g.name, frequencyType: g.frequencyType, frequencyValue: g.frequencyValue }))
      });
      await propagateGoalsToFutureMonths(updatedGoals.map(g => ({ id: g.id, name: g.name, frequencyType: g.frequencyType, frequencyValue: g.frequencyValue })));
    } catch (err) { console.error(err); }
  };

  // ==========================================================================
  // ⚡ FIXED RECURRING MANDATE CHECKOUT (REMOVED ONE-TIME AMOUNT FORCING)
  // ==========================================================================
  const executeMobileNativeIAP = async () => {
    if (isGuest) {
      showAlert("In-App Purchases are only available for registered Cloud accounts. Please sign up to access subscription upgrades!", "Cloud Account Required", "warning");
      return;
    }
    if (!window.store) {
      showAlert("In-App Purchase billing system is not ready. Please try again later.", "Billing System Error", "error");
      return;
    }

    try {
      setIsLoading(true);
      const productId = selectedBillingPeriod === 'monthly' ? 'monthly_premium' : 'yearly_premium';
      window.store.order(productId);
    } catch (err) {
      console.error("IAP Checkout failed:", err);
      showAlert("Failed to initialize purchase: " + err.message, "Purchase Error", "error");
      setIsLoading(false);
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

      // 1. Call Firebase Cloud Function (via Hosting Proxy) to create a subscription mandate on Razorpay
      let response = await fetch('/api/createSubscription', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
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
            'Content-Type': 'application/json'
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
        key: "rzp_live_SvDhrKFAB9iwWg", // Your active live production Key ID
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
        handler: async function (response) {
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
          trialActivationDate: activationTimeISO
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

  const generateLocalCoachReport = (habits) => {
    if (!habits || habits.length === 0) {
      return `### 🤖 Coach Summary\nWelcome to your Personal AI Habit Coach! I noticed you don't have any habits configured for this month. \n\n### 💡 Recommendation\nTo begin your growth journey, I suggest adding at least 1 or 2 small habits. Start with something simple like:\n* **⏰ Drink water in the morning** (Every day)\n* **📚 Read 10 pages** (Daily)\n\nOnce you add your habits and begin checking them off, I will be able to analyze your performance and provide customized tips!`;
    }

    let bestHabit = habits[0];
    let worstHabit = habits[0];
    let totalChecks = 0;

    habits.forEach(h => {
      totalChecks += h.checkedCount;
      const hPct = parseFloat(h.completionRate);
      const bestPct = parseFloat(bestHabit.completionRate);
      const worstPct = parseFloat(worstHabit.completionRate);

      if (hPct > bestPct) bestHabit = h;
      if (hPct < worstPct) worstHabit = h;
    });

    const overallPct = habits.length > 0 ? Math.round(habits.reduce((acc, h) => acc + parseFloat(h.completionRate), 0) / habits.length) : 0;

    let coachRating = "";
    let coachFeedback = "";
    if (overallPct >= 80) {
      coachRating = "Elite Performer 🏆";
      coachFeedback = "Your consistency is outstanding! You are demonstrating excellent habit integration. Keep maintaining this level of focus to achieve permanent lifestyle changes.";
    } else if (overallPct >= 50) {
      coachRating = "Steady Progress Builder 📈";
      coachFeedback = "You are doing solid work! You have established a foundation, but there is some variance in your execution. Work on eliminating friction points for your lagging habits.";
    } else {
      coachRating = "Habit Kick-Starter 🌱";
      coachFeedback = "You are in the building phase. It is completely normal to experience friction at the beginning. Focus on showing up, even if it is just a tiny effort, to build the mental pathway.";
    }

    let laggingStrategy = "";
    if (worstHabit.checkedCount === 0) {
      laggingStrategy = `Your habit **${worstHabit.name}** has 0 check-ins this month. This indicates significant friction or a lack of triggers. \n* **Strategy:** Use *Habit Stacking*. Place this habit immediately after a pre-existing anchor routine. For example: *'Right after I brew my morning coffee (anchor), I will do 5 minutes of ${worstHabit.name.replace(/[^\w\s]/g, '').trim()} (new habit)'*.`;
    } else {
      laggingStrategy = `Your habit **${worstHabit.name}** is currently at a ${worstHabit.completionRate} completion rate.\n* **Strategy:** Implement *Time Blocking*. Schedule a fixed, non-negotiable 10-minute window in your calendar specifically for this activity. Reduce the friction by preparing your environment the night before (e.g. setting out your workout clothes, opening the coding editor, or leaving your book on your pillow).`;
    }

    const reportMarkdown = `# 🤖 AI Coach Report: ${months[selectedMonth]} ${selectedYear}\n\n### 📊 Performance Rank: **${coachRating}**\n\n### 1. Coach Summary\n${coachFeedback}\nYour overall habit compliance score for this month is **${overallPct}%** across **${habits.length}** active routines, with a total of **${totalMonthCompleted}** checklist check-ins recorded.\n\n### 2. 💪 Key Strengths\n* **Top Performer:** Your most consistent routine is **${bestHabit.name}** with a **${bestHabit.completionRate}** execution pace!\n* **Best Streak:** Your longest streak for a single habit is **${maxOverallStreak} days**! Maintaining streaks trains your brain to make the routine automatic. Excellent work.\n\n### 3. 📈 Growth Opportunities\n* **Lagging Habit:** The routine requiring attention is **${worstHabit.name}** (currently at **${worstHabit.completionRate}**).\n* **Actionable Advice:**\n  ${laggingStrategy}\n* **Frequency Adjustment:** If this habit feels too heavy, consider reducing the weekly targets (e.g., from Daily to 3 times a week) to build confidence first, then scale up.\n\n### 4. ⚡ Actionable 7-Day Challenge\nI challenge you to complete **${worstHabit.name}** at least **3 times** over the next 7 days. Focus entirely on showing up and starting, even if you only do it for 2 minutes. Once you start, momentum will carry you forward!\n`;
    return reportMarkdown;
  };

  const saveLongTermGoalToDb = async (goalText) => {
    if (viewingUser) return;
    if (isGuest) {
      const storageKey = `guest_planner_data_${selectedYear}_${selectedMonth}`;
      const dataStr = localStorage.getItem(storageKey);
      if (dataStr) {
        try {
          const parsed = JSON.parse(dataStr);
          parsed.aiLongTermGoal = goalText;
          localStorage.setItem(storageKey, JSON.stringify(parsed));
        } catch (e) {}
      } else {
        localStorage.setItem(storageKey, JSON.stringify({
          goals: [],
          progress: {},
          reasonNotes: {},
          isLocked: false,
          aiLongTermGoal: goalText
        }));
      }
      return;
    }
    try {
      await setDoc(docRef, { aiLongTermGoal: goalText }, { merge: true });
    } catch (err) { console.error("Error saving long term goal:", err); }
  };

  const generateLocalSuggestedTasks = (goal) => {
    const lower = (goal || '').toLowerCase();
    const tasks = [];
    if (lower.includes('earn') || lower.includes('money') || lower.includes('monetiz') || lower.includes('sell') || lower.includes('market') || lower.includes('social') || lower.includes('media') || lower.includes('traffic') || lower.includes('ads') || lower.includes('business') || lower.includes('product') || lower.includes('influencer') || lower.includes('video') || lower.includes('sales') || lower.includes('customer') || lower.includes('website') || lower.includes('tiktok') || lower.includes('instagram') || lower.includes('youtube') || lower.includes('promote') || lower.includes('brand')) {
      tasks.push('Create a promotional video for social media');
      tasks.push('Contact 5 influencers for outreach/collaboration');
      tasks.push('Post a tutorial, teaser, or update on social channels');
      tasks.push('Optimize website landing page call-to-action');
      tasks.push('Analyze traffic and visitor conversion metrics');
    } else if (lower.includes('code') || lower.includes('program') || lower.includes('develop') || lower.includes('tech') || lower.includes('learn') || lower.includes('comput')) {
      tasks.push('Write React code for 45 minutes');
      tasks.push('Read 1 programming technical article');
      tasks.push('Push code changes to GitHub repository');
    } else if (lower.includes('run') || lower.includes('marathon') || lower.includes('cardio') || lower.includes('jog')) {
      tasks.push('Run 5K at an easy pace');
      tasks.push('Perform 15 minutes of dynamic stretching');
      tasks.push('Drink 3 liters of water throughout the day');
    } else if (lower.includes('fit') || lower.includes('workout') || lower.includes('gym') || lower.includes('weight') || lower.includes('exercis') || lower.includes('train')) {
      tasks.push('Complete strength training workout session');
      tasks.push('Log all meals and calculate protein intake');
      tasks.push('Get 8 hours of deep restorative sleep');
    } else if (lower.includes('health') || lower.includes('diet') || lower.includes('eat') || lower.includes('water') || lower.includes('nutrit')) {
      tasks.push('Cook and eat a healthy home-prepared meal');
      tasks.push('Drink 8 glasses of pure water');
      tasks.push('Avoid processed snacks and refined sugars');
    } else if (lower.includes('read') || lower.includes('book') || lower.includes('study') || lower.includes('exam') || lower.includes('academic') || lower.includes('class')) {
      tasks.push('Read 20 pages of selected book');
      tasks.push('Complete 1 hour of focused study block');
      tasks.push('Review study notes and flashcards');
    } else if (lower.includes('meditat') || lower.includes('mindful') || lower.includes('mental') || lower.includes('calm') || lower.includes('peace') || lower.includes('breath') || lower.includes('stress')) {
      tasks.push('Practice mindfulness meditation for 10 minutes');
      tasks.push('Write down 3 things you are grateful for');
      tasks.push('Power down all electronic screens 1 hour before bed');
    } else if (lower.includes('job') || lower.includes('career') || lower.includes('interview') || lower.includes('resume') || lower.includes('hired') || lower.includes('apply') || lower.includes('portfolio')) {
      tasks.push('Apply to 3 relevant job openings');
      tasks.push('Update resume or LinkedIn profile details');
      tasks.push('Practice mock interview questions for 30 minutes');
    } else if (lower.includes('write') || lower.includes('paint') || lower.includes('draw') || lower.includes('music') || lower.includes('art') || lower.includes('creative') || lower.includes('novel') || lower.includes('song') || lower.includes('design')) {
      tasks.push('Write 500 words of creative draft content');
      tasks.push('Practice sketching, drawing, or painting for 30 minutes');
      tasks.push('Brainstorm and outline 3 creative project concepts');
    } else if (lower.includes('save') || lower.includes('invest') || lower.includes('finance') || lower.includes('budget') || lower.includes('stock') || lower.includes('expense') || lower.includes('debt')) {
      tasks.push('Log all financial transactions for today');
      tasks.push('Review investment portfolio or savings allocations');
      tasks.push('Research one asset or personal finance strategy');
    } else {
      tasks.push('Work on primary goal for 30 minutes');
      tasks.push('Write down today\'s top 3 priorities');
      tasks.push('Review this week\'s accomplishments and progress');
    }
    return tasks;
  };

  const handleAnalyzeGoal = async () => {
    if (!isPremium) {
      triggerPremiumBlockGate("Unlocks your Personal AI Habit Coach and advanced analytics.");
      return;
    }
    if (!aiLongTermGoal.trim()) {
      showAlert("Please enter a long-term goal first so the AI can analyze it!", "Goal Input Required", "info");
      return;
    }

    setAiGoalLoading(true);
    setAiGoalReport('');
    setAiSuggestedTasks([]);
    setSelectedSuggestedTasks([]);

    const steps = [
      "Deconstructing long-term goal...",
      "Analyzing psychological milestones...",
      "Mapping daily behavioral loops...",
      "Consulting AI cognitive patterns..."
    ];

    for (let idx = 0; idx < steps.length; idx++) {
      setAiGoalLoadingStep(steps[idx]);
      await new Promise(resolve => setTimeout(resolve, 800));
    }

    try {
      const response = await fetch('/api/aiCoach', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          userUid: safeUserId,
          longTermGoal: aiLongTermGoal,
          analysisType: 'goal'
        })
      });

      if (!response.ok) {
        throw new Error(`Server returned status ${response.status}`);
      }

      const data = await response.json();
      if (data && data.report) {
        setAiGoalReport(data.report);
        if (data.suggestedTasks && Array.isArray(data.suggestedTasks)) {
          setAiSuggestedTasks(data.suggestedTasks);
        } else {
          setAiSuggestedTasks([]);
        }
      } else {
        throw new Error("No analysis returned in response.");
      }
    } catch (err) {
      console.warn("Gemini Cloud Function failed or unavailable. Falling back to local analytical engine...", err);
      const localGoalReport = `### 🎯 Goal Alignment Analysis\n\nI have processed your goal: **"${aiLongTermGoal}"**.\n\nTo achieve this long-term aspiration, it is critical to break it down into tiny, low-friction daily actions. Consistent repetition is the key to form permanent neurological pathways.\n\nI have compiled a list of recommended tasks below based on your goal keywords to help get you started. Select the ones you'd like to track in your daily tasks checklist.`;
      setAiGoalReport(localGoalReport);
      const fallbackTasks = generateLocalSuggestedTasks(aiLongTermGoal);
      setAiSuggestedTasks(fallbackTasks);
    } finally {
      setAiGoalLoading(false);
    }
  };

  const handleAnalyzeProgress = async () => {
    if (!isPremium) {
      triggerPremiumBlockGate("Unlocks your Personal AI Habit Coach and advanced analytics.");
      return;
    }

    setAiCoachLoading(true);
    setAiCoachReport('');

    const steps = [
      "Scanning matrix cells...",
      "Calculating streaks & consistency rates...",
      "Analyzing daily checklist pacing...",
      "Generating coach recommendations..."
    ];

    for (let idx = 0; idx < steps.length; idx++) {
      setAiCoachLoadingStep(steps[idx]);
      await new Promise(resolve => setTimeout(resolve, 900));
    }

    const habitsSummary = safeGoals.map(goal => {
      const keyPrefix = `${selectedYear}-${selectedMonth}-${goal.id}-`;
      const checkedDays = daysArray.filter(day => progress[`${keyPrefix}${day}`]).length;
      let targetDays = daysInMonth;
      if (goal.frequencyType === 'weekly') targetDays = Math.round(goal.frequencyValue * (daysInMonth / 7));
      else if (goal.frequencyType === 'monthly') targetDays = goal.frequencyValue;
      else if (goal.frequencyType === 'alternate') targetDays = Math.ceil(daysInMonth / 2);
      
      const pct = targetDays > 0 ? Math.round((checkedDays / targetDays) * 100) : 0;
      return {
        name: goal.name,
        frequency: `${goal.frequencyValue}x / ${goal.frequencyType}`,
        checkedCount: checkedDays,
        completionRate: `${Math.min(100, pct)}%`,
        streak: goalStreaks[goal.id] || 0
      };
    });

    const habitsPayload = {
      month: months[selectedMonth],
      year: selectedYear,
      habits: habitsSummary,
      overallCompletionPercentage: `${completionPercentage}%`,
      totalCheckedUnits: totalMonthCompleted,
      maxStreak: maxOverallStreak
    };

    try {
      const response = await fetch('/api/aiCoach', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          habitsData: habitsPayload,
          userUid: safeUserId,
          longTermGoal: aiLongTermGoal,
          analysisType: 'progress'
        })
      });

      if (!response.ok) {
        throw new Error(`Server returned status ${response.status}`);
      }

      const data = await response.json();
      if (data && data.report) {
        setAiCoachReport(data.report);
      } else {
        throw new Error("No report content in response.");
      }
    } catch (err) {
      console.warn("Gemini Cloud Function failed or unavailable. Falling back to local analytical engine...", err);
      const localReport = generateLocalCoachReport(habitsSummary);
      setAiCoachReport(localReport);
    } finally {
      setAiCoachLoading(false);
    }
  };

  const handleCancelSubscription = async () => {
    if (!subscriptionDetails.id) {
      showAlert("No active subscription ID found on your profile.", "Subscription Info", "info");
      return;
    }
    if (!await showConfirm("Are you sure you want to cancel your Premium subscription? Your Auto-Pay mandate will be deactivated in Razorpay, and your premium access will automatically end after the current billing period concludes.", "Cancel Subscription")) {
      return;
    }

    setCancellingSubscription(true);
    try {
      const response = await fetch("/api/cancelSubscription", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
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

      showAlert("🎉 Your Auto-Pay mandate has been successfully deactivated in Razorpay. Your subscription will terminate at the end of the current billing cycle.", "Subscription Deactivated", "success");
      setIsSubscriptionModalOpen(false);
    } catch (err) {
      console.error("Subscription cancellation failed:", err);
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
    } catch (e) {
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
    } catch (e) {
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
    (Date.now() - parsedTrialDateForUser.getTime() < 3 * 24 * 60 * 60 * 1000) && 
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

  if (!user || isLoading) return <div className="loading-fallback-screen">Authenticating workspace and syncing data...</div>;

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
        <div className="profile-modal-overlay dynamic-premium-paywall-modal-container" style={{ zIndex: 100000 }}>
          <div className="profile-modal-card premium-paywall-visual-card" style={{ maxWidth: '460px', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
              <span style={{ fontSize: '20px' }}>👑</span>
              <h2 className="premium-paywall-headline" style={{ fontSize: '18px', margin: 0 }}>Activate Premium Auto-Pay</h2>
            </div>
            
            <p className="paywall-triggered-reason-caption" style={{ fontSize: '12.5px', padding: '4px 8px', margin: 0, textAlign: 'center' }}>
              {paywallReason || "Unlock extensive metrics and infinite planning fields."}
            </p>

            <div style={{
              margin: '2px 0',
              padding: '10px 12px',
              backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc',
              border: `1px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}`,
              borderRadius: '8px',
              fontSize: '11.5px',
              color: isDarkMode ? '#cbd5e1' : '#475569',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              textAlign: 'left'
            }}>
              <strong style={{ color: isDarkMode ? '#f8fafc' : '#0f172a', display: 'block', fontSize: '12px' }}>
                🌟 Premium Member Benefits:
              </strong>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>✨ Infinite Habits & Matrix</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>📊 Advanced charts & Trends</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>🤖 Personal AI Habit Coach</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>✅ Daily Tasks & Checklist</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>👥 Social Sharing & Friends</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 'bold', color: '#f48c24' }}>📱 Android Mobile App</div>
              </div>
            </div>

            <div style={{ backgroundColor: 'rgba(16, 185, 129, 0.12)', border: '1px dashed #10b981', borderRadius: '6px', padding: '6px', fontSize: '11.5px', color: isDarkMode ? '#cbd5e1' : '#334155', fontWeight: '600', textAlign: 'center' }}>
              🔥 Save up to 75% on launch offer!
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
                    <span className="price-symbol" style={{ fontSize: '14px', fontWeight: 'bold' }}>₹</span>
                    <span className="price-integer" style={{ fontSize: '24px', fontWeight: '800' }}>19</span>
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
                    <span className="price-symbol" style={{ fontSize: '14px', fontWeight: 'bold' }}>₹</span>
                    <span className="price-integer" style={{ fontSize: '24px', fontWeight: '800' }}>129</span>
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
                disabled={isLoading}
                style={{ width: '100%', height: '36px', fontSize: '13px', fontWeight: 'bold', background: '#f48c24', borderColor: '#f48c24', borderRadius: '6px', cursor: isLoading ? 'not-allowed' : 'pointer', opacity: isLoading ? 0.7 : 1 }}
              >
                {isLoading ? "⏳ Opening Checkout..." : "🚀 Start Premium Membership"}
              </button>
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
          <div className="notification-bell-wrapper" onClick={() => setShowNotifications(!showNotifications)}>
            <span className="bell-icon">🔔</span>
            {(friendRequests.length + systemAlertLogs.length) > 0 && (
              <span className="notification-badge">{friendRequests.length + systemAlertLogs.length}</span>
            )}

            {showNotifications && (
              <div className="notifications-dropdown">
                {friendRequests.filter(r => r).map(req => (
                  <div className="notification-item" key={req.uid}>
                    <p><strong>{req.username || req.name || "Santhosh Kumar"}</strong> requested to add you as their friend.</p>
                    <button className="btn-accept-friend" onClick={(e) => { e.stopPropagation(); setConfirmFriendModal({ show: true, request: req }); setShowNotifications(false); }}>Accept</button>
                  </div>
                ))}

                {systemAlertLogs.slice().reverse().map(alertLog => (
                  <div className="notification-item system-history-log-item" key={alertLog.id}>
                    <p style={{ color: '#475569', fontSize: '12px' }}>{alertLog.text}</p>
                    <span style={{ fontSize: '10px', opacity: 0.5, float: 'right' }}>{alertLog.timestamp}</span>
                  </div>
                ))}

                {friendRequests.length === 0 && systemAlertLogs.length === 0 && (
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
              {viewingUser ? `Inspecting friend activity and habits matrix` : `Manage your habits, goals and progress`}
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
          <button onClick={() => { setCurrentActiveView('aiCoach'); setIsMenuOpen(false); }} className="menu-nav-link-btn">🤖 AI Habit Coach</button>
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
                triggerPremiumBlockGate("Social network tracking and sharing requires a Premium upgrade.");
              } else {
                setShowFriendsSubMenu(!showFriendsSubMenu);
              }
            }}
            className="menu-nav-link-btn"
            style={{ display: 'flex', justifyContent: 'space-between', opacity: !isPremium ? 0.75 : 1 }}
          >
            <span>👥 Friends {!isPremium && '🔒'}</span>
            <span>{showFriendsSubMenu ? '▲' : '▼'}</span>
          </button>

          {showFriendsSubMenu && isPremium && (
            <div className="submenu-drawer-container">
              <button onClick={() => { setIsAddFriendModalOpen(true); setIsMenuOpen(false); }} className="submenu-link-btn highlight-submenu-btn">➕ Add Friends</button>
              {friendsList.length === 0 && <p className="empty-submenu-text">No friends added yet.</p>}
              {friendsList.filter(f => f).map(friend => (
                <div className="submenu-friend-row-item" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }} key={friend.uid || friend.user}>
                  <button onClick={() => handleInspectUser(friend)} className="submenu-link-btn" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    👤 {friend.username || friend.name || "Santhosh Kumar"}
                  </button>
                  <button onClick={(e) => handleUnfriendUser(friend, e)} style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: '13px', cursor: 'pointer', padding: '0 8px', fontWeight: 'bold' }}>✕</button>
                </div>
              ))}
            </div>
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
            <button onClick={handleOpenUserDirectory} className="menu-nav-link-btn admin-link-btn">👥 Other Users</button>
          )}

          <button 
            onClick={() => {
              if (!isPremium && userRole !== 'admin') {
                triggerPremiumBlockGate("Workout Tracker is a Premium Feature. Upgrade to plan and track your weekly workouts and gym progress!");
              } else {
                setCurrentActiveView('workoutTracker');
                setIsMenuOpen(false);
              }
            }} 
            className="menu-nav-link-btn"
          >
            🏋️ Workout Tracker {!isPremium && userRole !== 'admin' && '🔒'}
          </button>

          <button
            onClick={() => {
              setShowMiniWidget(prev => !prev);
              setIsMenuOpen(false);
            }}
            className="menu-nav-link-btn"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <span>📌 Habit Widget</span>
            <span style={{
              fontSize: '11px', fontWeight: '700', padding: '2px 6px', borderRadius: '4px',
              backgroundColor: showMiniWidget ? 'rgba(16,185,129,0.15)' : 'transparent',
              color: showMiniWidget ? '#10b981' : '#64748b',
              border: `1px solid ${showMiniWidget ? '#10b981' : 'transparent'}`
            }}>
              {showMiniWidget ? 'ON' : 'OFF'}
            </span>
          </button>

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

      {alreadyFriendsUser && (
        <div className="profile-modal-overlay" style={{ zIndex: 9999 }}>
          <div className="profile-modal-card" style={{ maxWidth: '350px', textAlign: 'center' }}>
            <h3 style={{ marginTop: 0, color: isDarkMode ? '#f8fafc' : '#0f172a' }}>Notice</h3>
            <p style={{ margin: '20px 0', fontSize: '15px', color: isDarkMode ? '#cbd5e1' : '#475569', lineHeight: '1.5' }}>You and <strong>{alreadyFriendsUser}</strong> are already friends!</p>
            <div className="modal-action-buttons-wrapper" style={{ display: 'flex', justifyContent: 'center' }}><button type="button" className="btn-modal-save" style={{ width: '100%' }} onClick={() => { setAlreadyFriendsUser(null); setIsAddFriendModalOpen(false); setFriendSearchInput(''); }}>Okay</button></div>
          </div>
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

      {workoutModal.show && (
        <div className="profile-modal-overlay" style={{ zIndex: 100000 }}>
          <div className="profile-modal-card" style={{ maxWidth: '600px', width: '90%' }}>
            <div className="profile-modal-header">
              <h3 style={{ color: isDarkMode ? '#f8fafc' : '#0f172a', margin: 0 }}>
                🏋️ Add / Edit Workouts
              </h3>
              <button 
                type="button" 
                className="close-modal-x-btn" 
                onClick={() => setWorkoutModal(prev => ({ ...prev, show: false }))}
              >
                ✕
              </button>
            </div>

            <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="modal-input-group">
                <label style={{ display: 'block', marginBottom: '6px', fontWeight: '600', fontSize: '14px', color: isDarkMode ? '#cbd5e1' : '#475569' }}>
                  Select Day of the Week
                </label>
                <select 
                  value={workoutModal.day} 
                  onChange={(e) => handleModalDayChange(e.target.value)}
                  style={{ 
                    width: '100%', 
                    padding: '10px', 
                    borderRadius: '8px', 
                    border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`, 
                    backgroundColor: isDarkMode ? '#0f172a' : '#fff', 
                    color: isDarkMode ? '#f8fafc' : '#0f172a',
                    outline: 'none',
                    fontSize: '14px'
                  }}
                >
                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>

              <div className="modal-input-group">
                <label style={{ display: 'block', marginBottom: '6px', fontWeight: '600', fontSize: '14px', color: isDarkMode ? '#cbd5e1' : '#475569' }}>
                  Select Muscle Groups
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '6px' }}>
                  {Object.keys(WORKOUT_DATABASE).map(muscle => {
                    const isSelected = workoutModal.selectedMuscles.includes(muscle);
                    return (
                      <button
                        key={muscle}
                        type="button"
                        className={`muscle-select-tag ${isSelected ? 'selected' : ''}`}
                        onClick={() => {
                          setWorkoutModal(prev => {
                            let nextMuscles = [...prev.selectedMuscles];
                            let nextWorkouts = { ...prev.selectedWorkouts };
                            if (isSelected) {
                              nextMuscles = nextMuscles.filter(m => m !== muscle);
                              delete nextWorkouts[muscle];
                            } else {
                              nextMuscles.push(muscle);
                              nextWorkouts[muscle] = nextWorkouts[muscle] || [];
                            }
                            return {
                              ...prev,
                              selectedMuscles: nextMuscles,
                              selectedWorkouts: nextWorkouts
                            };
                          });
                        }}
                        style={{
                          padding: '6px 14px',
                          borderRadius: '20px',
                          border: `1px solid ${isSelected ? '#3b82f6' : (isDarkMode ? '#334155' : '#cbd5e1')}`,
                          backgroundColor: isSelected ? 'rgba(59, 130, 246, 0.15)' : (isDarkMode ? '#1e293b' : '#f1f5f9'),
                          color: isSelected ? '#3b82f6' : (isDarkMode ? '#cbd5e1' : '#475569'),
                          cursor: 'pointer',
                          fontWeight: '600',
                          fontSize: '13px',
                          transition: 'all 0.2s',
                          outline: 'none'
                        }}
                      >
                        {muscle}
                      </button>
                    );
                  })}
                </div>
              </div>

              {workoutModal.selectedMuscles.length > 0 && (
                <div className="workout-selections-container" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <label style={{ display: 'block', fontWeight: '600', fontSize: '14px', color: isDarkMode ? '#cbd5e1' : '#475569' }}>
                    Select Exercises for Each Muscle Group
                  </label>
                  
                  {workoutModal.selectedMuscles.map(muscle => {
                    const isExpanded = expandedWorkoutsDropdown === muscle;
                    const selectedCount = (workoutModal.selectedWorkouts[muscle] || []).length;
                    
                    return (
                      <div key={muscle} className="workout-muscle-dropdown-group" style={{ border: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`, borderRadius: '8px', padding: '10px 12px', backgroundColor: isDarkMode ? '#1e293b' : '#f8fafc' }}>
                        <div 
                          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}
                          onClick={() => setExpandedWorkoutsDropdown(isExpanded ? null : muscle)}
                        >
                          <h4 style={{ margin: 0, fontSize: '14px', color: isDarkMode ? '#f8fafc' : '#1e293b', fontWeight: '700' }}>
                            💪 {muscle}
                          </h4>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '11px', color: '#3b82f6', backgroundColor: 'rgba(59, 130, 246, 0.1)', padding: '2px 8px', borderRadius: '10px', fontWeight: '700' }}>
                              {selectedCount} selected
                            </span>
                            <span style={{ fontSize: '11px', color: '#64748b' }}>{isExpanded ? '▲' : '▼'}</span>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="workout-modal-scroll-area" style={{ marginTop: '10px', maxHeight: '220px', overflowY: 'auto', paddingRight: '4px', borderTop: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`, paddingTop: '8px' }}>
                            {Object.keys(WORKOUT_DATABASE[muscle]).map(subcat => (
                              <div key={subcat} style={{ marginBottom: '10px' }}>
                                <h5 style={{ margin: '4px 0 6px 0', fontSize: '12px', color: '#64748b', fontWeight: '600' }}>
                                  {subcat}
                                </h5>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingLeft: '8px' }}>
                                  {WORKOUT_DATABASE[muscle][subcat].map(exercise => {
                                    const isChecked = (workoutModal.selectedWorkouts[muscle] || []).includes(exercise);
                                    return (
                                      <label key={exercise} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', color: isDarkMode ? '#cbd5e1' : '#475569' }}>
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={(e) => {
                                            handleToggleWorkout(muscle, exercise, e.target.checked);
                                          }}
                                        />
                                        <span>{exercise}</span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="modal-action-buttons-wrapper" style={{ display: 'flex', justifyContent: 'space-between', marginTop: '16px' }}>
                <button 
                  type="button" 
                  className="btn-modal-cancel" 
                  onClick={() => setWorkoutModal(prev => ({ ...prev, show: false }))}
                >
                  Cancel
                </button>
                <button 
                  type="button" 
                  className="btn-modal-save" 
                  onClick={handleSaveWorkouts}
                >
                  That's all for {workoutModal.day}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmFriendModal.show && (
        <div className="profile-modal-overlay">
          <div className="profile-modal-card" style={{ maxWidth: '400px', textAlign: 'center' }}>
            <h3 style={{ marginTop: 0, color: isDarkMode ? '#f8fafc' : '#0f172a' }}>Accept Friend Request</h3>
            <p style={{ margin: '20px 0', fontSize: '15px', color: isDarkMode ? '#cbd5e1' : '#475569', lineHeight: '1.5' }}>Grant read-only access to <strong>{confirmFriendModal.request?.username || confirmFriendModal.request?.name || "Santhosh Kumar"}</strong> so they can view your shared progress boards.</p>
            <div className="modal-action-buttons-wrapper" style={{ display: 'flex', justifyContent: 'space-between', marginTop: '24px' }}>
              <button type="button" className="btn-modal-cancel" onClick={() => setConfirmFriendModal({ show: false, request: null })}>Cancel</button>
              <button type="button" className="btn-modal-save" onClick={handleConfirmFriendship}>Confirm</button>
            </div>
          </div>
        </div>
      )}

      {isAddFriendModalOpen && (
        <div className="profile-modal-overlay">
          <div className="profile-modal-card" style={{ maxWidth: '520px' }}>
            <div className="profile-modal-header"><h3 style={{ color: isDarkMode ? '#f8fafc' : '#0f172a' }}>Send Friend Request</h3><button type="button" className="close-modal-x-btn" onClick={() => setIsAddFriendModalOpen(false)}>✕</button></div>
            <form onSubmit={handleSendFriendRequest} className="profile-modal-form">
              <p style={{ fontSize: '13px', color: isDarkMode ? '#cbd5e1' : '#64748b', marginBottom: '16px' }}>Search by exact Email ID or Username.</p>
              <div className="modal-input-group"><input type="text" placeholder="Enter User Name or Email ID..." value={friendSearchInput} onChange={(e) => setFriendSearchInput(e.target.value)} required /></div>
              <div className="modal-action-buttons-wrapper" style={{ display: 'flex', justifyContent: 'space-between', marginTop: '20px' }}>
                <button type="button" className="btn-modal-cancel" onClick={() => setIsAddFriendModalOpen(false)}>Cancel</button><button type="submit" className="btn-modal-save">Send Request</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isProfileModalOpen && (
        <div className="profile-modal-overlay">
          <div className="profile-modal-card">
            <div className="profile-modal-header"><h3>Personal Information</h3><button type="button" className="close-modal-x-btn" onClick={() => setIsProfileModalOpen(false)}>{'\u2715'}</button></div>
            <div className="modal-avatar-preview-container"><img src={editProfilePic} alt="User Avatar" className="modal-avatar-big-preview" /><p className="avatar-tip-caption">Upload your photo from your phone or PC</p></div>
            <form onSubmit={handleSaveProfile} className="profile-modal-form">
              <div className="modal-input-group"><label>User Name</label><input type="text" value={editUsername} onChange={(e) => setEditUsername(e.target.value)} required /></div>
              <div className="modal-input-group"><label>Date of Birth</label><input type="date" value={editDob} onChange={(e) => setEditDob(e.target.value)} required /></div>
              <div className="modal-input-group"><label>Upload Profile Picture</label><input type="file" accept="image/*" onChange={handleLocalImageUpload} className="custom-modal-file-input" /></div>
              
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
                          <div style={{ fontSize: '18px', fontWeight: 'bold', color: isDarkMode ? '#ffffff' : '#0f172a', marginTop: '4px' }}>₹19 <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 'normal' }}>/ month</span></div>
                        </div>
                      ) : (
                        <div>
                          <span style={{ fontSize: '12px', color: '#64748b', textDecoration: 'line-through' }}>₹799</span>{' '}
                          <span style={{ fontSize: '11px', color: '#f48c24', backgroundColor: 'rgba(244, 140, 36, 0.15)', padding: '2px 4px', borderRadius: '4px', fontWeight: '700' }}>Save 83%</span>
                          <div style={{ fontSize: '18px', fontWeight: 'bold', color: isDarkMode ? '#ffffff' : '#0f172a', marginTop: '4px' }}>₹129 <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 'normal' }}>/ year</span></div>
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
                        <span style={{ display: 'block', color: '#64748b', fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase' }}>Auto-Pay ID</span>
                        <span style={{ fontFamily: 'monospace', fontSize: '12px', color: isDarkMode ? '#94a3b8' : '#64748b' }}>
                          {subscriptionDetails.id ? `${subscriptionDetails.id.substring(0, 8)}...` : 'N/A'}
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
                        ⚠️ Auto-renewal is cancelled. Your premium membership access remains fully active until <strong>{getSubscriptionTermDate(subscriptionDetails.activationDate, subscriptionDetails.planTier)}</strong>. Your mandate has been terminated.
                      </div>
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
                        <div style={{ marginTop: '2px', fontSize: '11.5px' }}>Razorpay schedules renewal automatically based on your activation date.</div>
                      </div>
                      <div>
                        <strong>How do I get invoices?</strong>
                        <div style={{ marginTop: '2px', fontSize: '11.5px' }}>Transaction receipts are dispatched to your registered email {user?.email} automatically.</div>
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
      ) : currentActiveView === 'aiCoach' ? (
        <div className="ai-coach-view-layout-container" style={{ maxWidth: '650px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <style>{`
            @keyframes aiPulse {
              0% { transform: scale(1); box-shadow: 0 0 0 0 rgba(32, 117, 133, 0.4); }
              70% { transform: scale(1.08); box-shadow: 0 0 0 10px rgba(32, 117, 133, 0); }
              100% { transform: scale(1); box-shadow: 0 0 0 0 rgba(32, 117, 133, 0); }
            }
          `}</style>
          
          <div className="planner-main-card" style={{ margin: 0, padding: '16px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h2 style={{ fontSize: '22px', fontWeight: '800', color: isDarkMode ? '#f8fafc' : '#0f172a', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  🤖 AI Habit Coach
                </h2>
                <p style={{ fontSize: '13px', color: '#64748b', margin: '4px 0 0 0' }}>Automated goal planning and tracking feedback</p>
              </div>
              {!(windowWidth <= 768 || Capacitor.isNativePlatform()) && (
                <button onClick={handleNavigateHome} className="submenu-link-btn highlight-submenu-btn" style={{ fontSize: '13px', padding: '6px 12px', background: isDarkMode ? '#1e293b' : '#f1f5f9', borderRadius: '8px' }}>
                  ← Return to Matrix
                </button>
              )}
            </div>
          </div>

          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {!isPremium && (
              <div style={{
                position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                backgroundColor: isDarkMode ? 'rgba(17, 30, 54, 0.96)' : 'rgba(255, 255, 255, 0.96)',
                zIndex: 100, borderRadius: '16px',
                display: 'flex', flexDirection: 'column', alignItems: 'center',
                justifyContent: 'center', padding: '32px', textAlign: 'center'
              }}>
                <div style={{
                  backgroundColor: isDarkMode ? '#0f172a' : '#f1f5f9', width: '70px', height: '70px',
                  borderRadius: '50%', display: 'flex', alignItems: 'center',
                  justifyContent: 'center', fontSize: '32px', boxShadow: '0 4px 20px rgba(0,0,0,0.1)',
                  marginBottom: '16px', color: '#207585'
                }}>
                  🤖
                </div>
                <h3 style={{ color: isDarkMode ? '#f8fafc' : '#0f172a', fontSize: '22px', fontWeight: '800', margin: '0 0 8px 0' }}>
                  Unlock Your Personal AI Habit Coach
                </h3>
                <p style={{ color: '#64748b', fontSize: '14px', maxWidth: '440px', margin: '0 0 24px 0', lineHeight: '1.5' }}>
                  Get automated daily performance reviews, identify habit-stacking opportunities, and receive actionable challenges tailored directly to your check-in metrics.
                </p>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button
                    type="button"
                    onClick={() => triggerPremiumBlockGate("Unlock the Personal AI Coach and strategic productivity insights.")}
                    style={{
                      backgroundColor: '#f48c24', color: '#ffffff', border: 'none',
                      padding: '10px 24px', fontSize: '14px', fontWeight: 'bold',
                      borderRadius: '8px', cursor: 'pointer', boxShadow: '0 4px 14px rgba(244,140,36,0.3)',
                      transition: 'transform 0.2s'
                    }}
                    onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.03)'}
                    onMouseOut={(e) => e.currentTarget.style.transform = 'none'}
                  >
                    👑 Go Premium
                  </button>
                  {!(windowWidth <= 768 || Capacitor.isNativePlatform()) && (
                    <button
                      type="button"
                      onClick={handleNavigateHome}
                      style={{
                        backgroundColor: 'transparent', color: '#64748b', border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`,
                        padding: '10px 20px', fontSize: '14px', fontWeight: 'bold',
                        borderRadius: '8px', cursor: 'pointer', transition: 'all 0.2s'
                      }}
                    >
                      ← Return to Matrix
                    </button>
                  )}
                </div>
              </div>
            )}


            {/* Block B: 📈 MONTHLY PERFORMANCE ANALYST */}
            <div className="planner-main-card" style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: '16px', textAlign: 'left' }}>
              <div style={{ borderBottom: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`, paddingBottom: '12px' }}>
                <h3 style={{ fontSize: '16px', fontWeight: 'bold', color: isDarkMode ? '#f8fafc' : '#0f172a', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  📈 Monthly Performance Review
                </h3>
                <p style={{ fontSize: '12.5px', color: '#64748b', margin: '4px 0 0 0' }}>Analyze active habits consistency, streaks, and pacing metrics</p>
              </div>

              {!aiCoachReport && !aiCoachLoading && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <p style={{ fontSize: '13.5px', color: isDarkMode ? '#cbd5e1' : '#475569', margin: 0, lineHeight: '1.5' }}>
                    I will scan all active checklists and completion statistics for **{months[selectedMonth]} {selectedYear}** to construct a tailored productivity feedback analysis.
                  </p>
                  <button
                    onClick={handleAnalyzeProgress}
                    style={{
                      alignSelf: 'flex-start',
                      backgroundColor: '#207585',
                      color: 'white',
                      border: 'none',
                      padding: '10px 20px',
                      borderRadius: '8px',
                      fontSize: '13.5px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      boxShadow: '0 4px 14px rgba(32, 117, 133, 0.25)',
                      transition: 'transform 0.2s'
                    }}
                  >
                    🔍 Generate Performance Review
                  </button>
                </div>
              )}

              {aiCoachLoading && (
                <div style={{ textAlign: 'center', padding: '30px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
                  <div style={{
                    width: '50px',
                    height: '50px',
                    borderRadius: '50%',
                    backgroundColor: '#20758520',
                    border: '3px solid #207585',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '24px',
                    animation: 'aiPulse 1.5s infinite'
                  }}>
                    🤖
                  </div>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '15px', color: isDarkMode ? '#f8fafc' : '#0f172a', fontWeight: 'bold' }}>AI Coach is reviewing...</h4>
                    <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#64748b', fontStyle: 'italic' }}>{aiCoachLoadingStep}</p>
                  </div>
                </div>
              )}

              {aiCoachReport && !aiCoachLoading && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div style={{ 
                    backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc',
                    border: `1px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}`,
                    borderRadius: '8px',
                    padding: '16px',
                    fontSize: '14px',
                    color: isDarkMode ? '#cbd5e1' : '#334155',
                    lineHeight: '1.6',
                    whiteSpace: 'pre-wrap',
                    fontFamily: 'system-ui, sans-serif'
                  }}>
                    {aiCoachReport}
                  </div>
                  <button
                    onClick={handleAnalyzeProgress}
                    style={{
                      alignSelf: 'flex-start',
                      backgroundColor: 'transparent',
                      color: '#207585',
                      border: '2px solid #207585',
                      padding: '8px 16px',
                      borderRadius: '6px',
                      fontSize: '12.5px',
                      fontWeight: 'bold',
                      cursor: 'pointer'
                    }}
                  >
                    🔄 Regenerate Review
                  </button>
                </div>
              )}
            </div>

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
      ) : (currentActiveView === 'workoutTracker') ? (
        <div className="workout-tracker-container" style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <div className="planner-main-card" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`, paddingBottom: '16px' }}>
              <div>
                <h2 style={{ fontSize: '24px', fontWeight: '800', color: isDarkMode ? '#f8fafc' : '#0f172a', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
                  🏋️ Workout Tracker
                </h2>
                <p style={{ fontSize: '14px', color: '#64748b', margin: '4px 0 0 0' }}>Plan and manage your weekly workout schedule</p>
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                {!(windowWidth <= 768 || Capacitor.isNativePlatform()) && (
                  <button 
                    onClick={handleNavigateHome} 
                    className="submenu-link-btn" 
                    style={{ fontSize: '13px', padding: '8px 16px', background: isDarkMode ? '#1e293b' : '#f1f5f9', borderRadius: '8px', border: 'none', color: isDarkMode ? '#cbd5e1' : '#475569', cursor: 'pointer' }}
                  >
                    ← Return to Matrix
                  </button>
                )}
              </div>
            </div>

            <div className="workout-days-grid">
              {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => {
                const dayData = workoutSchedule[day] || {};
                const muscleGroups = sortMuscleGroups(Object.keys(dayData));
                const hasWorkouts = muscleGroups.length > 0;
                
                const dateStr = getLocalDateStringForDayName(day);
                const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
                const isDayToday = daysOfWeek[new Date().getDay()] === day;
                const isExpanded = !!expandedDays[day];
                const currentMode = cardViewMode[day] || 'current';

                return (
                  <div 
                    key={day} 
                    className={`workout-day-card ${hasWorkouts ? 'has-workouts' : 'rest-day'} ${isExpanded ? 'expanded' : 'collapsed'} ${isDayToday ? 'today-highlight' : ''}`}
                    style={{ 
                      cursor: 'pointer',
                      border: isDayToday ? '2px solid #10b981' : undefined,
                      boxShadow: isDayToday ? '0 0 10px rgba(16, 185, 129, 0.2)' : undefined
                    }}
                    onClick={() => {
                      setExpandedDays(prev => ({ ...prev, [day]: !prev[day] }));
                    }}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={() => handleTouchEnd(day)}
                  >
                    <div className="workout-day-card-header" onClick={(e) => e.stopPropagation()}>
                      <div 
                        style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', flex: 1 }}
                        onClick={() => {
                          setExpandedDays(prev => ({ ...prev, [day]: !prev[day] }));
                        }}
                      >
                        <h3 className="workout-day-title" style={{ margin: 0, fontSize: '16px', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {day}
                          {dateStr && <span style={{ fontSize: '12px', opacity: 0.6, fontWeight: 'normal' }}>({dateStr})</span>}
                          {isDayToday && <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '10px', backgroundColor: '#10b981', color: '#fff', fontWeight: 'bold' }}>Today</span>}
                        </h3>
                      </div>
                      <div className="workout-day-card-actions">
                        {!viewingUser && (
                          <button 
                            className="workout-card-icon-btn edit" 
                            title="Edit workouts"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenWorkoutModal(day);
                            }}
                            style={{ background: 'none', border: 'none', cursor: 'pointer' }}
                          >
                            ✏️
                          </button>
                        )}
                        {!viewingUser && hasWorkouts && (
                          <button 
                            className="workout-card-icon-btn delete" 
                            title="Clear day"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleClearWorkoutsForDay(day);
                            }}
                            style={{ background: 'none', border: 'none', cursor: 'pointer' }}
                          >
                            🗑️
                          </button>
                        )}
                      </div>
                    </div>
                    
                    <div className="workout-day-card-body" onClick={(e) => e.stopPropagation()}>
                      {isExpanded ? (
                        <>
                          <div className="workout-toggle-tabs" style={{ display: 'flex', gap: '4px', backgroundColor: isDarkMode ? '#0f172a' : '#f1f5f9', padding: '4px', borderRadius: '8px', marginBottom: '10px' }}>
                            <button 
                              type="button" 
                              className={`workout-tab-btn ${currentMode === 'previous' ? 'active' : ''}`}
                              onClick={() => handleWorkoutTabClick(day, 'previous')}
                              style={{
                                flex: 1,
                                padding: '6px',
                                border: 'none',
                                borderRadius: '6px',
                                fontSize: '12px',
                                fontWeight: '600',
                                cursor: 'pointer',
                                backgroundColor: currentMode === 'previous' ? (isDarkMode ? '#1e293b' : '#fff') : 'transparent',
                                color: currentMode === 'previous' ? '#3b82f6' : '#64748b',
                                transition: 'all 0.2s'
                              }}
                            >
                              Previous {day}
                            </button>
                            <button 
                              type="button" 
                              className={`workout-tab-btn ${currentMode === 'current' ? 'active' : ''}`}
                              onClick={() => handleWorkoutTabClick(day, 'current')}
                              style={{
                                flex: 1,
                                padding: '6px',
                                border: 'none',
                                borderRadius: '6px',
                                fontSize: '12px',
                                fontWeight: '600',
                                cursor: 'pointer',
                                backgroundColor: currentMode === 'current' ? (isDarkMode ? '#1e293b' : '#fff') : 'transparent',
                                color: currentMode === 'current' ? '#3b82f6' : '#64748b',
                                transition: 'all 0.2s'
                              }}
                            >
                              Current
                            </button>
                          </div>

                          <div className="workout-slider-viewport" style={{ overflow: 'hidden', width: '100%', touchAction: 'pan-y' }}>
                            <div 
                              className="workout-card-slider-wrapper" 
                              style={{ 
                                display: 'flex', 
                                width: '200%', 
                                transform: currentMode === 'current' ? 'translateX(-50%)' : 'translateX(0)',
                                transition: 'transform 0.3s ease-in-out'
                              }}
                            >
                              {/* Pane 1: Previous Week Workouts */}
                              <div className="workout-card-pane" style={{ width: '50%', paddingRight: '10px', boxSizing: 'border-box' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', padding: '4px 8px', backgroundColor: isDarkMode ? '#1e293b' : '#f8fafc', borderRadius: '6px', border: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}` }}>
                                  <button
                                    type="button"
                                    onClick={() => handleNavigateCardDate(day, 'backward')}
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 'bold', color: '#3b82f6' }}
                                  >
                                    ◀ Prev Week
                                  </button>
                                  <span style={{ fontSize: '11px', fontWeight: 'bold', color: isDarkMode ? '#cbd5e1' : '#475569' }}>
                                    📅 {getLocalDateStringForDateNameFromYMD(cardDatePointer[day] || getLocalDateStringYMD(day))}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleNavigateCardDate(day, 'forward')}
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      cursor: 'pointer',
                                      fontSize: '11px',
                                      fontWeight: 'bold',
                                      color: (cardDatePointer[day] || getLocalDateStringYMD(day)) >= getLocalDateStringYMD(day) ? '#64748b' : '#3b82f6',
                                      opacity: (cardDatePointer[day] || getLocalDateStringYMD(day)) >= getLocalDateStringYMD(day) ? 0.5 : 1
                                    }}
                                    disabled={(cardDatePointer[day] || getLocalDateStringYMD(day)) >= getLocalDateStringYMD(day)}
                                  >
                                    Next Week ▶
                                  </button>
                                </div>

                                {(() => {
                                  const prevDateStr = cardDatePointer[day] || getLocalDateStringYMD(day);
                                  const prevSessionLog = workoutHistory.find(h => h.date === prevDateStr);
                                  const isPrevFinished = !!(prevSessionLog && prevSessionLog.isFinished);
                                  const resolvedWorkouts = resolveCardWorkouts(day, prevDateStr);
                                  const resolvedMuscles = sortMuscleGroups(Object.keys(resolvedWorkouts));
                                  const hasResolvedWorkouts = resolvedMuscles.length > 0;

                                  return (
                                    <>
                                      {isPrevFinished && !viewingUser && (
                                        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
                                          <button
                                            type="button"
                                            onClick={() => handleUnlockWorkoutSession(day, prevDateStr)}
                                            className="primary-add-button"
                                            style={{
                                              width: '100%',
                                              padding: '8px',
                                              borderRadius: '8px',
                                              fontSize: '12px',
                                              fontWeight: 'bold',
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              gap: '6px',
                                              backgroundColor: '#f48c24',
                                              color: 'white',
                                              border: 'none',
                                              cursor: 'pointer'
                                            }}
                                          >
                                            🔓 Unlock Session
                                          </button>
                                        </div>
                                      )}

                                      {hasResolvedWorkouts ? (
                                        <div className="workout-muscles-list">
                                          {resolvedMuscles.map(muscle => {
                                            const isCardio = muscle.toLowerCase() === 'cardio';
                                            return (
                                              <div key={muscle} className="workout-muscle-group-item">
                                                <h4 className="workout-muscle-group-title">{muscle}</h4>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
                                                  {(resolvedWorkouts[muscle] || []).map((ex, exIndex) => {
                                                    const exObj = typeof ex === 'string' ? { name: ex, setsCount: 0, sets: [] } : ex;
                                                    return (
                                                      <div key={exIndex} className="workout-exercise-item-container" style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderBottom: `1px solid ${isDarkMode ? '#334155' : '#f1f5f9'}`, paddingBottom: '8px' }}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                          <span className="workout-exercise-name" style={{ fontSize: '13px', fontWeight: '600', color: isDarkMode ? '#cbd5e1' : '#334155', textAlign: 'left', flex: 1, paddingRight: '10px' }}>
                                                            {exObj.name}
                                                          </span>
                                                          <select
                                                            value={exObj.setsCount || 0}
                                                            disabled={isPrevFinished || !!viewingUser}
                                                            onChange={(e) => handleCardSetCountChange(day, muscle, exIndex, Number(e.target.value), prevDateStr)}
                                                            style={{
                                                              padding: '2px 4px',
                                                              borderRadius: '4px',
                                                              border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`,
                                                              backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                                                              color: isDarkMode ? '#f8fafc' : '#0f172a',
                                                              fontSize: '11px',
                                                              outline: 'none',
                                                              flexShrink: 0
                                                            }}
                                                          >
                                                            <option value={0}>0 Sets</option>
                                                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (
                                                              <option key={n} value={n}>{n} Set{n > 1 ? 's' : ''}</option>
                                                            ))}
                                                          </select>
                                                        </div>

                                                        {exObj.setsCount > 0 && (
                                                          <div className="workout-set-rows-list" style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingLeft: '8px', marginTop: '2px' }}>
                                                            {Array.from({ length: exObj.setsCount }).map((_, setIdx) => {
                                                              const setLog = exObj.sets?.[setIdx] || {};
                                                              if (isCardio) {
                                                                return (
                                                                  <div key={setIdx} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px' }}>
                                                                    <span style={{ color: '#64748b', fontWeight: '600', width: '40px', fontSize: '11px' }}>Set {setIdx + 1}</span>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                      <input
                                                                        type="number"
                                                                        placeholder="0"
                                                                        value={setLog.time || ''}
                                                                        disabled={isPrevFinished || !!viewingUser}
                                                                        onChange={(e) => handleCardSetLogChange(day, muscle, exIndex, setIdx, 'time', e.target.value, prevDateStr)}
                                                                        style={{
                                                                          width: '80px',
                                                                          padding: '4px 6px',
                                                                          borderRadius: '4px',
                                                                          border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`,
                                                                          backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                                                                          color: isDarkMode ? '#f8fafc' : '#0f172a',
                                                                          fontSize: '12px',
                                                                          textAlign: 'center'
                                                                        }}
                                                                      />
                                                                      <span style={{ color: '#64748b', fontSize: '11px' }}>mins</span>
                                                                    </div>
                                                                  </div>
                                                                );
                                                              }
                                                              return (
                                                                <div key={setIdx} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px' }}>
                                                                  <span style={{ color: '#64748b', fontWeight: '600', width: '40px', fontSize: '11px' }}>Set {setIdx + 1}</span>
                                                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                    <input
                                                                      type="number"
                                                                      placeholder="0"
                                                                      value={setLog.weight || ''}
                                                                      disabled={isPrevFinished || !!viewingUser}
                                                                      onChange={(e) => handleCardSetLogChange(day, muscle, exIndex, setIdx, 'weight', e.target.value, prevDateStr)}
                                                                      style={{
                                                                        width: '55px',
                                                                        padding: '4px 6px',
                                                                        borderRadius: '4px',
                                                                        border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`,
                                                                        backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                                                                        color: isDarkMode ? '#f8fafc' : '#0f172a',
                                                                        fontSize: '12px',
                                                                        textAlign: 'center'
                                                                      }}
                                                                    />
                                                                    <span style={{ color: '#64748b', fontSize: '11px' }}>kg</span>
                                                                  </div>
                                                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                    <input
                                                                      type="number"
                                                                      placeholder="0"
                                                                      value={setLog.reps || ''}
                                                                      disabled={isPrevFinished || !!viewingUser}
                                                                      onChange={(e) => handleCardSetLogChange(day, muscle, exIndex, setIdx, 'reps', e.target.value, prevDateStr)}
                                                                      style={{
                                                                        width: '55px',
                                                                        padding: '4px 6px',
                                                                        borderRadius: '4px',
                                                                        border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`,
                                                                        backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                                                                        color: isDarkMode ? '#f8fafc' : '#0f172a',
                                                                        fontSize: '12px',
                                                                        textAlign: 'center'
                                                                      }}
                                                                    />
                                                                    <span style={{ color: '#64748b', fontSize: '11px' }}>reps</span>
                                                                  </div>
                                                                </div>
                                                              );
                                                            })}
                                                          </div>
                                                        )}
                                                      </div>
                                                    );
                                                  })}
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      ) : (
                                        <div className="workout-rest-day-message">
                                          <span className="rest-day-icon">💤</span>
                                          <span className="rest-day-text">Rest Day</span>
                                        </div>
                                      )}
                                    </>
                                  );
                                })()}
                              </div>

                              {/* Pane 2: Current Workout Log */}
                              <div className="workout-card-pane" style={{ width: '50%', paddingLeft: '10px', boxSizing: 'border-box' }}>
                                {(() => {
                                  const currentWeekYMD = getLocalDateStringYMD(day);
                                  const currentSessionLog = workoutHistory.find(h => h.date === currentWeekYMD);
                                  const isCurrentFinished = !!(currentSessionLog && currentSessionLog.isFinished);
                                  const resolvedWorkouts = resolveCardWorkouts(day, currentWeekYMD);
                                  const resolvedMuscles = sortMuscleGroups(Object.keys(resolvedWorkouts));
                                  const hasResolvedWorkouts = resolvedMuscles.length > 0;

                                  return (
                                    <>
                                      {isCurrentFinished && !viewingUser && (
                                        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
                                          <button
                                            type="button"
                                            onClick={() => handleUnlockWorkoutSession(day, currentWeekYMD)}
                                            className="primary-add-button"
                                            style={{
                                              width: '100%',
                                              padding: '8px',
                                              borderRadius: '8px',
                                              fontSize: '12px',
                                              fontWeight: 'bold',
                                              display: 'flex',
                                              alignItems: 'center',
                                              justifyContent: 'center',
                                              gap: '6px',
                                              backgroundColor: '#f48c24',
                                              color: 'white',
                                              border: 'none',
                                              cursor: 'pointer'
                                            }}
                                          >
                                            🔓 Unlock Session
                                          </button>
                                        </div>
                                      )}

                                      {hasResolvedWorkouts ? (
                                        <div className="workout-muscles-list">
                                          {resolvedMuscles.map(muscle => {
                                            const isCardio = muscle.toLowerCase() === 'cardio';
                                            return (
                                              <div key={muscle} className="workout-muscle-group-item">
                                                <h4 className="workout-muscle-group-title">{muscle}</h4>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
                                                  {(resolvedWorkouts[muscle] || []).map((ex, exIndex) => {
                                                    const exObj = typeof ex === 'string' ? { name: ex, setsCount: 0, sets: [] } : ex;
                                                    return (
                                                      <div key={exIndex} className="workout-exercise-item-container" style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderBottom: `1px solid ${isDarkMode ? '#334155' : '#f1f5f9'}`, paddingBottom: '8px' }}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                          <span className="workout-exercise-name" style={{ fontSize: '13px', fontWeight: '600', color: isDarkMode ? '#cbd5e1' : '#334155', textAlign: 'left', flex: 1, paddingRight: '10px' }}>
                                                            {exObj.name}
                                                          </span>
                                                          <select
                                                            value={exObj.setsCount || 0}
                                                            disabled={isCurrentFinished || !!viewingUser}
                                                            onChange={(e) => handleCardSetCountChange(day, muscle, exIndex, Number(e.target.value), currentWeekYMD)}
                                                            style={{
                                                              padding: '2px 4px',
                                                              borderRadius: '4px',
                                                              border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`,
                                                              backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                                                              color: isDarkMode ? '#f8fafc' : '#0f172a',
                                                              fontSize: '11px',
                                                              outline: 'none',
                                                              flexShrink: 0
                                                            }}
                                                          >
                                                            <option value={0}>0 Sets</option>
                                                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => (
                                                              <option key={n} value={n}>{n} Set{n > 1 ? 's' : ''}</option>
                                                            ))}
                                                          </select>
                                                        </div>

                                                        {exObj.setsCount > 0 && (
                                                          <div className="workout-set-rows-list" style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingLeft: '8px', marginTop: '2px' }}>
                                                            {Array.from({ length: exObj.setsCount }).map((_, setIdx) => {
                                                              const setLog = exObj.sets?.[setIdx] || {};
                                                              if (isCardio) {
                                                                return (
                                                                  <div key={setIdx} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px' }}>
                                                                    <span style={{ color: '#64748b', fontWeight: '600', width: '40px', fontSize: '11px' }}>Set {setIdx + 1}</span>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                      <input
                                                                        type="number"
                                                                        placeholder="0"
                                                                        value={setLog.time || ''}
                                                                        disabled={isCurrentFinished || !!viewingUser}
                                                                        onChange={(e) => handleCardSetLogChange(day, muscle, exIndex, setIdx, 'time', e.target.value, currentWeekYMD)}
                                                                        style={{
                                                                          width: '80px',
                                                                          padding: '4px 6px',
                                                                          borderRadius: '4px',
                                                                          border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`,
                                                                          backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                                                                          color: isDarkMode ? '#f8fafc' : '#0f172a',
                                                                          fontSize: '12px',
                                                                          textAlign: 'center'
                                                                        }}
                                                                      />
                                                                      <span style={{ color: '#64748b', fontSize: '11px' }}>mins</span>
                                                                    </div>
                                                                  </div>
                                                                );
                                                              }
                                                              return (
                                                                <div key={setIdx} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '12px' }}>
                                                                  <span style={{ color: '#64748b', fontWeight: '600', width: '40px', fontSize: '11px' }}>Set {setIdx + 1}</span>
                                                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                    <input
                                                                      type="number"
                                                                      placeholder="0"
                                                                      value={setLog.weight || ''}
                                                                      disabled={isCurrentFinished || !!viewingUser}
                                                                      onChange={(e) => handleCardSetLogChange(day, muscle, exIndex, setIdx, 'weight', e.target.value, currentWeekYMD)}
                                                                      style={{
                                                                        width: '55px',
                                                                        padding: '4px 6px',
                                                                        borderRadius: '4px',
                                                                        border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`,
                                                                        backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                                                                        color: isDarkMode ? '#f8fafc' : '#0f172a',
                                                                        fontSize: '12px',
                                                                        textAlign: 'center'
                                                                      }}
                                                                    />
                                                                    <span style={{ color: '#64748b', fontSize: '11px' }}>kg</span>
                                                                  </div>
                                                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                                                    <input
                                                                      type="number"
                                                                      placeholder="0"
                                                                      value={setLog.reps || ''}
                                                                      disabled={isCurrentFinished || !!viewingUser}
                                                                      onChange={(e) => handleCardSetLogChange(day, muscle, exIndex, setIdx, 'reps', e.target.value, currentWeekYMD)}
                                                                      style={{
                                                                        width: '55px',
                                                                        padding: '4px 6px',
                                                                        borderRadius: '4px',
                                                                        border: `1px solid ${isDarkMode ? '#334155' : '#cbd5e1'}`,
                                                                        backgroundColor: isDarkMode ? '#0f172a' : '#fff',
                                                                        color: isDarkMode ? '#f8fafc' : '#0f172a',
                                                                        fontSize: '12px',
                                                                        textAlign: 'center'
                                                                      }}
                                                                    />
                                                                    <span style={{ color: '#64748b', fontSize: '11px' }}>reps</span>
                                                                  </div>
                                                                </div>
                                                              );
                                                            })}
                                                          </div>
                                                        )}
                                                      </div>
                                                    );
                                                  })}
                                                </div>
                                              </div>
                                            );
                                          })}
                                          {!viewingUser && !isCurrentFinished && (
                                            <button
                                              type="button"
                                              onClick={() => handleFinishWorkoutSession(day)}
                                              className="primary-add-button"
                                              style={{
                                                width: '100%',
                                                padding: '10px',
                                                borderRadius: '8px',
                                                marginTop: '12px',
                                                fontSize: '13px',
                                                fontWeight: '600',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                gap: '6px'
                                              }}
                                            >
                                              🏁 Finish Workout Session
                                            </button>
                                          )}
                                        </div>
                                      ) : (
                                        <div className="workout-rest-day-message">
                                          <span className="rest-day-icon">💤</span>
                                          <span className="rest-day-text">Rest Day</span>
                                        </div>
                                      )}
                                    </>
                                  );
                                })()}
                              </div>
                            </div>
                          </div>
                        </>
                      ) : (
                        /* Collapsed Summary view */
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
                          {hasWorkouts ? (
                            muscleGroups.map(muscle => (
                              <span 
                                key={muscle} 
                                style={{ 
                                  fontSize: '11px', 
                                  padding: '2px 8px', 
                                  borderRadius: '12px', 
                                  backgroundColor: isDarkMode ? '#1e293b' : '#f1f5f9', 
                                  color: '#3b82f6',
                                  fontWeight: '600',
                                  border: `1px solid ${isDarkMode ? '#334155' : '#e2e8f0'}`
                                }}
                              >
                                {muscle.split(' ')[0]}
                              </span>
                            ))
                          ) : (
                            <span style={{ fontSize: '12px', color: '#94a3b8', fontStyle: 'italic' }}>
                              💤 Rest Day
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="planner-main-card" id="matrix">
            <div className="planner-header-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div className="date-selectors">
                <select
                  value={selectedMonth}
                  onChange={(e) => {
                    setSelectedMonth(Number(e.target.value));
                    setActiveMobileDay(1);
                  }}
                  className="styled-select"
                >
                  {months.map((month, index) => <option key={index} value={index}>{month}</option>)}
                </select>

                <select
                  value={selectedYear}
                  onChange={(e) => {
                    setSelectedYear(Number(e.target.value));
                    setActiveMobileDay(1);
                  }}
                  className="styled-select"
                >
                  {years.map((year) => <option key={year} value={year}>{year}</option>)}
                </select>
              </div>
              {!viewingUser && !isMonthLocked && <button onClick={() => setIsGoalModalOpen(true)} className="primary-add-button single-modal-trigger-btn">➕ Add New Goal</button>}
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

          <div style={{ position: 'relative', width: '100%' }}>
            {!isPremium && (
              <div style={{
                position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                backgroundColor: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(7px)',
                WebkitBackdropFilter: 'blur(7px)', zIndex: 50, borderRadius: '16px',
                display: 'flex', flexDirection: 'column', alignItems: 'center',
                justifyContent: 'center', padding: '32px', textAlign: 'center'
              }}>
                <div style={{
                  backgroundColor: '#0f172a', width: '70px', height: '70px',
                  borderRadius: '50%', display: 'flex', alignItems: 'center',
                  justifyContent: 'center', fontSize: '32px', boxShadow: '0 4px 20px rgba(0,0,0,0.35)',
                  marginBottom: '16px'
                }}>
                  🔒
                </div>
                <h3 style={{ color: '#ffffff', fontSize: '24px', fontWeight: '800', margin: '0 0 8px 0', textShadow: '0 2px 4px rgba(0,0,0,0.5)' }}>
                  Unlock Full Analytics Dashboard
                </h3>
                <p style={{ color: '#e2e8f0', fontSize: '14px', maxWidth: '440px', margin: '0 0 24px 0', lineHeight: '1.5', textShadow: '0 1px 2px rgba(0,0,0,0.4)' }}>
                  Gain immediate visibility into rolling weekly habits, concentric ring consistency tracking, and automated pace analysis metrics.
                </p>
                <button
                  type="button"
                  onClick={() => triggerPremiumBlockGate("Unlock the complete analytics engine and real-time habit charts.")}
                  style={{
                    backgroundColor: '#f48c24', color: '#ffffff', border: 'none',
                    padding: '12px 28px', fontSize: '15px', fontWeight: 'bold',
                    borderRadius: '8px', cursor: 'pointer', boxShadow: '0 4px 14px rgba(244,140,36,0.4)',
                    transition: 'transform 0.2s'
                  }}
                  onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.03)'}
                  onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
                >
                  👑 Upgrade to Premium Pass
                </button>
              </div>
            )}

            <div className="charts-grid-layout" style={{ filter: !isPremium ? 'grayscale(30%)' : 'none', pointerEvents: !isPremium ? 'none' : 'auto' }}>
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
          </div>
        </>
      )}

      <div className="workspace-trust-footer" style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '24px 0 12px 0', marginTop: '20px', borderTop: `1px solid ${isDarkMode ? '#1e293b' : '#e2e8f0'}` }}>
        <p style={{ fontSize: '12px', color: '#64748b', margin: 0 }}>
          © {new Date().getFullYear()} Monthly Planner. All rights reserved. Secured via 128-bit Encryption.
        </p>
        <div style={{ display: 'flex', justifyContent: 'center', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
          <div>
            <button type="button" onClick={() => setIsLegalModalOpen(true)} style={{ background: 'none', border: 'none', color: '#207585', fontSize: '12px', cursor: 'pointer', fontWeight: '600', textDecoration: 'underline' }}>
              Privacy Policy, Terms & Refund Framework Agreements
            </button>
          </div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
            Merchant Support Desk: <a href="mailto:karthisethunathan@gmail.com" style={{ color: '#207585', textDecoration: 'none', fontWeight: 'bold' }}>karthisethunathan@gmail.com</a>
          </div>
        </div>
      </div>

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
        <div className="celebration-full-screen-modal-overlay">
          <div className="confetti-sky-canvas-container">{confettiParticles.map(p => (<div key={p.id} className="confetti-particle-node" style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, backgroundColor: p.color, width: `${p.size}px`, height: `${p.size}px` }} />))}</div>
          <div className="celebration-card-popup-panel">
            <span className="celebration-badge-trophy-emblem">🏆</span><h2>Month Completed successfully!</h2><p>Excellent execution! You finalized your tracking matrix logs for <strong>{months[selectedMonth]} {selectedYear}</strong> with a progress score of <strong>{completionPercentage}%</strong>.</p>
            <div className="celebration-popup-stats-row"><div className="stat-pop-box"><span className="stat-pop-val">{safeGoals.length}</span><span className="stat-pop-lbl">Habits Tracked</span></div><div className="stat-pop-box"><span className="stat-pop-val" style={{ color: statusClass === 'status-text-excellent' || statusClass === 'status-text-good' ? '#10b981' : '#f48c24' }}>{statusText}</span><span className="stat-pop-lbl">Performance Rank</span></div></div>
            <button onClick={() => setShowCelebrationPopup(false)} className="btn-close-celebration-popup">Return to Workspace</button>
          </div>
        </div>
      )}
      {levelUpLevel && (
        <div className="celebration-full-screen-modal-overlay" style={{ zIndex: 100010 }}>
          <div className="confetti-sky-canvas-container">
            {Array.from({ length: 40 }).map((_, i) => {
              const leftVal = Math.random() * 100;
              const delayVal = Math.random() * 2;
              const sizeVal = Math.random() * 8 + 6;
              const colorVal = ['#207585', '#10b981', '#f48c24', '#e11d48', '#7c3aed'][Math.floor(Math.random() * 5)];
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
          <div className="celebration-card-popup-panel" style={{ border: '2px solid #207585', boxShadow: '0 10px 40px rgba(32, 117, 133, 0.3)' }}>
            <span className="celebration-badge-trophy-emblem" style={{ animation: 'bounce 1s infinite alternate' }}>⚡</span>
            <h2 style={{ color: '#207585', fontSize: '28px', fontWeight: '800', margin: '12px 0' }}>LEVEL UP!</h2>
            <p>Outstanding progress! You have successfully reached <strong>Level {levelUpLevel}</strong>.</p>
            <p style={{ fontSize: '13px', color: '#64748b', marginTop: '4px' }}>Keep building consistency to unlock new badges and climb the leaderboards!</p>
            <button onClick={() => setLevelUpLevel(null)} className="btn-close-celebration-popup" style={{ backgroundColor: '#207585', border: 'none', color: '#ffffff', padding: '10px 24px', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', marginTop: '16px' }}>Awesome!</button>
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