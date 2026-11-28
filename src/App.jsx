// src/App.jsx
import React, { useState, useEffect } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import AuthScreen from './AuthScreen';
import MonthlyPlanner from './MonthlyPlanner';
import StandaloneWidget from './StandaloneWidget';

function App() {
  // ── PWA widget mode — ?widget=true opens the standalone habit widget ──
  const isWidgetMode = new URLSearchParams(window.location.search).get('widget') === 'true';
  if (isWidgetMode) {
    return <StandaloneWidget />;
  }

  // ── Privacy Policy direct route ──
  const isPrivacyRoute = window.location.pathname === '/privacy' || window.location.pathname === '/privacy/' || window.location.pathname === '/privacy.html';
  if (isPrivacyRoute) {
    window.location.replace('/privacy/index.html');
    return null;
  }

  // ── Delete Account direct route ──
  const isDeleteAccountRoute = window.location.pathname === '/delete-account' || window.location.pathname === '/delete-account/' || window.location.pathname === '/delete-account.html';
  if (isDeleteAccountRoute) {
    window.location.replace('/delete-account/index.html');
    return null;
  }

  // ── Terms of Service direct route ──
  const isTermsRoute = window.location.pathname === '/terms' || window.location.pathname === '/terms/' || window.location.pathname === '/terms.html';
  if (isTermsRoute) {
    window.location.replace('/terms/index.html');
    return null;
  }

  const [user, setUser] = useState(() => {
    try {
      const cached = localStorage.getItem('planner-user-cached');
      return cached ? JSON.parse(cached) : null;
    } catch (e) {
      return null;
    }
  });
  const [userRole, setUserRole] = useState('user');
  const [routingLoading, setRoutingLoading] = useState(() => {
    try {
      return localStorage.getItem('planner-user-cached') ? false : true;
    } catch (e) {
      return true;
    }
  });
  const [isGuest, setIsGuest] = useState(false);
  const [authScreenIsSignUp, setAuthScreenIsSignUp] = useState(false);

  // --- GLOBAL THEME ENGINE ---
  const [isDarkMode, setIsDarkMode] = useState(() => {
    return localStorage.getItem('planner-theme') === 'dark';
  });

  // Apply theme to the entire website body
  useEffect(() => {
    if (isDarkMode) {
      document.body.classList.add('dark-theme');
    } else {
      document.body.classList.remove('dark-theme');
    }
  }, [isDarkMode]);

  const toggleTheme = () => {
    setIsDarkMode(prev => {
      const newMode = !prev;
      localStorage.setItem('planner-theme', newMode ? 'dark' : 'light');
      return newMode;
    });
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (currentUser) {
        setUser(currentUser);
        setIsGuest(false);
        try {
          localStorage.setItem('planner-user-cached', JSON.stringify({
            uid: currentUser.uid,
            email: currentUser.email || '',
            displayName: currentUser.displayName || ''
          }));
        } catch (e) {}
        getDoc(doc(db, "users", currentUser.uid))
          .then((userDocSnap) => {
            if (userDocSnap.exists()) {
              setUserRole(userDocSnap.data().role || 'user');
            } else {
              setUserRole('user');
            }
          })
          .catch((error) => {
            console.error("Error fetching user role:", error);
            setUserRole('user');
          });
      } else {
        setUser(prev => {
          if (prev !== null) {
            setIsGuest(false);
          }
          return null;
        });
        setUserRole('user');
        try {
          localStorage.removeItem('planner-user-cached');
        } catch (e) {}
      }
      setRoutingLoading(false);
    });

    return () => unsubscribe();
  }, []);

  if (routingLoading) {
    return (
      <div className={`loading-fallback-screen ${isDarkMode ? 'dark-theme' : ''}`}>
        Initializing secure environment...
      </div>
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