// src/App.jsx
import { useState, useEffect, lazy, Suspense } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './firebase';
import { initializeUserTelemetry } from './services/appTelemetry';
import { setCrashTelemetryUser } from './services/crashTelemetry';
import AuthScreen from './AuthScreen';
import MonthlyPlanner from './MonthlyPlanner';
import StandaloneWidget from './StandaloneWidget';
import LoadingScreen from './LoadingScreen';
import AdminGuard from './admin/AdminGuard';
import { Capacitor } from '@capacitor/core';
import { applySystemBarTheme } from './services/systemBars';

// Loaded only when /admin is opened, so the admin code is not part of the public app
const AdminDashboard = lazy(() => import('./admin/AdminDashboard'));
// Ad landing page (/premium): plan → sign in → pay → app
const PremiumLanding = lazy(() => import('./premium/PremiumLanding'));

function App() {
  const isWidgetMode = new URLSearchParams(window.location.search).get('widget') === 'true';
  const pathname = window.location.pathname;
  const isPrivacyRoute = pathname === '/privacy' || pathname === '/privacy/' || pathname === '/privacy.html';
  const isDeleteAccountRoute = pathname === '/delete-account' || pathname === '/delete-account/' || pathname === '/delete-account.html';
  const isTermsRoute = pathname === '/terms' || pathname === '/terms/' || pathname === '/terms.html';
  const isStaticRedirectRoute = isPrivacyRoute || isDeleteAccountRoute || isTermsRoute;

  const [user, setUser] = useState(() => {
    try {
      const cached = localStorage.getItem('planner-user-cached');
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [userRole, setUserRole] = useState('user');
  // True once Firebase has confirmed the session AND the role lookup finished.
  // Until then 'user' may be the cached copy (no emailVerified), which the admin
  // check would reject for a moment.
  const [accessChecked, setAccessChecked] = useState(false);
  const [routingLoading, setRoutingLoading] = useState(() => {
    try {
      return localStorage.getItem('planner-user-cached') ? false : true;
    } catch {
      return true;
    }
  });
  const [isGuest, setIsGuest] = useState(false);
  const [authScreenIsSignUp, setAuthScreenIsSignUp] = useState(false);

  // --- GLOBAL THEME ENGINE ---
  const [isDarkMode, setIsDarkMode] = useState(() => {
    return localStorage.getItem('planner-theme') === 'dark';
  });

  useEffect(() => {
    if (isPrivacyRoute) {
      window.location.replace('/privacy/index.html');
    } else if (isDeleteAccountRoute) {
      window.location.replace('/delete-account/index.html');
    } else if (isTermsRoute) {
      window.location.replace('/terms/index.html');
    }
  }, [isPrivacyRoute, isDeleteAccountRoute, isTermsRoute]);

  // Apply theme to the entire website body
  useEffect(() => {
    if (isDarkMode) {
      document.body.classList.add('dark-theme');
    } else {
      document.body.classList.remove('dark-theme');
    }
    applySystemBarTheme(isDarkMode);
  }, [isDarkMode]);

  const toggleTheme = () => {
    setIsDarkMode(prev => {
      const newMode = !prev;
      localStorage.setItem('planner-theme', newMode ? 'dark' : 'light');
      return newMode;
    });
  };

  useEffect(() => {
    if (isWidgetMode || isStaticRedirectRoute) {
      return undefined;
    }

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (currentUser) {
        setUser(currentUser);
        setIsGuest(false);
        setCrashTelemetryUser(currentUser);
        try {
          localStorage.setItem('planner-user-cached', JSON.stringify({
            uid: currentUser.uid,
            email: currentUser.email || '',
            displayName: currentUser.displayName || ''
          }));
        } catch {
          // Ignore storage quota / private mode failures
        }
        // Admin access comes only from the account's `admin` custom claim (set server-side)
        currentUser.getIdTokenResult(window.location.pathname.startsWith('/admin'))
          .then((tokenResult) => setUserRole(tokenResult.claims.admin === true ? 'admin' : 'user'))
          .catch(() => setUserRole('user'))
          .finally(() => setAccessChecked(true));

        initializeUserTelemetry(currentUser);
      } else {
        setUser(prev => {
          if (prev !== null) {
            setIsGuest(false);
          }
          return null;
        });
        setUserRole('user');
        setAccessChecked(true);
        try {
          localStorage.removeItem('planner-user-cached');
        } catch {
          // Ignore storage access failures
        }
      }
      setRoutingLoading(false);
    });

    return () => unsubscribe();
  }, [isWidgetMode, isStaticRedirectRoute]);

  if (isWidgetMode) {
    return <StandaloneWidget />;
  }

  if (isStaticRedirectRoute) {
    return null;
  }

  // ── Premium landing page (/premium) ── website only; shown straight away, it handles sign-in itself
  if (!Capacitor.isNativePlatform() && /^\/premium\/?$/.test(window.location.pathname)) {
    return (
      <Suspense fallback={<LoadingScreen message="Loading…" />}>
        <PremiumLanding />
      </Suspense>
    );
  }

  if (routingLoading) {
    return <LoadingScreen message="Starting up…" />;
  }

  // ── Admin Dashboard Route (/admin) ──
  // Website only: the Android app opens the website dashboard in the browser instead.
  const isAdminRoute = !Capacitor.isNativePlatform() && window.location.pathname.startsWith('/admin');

  if (isAdminRoute) {
    if (!accessChecked) {
      return <LoadingScreen message="Checking access…" />;
    }
    if (!user) {
      return (
        <AuthScreen
          onContinueAsGuest={() => setIsGuest(false)}
          initialIsSignUp={false}
          isDarkMode={isDarkMode}
          toggleTheme={toggleTheme}
        />
      );
    }
    const exitToPlanner = () => { window.location.href = '/'; };
    // Non-admins never download the dashboard code
    return (
      <AdminGuard user={user} userRole={userRole} onExitToPlanner={exitToPlanner}>
        <Suspense fallback={<LoadingScreen message="Opening dashboard…" />}>
          <AdminDashboard
            user={user}
            isDarkMode={isDarkMode}
            toggleTheme={toggleTheme}
            onExitToPlanner={exitToPlanner}
          />
        </Suspense>
      </AdminGuard>
    );
  }

  // Pass the theme variables down to both screens
  return (user || isGuest) ? (
    <MonthlyPlanner 
      user={user || { uid: 'guest_user', email: 'guest@example.com', displayName: 'Guest Explorer' }} 
      userRole={userRole} 
      isGuest={isGuest} 
      onExitGuest={(goToSignUp = false) => {
        setIsGuest(false);
        setAuthScreenIsSignUp(goToSignUp);
      }}
      isDarkMode={isDarkMode} 
      toggleTheme={toggleTheme} 
    />
  ) : (
    <AuthScreen 
      onContinueAsGuest={() => setIsGuest(true)}
      initialIsSignUp={authScreenIsSignUp}
      isDarkMode={isDarkMode} 
      toggleTheme={toggleTheme} 
    />
  );
}

export default App;