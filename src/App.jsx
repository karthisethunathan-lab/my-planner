// src/App.jsx
import { useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { initializeUserTelemetry } from './services/appTelemetry';
import { setCrashTelemetryUser } from './services/crashTelemetry';
import AuthScreen from './AuthScreen';
import MonthlyPlanner from './MonthlyPlanner';
import StandaloneWidget from './StandaloneWidget';
import AdminDashboard from './admin/AdminDashboard';
import LoadingScreen from './LoadingScreen';
import { applySystemBarTheme } from './services/systemBars';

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
        const isAdminEmail = currentUser.emailVerified && ['karthisethunathan@gmail.com', 'admin@fireapps.in'].includes(currentUser.email?.toLowerCase());
        getDoc(doc(db, "users", currentUser.uid))
          .then((userDocSnap) => {
            if (userDocSnap.exists()) {
              const role = userDocSnap.data().role;
              setUserRole(role === 'admin' || isAdminEmail ? 'admin' : (role || 'user'));
            } else {
              setUserRole(isAdminEmail ? 'admin' : 'user');
            }
          })
          .catch((error) => {
            console.error("Error fetching user role:", error);
            setUserRole(isAdminEmail ? 'admin' : 'user');
          })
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

  if (routingLoading) {
    return <LoadingScreen message="Starting up…" />;
  }

  // ── Admin Dashboard Route (/admin) ──
  const isAdminRoute = window.location.pathname.startsWith('/admin') || 
                       window.location.hash === '#admin' || 
                       new URLSearchParams(window.location.search).get('admin') === 'true';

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
    return (
      <AdminDashboard
        user={user}
        userRole={userRole}
        isDarkMode={isDarkMode}
        toggleTheme={toggleTheme}
        onExitToPlanner={() => {
          window.history.pushState({}, '', '/');
          window.location.href = '/';
        }}
      />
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