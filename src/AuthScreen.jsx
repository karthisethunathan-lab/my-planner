import { useState, useEffect } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential
} from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import PlayStoreBadge from './PlayStoreBadge';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { reportCrash } from './services/crashTelemetry';

/**
 * The phone couldn't reach Google's sign-in servers: no or dropped connection, or a VPN, ad-blocker,
 * Private DNS or Wi-Fi login page in the way. Android's native sign-in reports an empty reply from
 * Google as "internal error … Json conversion failed … for string []", so that counts too.
 */
function isConnectionError(error) {
  const msg = String(error?.message || error || '');
  return error?.code === 'auth/network-request-failed' ||
    /network|unexpected end of stream|timeout|timed out|unable to resolve host|failed to connect|connection (reset|refused|abort)|json conversion failed|failed to parse error for string/i.test(msg);
}
import './AuthScreen.css';

// Auto-open the Google account picker only once per app launch (not after sign-out,
// and not twice under React StrictMode, which runs effects twice in development).
let googleAutoPromptDone = false;

const AuthScreen = ({ onContinueAsGuest, initialIsSignUp }) => {
  const [isSignUp, setIsSignUp] = useState(false);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);

  useEffect(() => {
    if (initialIsSignUp !== undefined) {
      setIsSignUp(initialIsSignUp);
    }
  }, [initialIsSignUp]);
  const [resetEmailSent, setResetEmailSent] = useState(false);

  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [dob, setDob] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [errorMessage, setErrorMessage] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // --- STANDARD EMAIL & PASSWORD HANDLER ---
  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setAuthLoading(true);

    try {
      if (isSignUp) {
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;

        await setDoc(doc(db, "users", user.uid), {
          email: user.email,
          username: username.trim(),
          dob: dob,
          role: "user",
          createdAt: new Date().toISOString(),
          firstSignUpDate: user.metadata?.creationTime ? new Date(user.metadata.creationTime).toISOString() : new Date().toISOString(),
          signUpMethod: "Email/Password"
        });
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (error) {
      console.error(error);
      if (error.code === 'auth/email-already-in-use') setErrorMessage('This email is already registered.');
      else if (error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') setErrorMessage('Incorrect email or password. If you joined with Google, tap Continue with Google.');
      // Firebase's own protection against password guessing, not a crash: tell the person, don't report it
      else if (error.code === 'auth/too-many-requests') {
        setErrorMessage(isSignUp
          ? 'Too many attempts. Wait a few minutes and try again, or use Continue with Google.'
          : 'Too many attempts. Wait a few minutes and try again, tap Forgot? to reset your password, or use Continue with Google.');
      }
      else if (error.code === 'auth/weak-password') setErrorMessage('Password must be at least 6 characters.');
      else if (isConnectionError(error)) {
        setErrorMessage("Couldn't reach the sign-in server. Check your internet connection and try again.");
        reportCrash({
          message: `Email Auth Error: ${error.code ? `[${error.code}] ` : ''}${error.message || 'Unknown error'}`,
          stack: error?.stack || null,
          source: 'AuthScreen.jsx:handleSubmit',
          type: 'auth_error'
        });
      } else {
        setErrorMessage('An authentication error occurred. Please try again.');
        reportCrash({
          message: `Email Auth Error: ${error.code ? `[${error.code}] ` : ''}${error.message || 'Unknown error'}`,
          stack: error?.stack || null,
          source: 'AuthScreen.jsx:handleSubmit',
          type: 'auth_error'
        });
      }
    } finally {
      setAuthLoading(false);
    }
  };

  // --- PASSWORDLESS GOOGLE SIGN-IN HANDLER ---
  // silent: started automatically, so stay quiet if the user dismisses it or has no Google account
  const handleGoogleSignIn = async ({ silent = false } = {}) => {
    setErrorMessage('');
    setAuthLoading(true);

    try {
      let user;

      if (Capacitor.isNativePlatform()) {
        // Native 1-Tap Google Sign-In for Android & iOS (with fallback for older devices / OEMs without Credential Manager)
        let result;
        try {
          result = await FirebaseAuthentication.signInWithGoogle();
        } catch (credErr) {
          const errMsg = (credErr?.message || '').toLowerCase();
          if (
            !silent && (
              errMsg.includes('credential manager') ||
              errMsg.includes('unsupported') ||
              errMsg.includes('no credentials available')
            )
          ) {
            console.warn('Credential Manager unsupported/unavailable, falling back to legacy Google Sign-In:', credErr.message);
            result = await FirebaseAuthentication.signInWithGoogle({ useCredentialManager: false });
          } else {
            throw credErr;
          }
        }
        const idToken = result.credential?.idToken;
        if (!idToken) {
          throw new Error("No ID token returned from Google Sign-In");
        }
        const credential = GoogleAuthProvider.credential(idToken);
        const userCredential = await signInWithCredential(auth, credential);
        user = userCredential.user;
      } else {
        // Standard Web Popup for desktop & mobile browsers
        const provider = new GoogleAuthProvider();
        const result = await signInWithPopup(auth, provider);
        user = result.user;
      }

      // Check if this Google user already has a profile in our database
      const userDocRef = doc(db, "users", user.uid);
      const userDocSnap = await getDoc(userDocRef);

      // If they don't exist, create their profile using Google data!
      if (!userDocSnap.exists()) {
        await setDoc(userDocRef, {
          email: user.email,
          username: user.displayName || "Google User",
          dob: "", // DOB not provided by standard Google Auth
          role: "user",
          createdAt: new Date().toISOString(),
          firstSignUpDate: user.metadata?.creationTime ? new Date(user.metadata.creationTime).toISOString() : new Date().toISOString(),
          signUpMethod: "Google OAuth"
        });
      }
    } catch (error) {
      console.error("Google Sign-In Error:", error);
      const msg = error?.message || '';
      const isUserCancellation =
        error.code === 'auth/popup-closed-by-user' ||
        msg.toLowerCase().includes('cancel') ||
        (silent && msg.toLowerCase().includes('no credentials')) ||
        // The automatic picker on opening uses Credential Manager only. Phones without it get nothing here,
        // no message and no report: tapping "Continue with Google" uses the older sign-in instead.
        (silent && /credential manager|unsupported/i.test(msg));

      if (!isUserCancellation) {
        reportCrash({
          message: `Google Sign-In Error: ${error.code ? `[${error.code}] ` : ''}${msg || 'Unknown error'}`,
          stack: error?.stack || null,
          source: 'AuthScreen.jsx:handleGoogleSignIn',
          type: 'auth_error'
        });
      }

      const isNetworkError = isConnectionError(error);

      if (error.code === 'auth/unauthorized-domain') {
        setErrorMessage('Domain not authorized. Please add this domain to Firebase Console > Authentication > Settings > Authorized domains.');
      } else if (isNetworkError) {
        setErrorMessage("Couldn't reach Google. Check your internet connection and tap Continue with Google again.");
      } else if (!isUserCancellation) {
        setErrorMessage(error.message || 'Google Sign-In failed. Please try again.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  // On Android, show the Google account picker as soon as the login screen opens.
  // Browsers block pop-ups that aren't started by a tap, so the web keeps the button only.
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || googleAutoPromptDone) return undefined;
    googleAutoPromptDone = true;
    const timer = setTimeout(() => handleGoogleSignIn({ silent: true }), 400);
    return () => clearTimeout(timer);
  }, []);

  // --- PASSWORD RESET HANDLER ---
  const handlePasswordReset = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setResetEmailSent(false);

    if (!email) {
      setErrorMessage("Please enter your email address above first.");
      return;
    }

    setAuthLoading(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setResetEmailSent(true);
    } catch (error) {
      console.error("Password Reset Error:", error);
      if (error.code === 'auth/user-not-found') setErrorMessage('No account found with this email.');
      else setErrorMessage('Failed to send reset email. Check your address.');
    } finally {
      setAuthLoading(false);
    }
  };

  // --- FORGOT PASSWORD RENDER BLOCK ---
  if (isForgotPassword) {
    return (
      <div className="auth-fullscreen-container">
        <div className="auth-central-card">
          <div className="auth-header-wrapper">
            <h1 className="auth-main-title">Reset Password</h1>
            <p className="auth-subtitle">We'll send you a link to reset it.</p>
          </div>

          {errorMessage && <div className="auth-error-banner">⚠️ {errorMessage}</div>}
          {resetEmailSent && <div className="auth-success-banner">✅ Reset link sent! Check your inbox.</div>}

          <form onSubmit={handlePasswordReset} className="auth-form-element">
            <div className="auth-input-group">
              <label htmlFor="reset-email">Email Address</label>
              <input id="reset-email" type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>

            <button type="submit" className="auth-submit-action-btn" disabled={authLoading}>
              {authLoading ? 'Sending...' : 'Send Reset Link'}
            </button>
          </form>

          <div className="auth-toggle-footer">
            <button type="button" onClick={() => { setIsForgotPassword(false); setErrorMessage(''); setResetEmailSent(false); }} className="auth-toggle-link-btn">
              ← Back to Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- STANDARD LOGIN/SIGNUP RENDER BLOCK ---
  return (
    <div className="auth-fullscreen-container">
      <div className="auth-central-card">
        <div className="auth-header-wrapper">
          <div className="auth-logo-tile">
            <img src="/logo.png" alt="" width="64" height="64" />
          </div>
          <h1 className="auth-main-title">Monthly Planner</h1>
          <p className="auth-subtitle">
            {isSignUp ? 'Create your account to sync across devices' : 'Build better habits, one day at a time'}
          </p>
        </div>

        {errorMessage && <div className="auth-error-banner">⚠️ {errorMessage}</div>}

        <button type="button" onClick={() => handleGoogleSignIn()} className="google-auth-btn google-auth-btn-primary" disabled={authLoading}>
          <span className="google-icon-badge">
            <svg className="google-icon" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
          </span>
          {authLoading && !showEmailForm ? 'Signing in…' : 'Continue with Google'}
        </button>
        <p className="auth-google-hint">Fast and secure. No password needed.</p>

        <div className="auth-separator">
          <span>OR</span>
        </div>

        {!showEmailForm ? (
          <button type="button" onClick={() => { setShowEmailForm(true); setErrorMessage(''); }} className="email-reveal-btn" disabled={authLoading}>
            ✉️ Continue with Email
          </button>
        ) : (
          <>
            <form onSubmit={handleSubmit} className="auth-form-element">
              {isSignUp && (
                <>
                  <div className="auth-input-group">
                    <label htmlFor="auth-username">User Name</label>
                    <input id="auth-username" type="text" placeholder="JohnDoe" value={username} onChange={(e) => setUsername(e.target.value)} required />
                  </div>

                  <div className="auth-input-group">
                    <label htmlFor="auth-dob">Date of Birth</label>
                    <input id="auth-dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} required />
                  </div>
                </>
              )}

              <div className="auth-input-group">
                <label htmlFor="auth-email">Email Address</label>
                <input id="auth-email" type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required />
              </div>

              <div className="auth-input-group">
                <div className="password-label-wrapper">
                  <label htmlFor="auth-password">Password</label>
                  {!isSignUp && (
                    <button type="button" className="forgot-password-link" onClick={() => { setIsForgotPassword(true); setErrorMessage(''); }}>
                      Forgot?
                    </button>
                  )}
                </div>
                <div className="password-input-wrapper">
                  <input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle-visibility-btn"
                    onClick={() => setShowPassword(!showPassword)}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </div>

              <button type="submit" className="auth-submit-action-btn" disabled={authLoading}>
                {authLoading ? 'Syncing...' : isSignUp ? 'Sign Up' : 'Sign In'}
              </button>
            </form>

            <div className="auth-toggle-footer">
              <p>
                {isSignUp ? 'Already have an account?' : "Don't have an account?"}{' '}
                <button type="button" onClick={() => { setIsSignUp(!isSignUp); setErrorMessage(''); }} className="auth-toggle-link-btn">
                  {isSignUp ? 'Log In here' : 'Register here'}
                </button>
              </p>
            </div>
          </>
        )}

        <button type="button" onClick={onContinueAsGuest} className="guest-link-btn" disabled={authLoading}>
          Just looking? <strong>Continue as Guest</strong>
        </button>

        {!Capacitor.isNativePlatform() && (
          <div className="auth-play-promo">
            <span>Get the Android app</span>
            <PlayStoreBadge />
          </div>
        )}

        <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.08)', textAlign: 'center', fontSize: '11.5px', color: '#64748b' }}>
          <span>Part of the </span>
          <a
            href="https://www.fireapps.in"
            target="_blank"
            rel="noopener"
            style={{ color: '#ff6b00', fontWeight: '700', textDecoration: 'none' }}
            title="FIREAPPS — Modern Web Applications, SaaS & Digital Products"
          >
            🔥 FIREAPPS
          </a>
          <span> Ecosystem</span>
          <div style={{ marginTop: '6px', display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
            {!Capacitor.isNativePlatform() && <a href="/features/" style={{ color: '#64748b' }}>Features</a>}
            <a href="/privacy" style={{ color: '#64748b' }}>Privacy</a>
            <a href="/terms" style={{ color: '#64748b' }}>Terms & Refunds</a>
            <a href="mailto:karthisethunathan@gmail.com" style={{ color: '#64748b' }}>Support</a>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuthScreen;