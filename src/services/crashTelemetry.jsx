import React from 'react';
import { collection, addDoc } from 'firebase/firestore';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { db, auth } from '../firebase';
import { ADMIN_CONFIG } from '../admin/adminConfig';

// Real installed version on Android (cached); the web build reports the config version.
let nativeVersionPromise = null;
function getAppVersion() {
  if (!Capacitor.isNativePlatform()) {
    return Promise.resolve({ appVersion: ADMIN_CONFIG.appVersion, appBuildCode: ADMIN_CONFIG.appBuildCode });
  }
  if (!nativeVersionPromise) {
    nativeVersionPromise = App.getInfo()
      .then(info => ({ appVersion: info.version || ADMIN_CONFIG.appVersion, appBuildCode: parseInt(info.build, 10) || ADMIN_CONFIG.appBuildCode }))
      .catch(() => ({ appVersion: ADMIN_CONFIG.appVersion, appBuildCode: ADMIN_CONFIG.appBuildCode }));
  }
  return nativeVersionPromise;
}

let currentUserRef = null;
const recentErrorSignatures = new Set();

/**
 * Initializes global uncaught error listeners for the entire application.
 */
export function initCrashTelemetry(user) {
  currentUserRef = user || auth.currentUser;

  // Uncaught JavaScript exceptions
  window.addEventListener('error', (event) => {
    // Ignore minor cross-origin script errors or browser extension errors
    if (!event.error && !event.message) return;
    if (event.filename && event.filename.includes('extensions::')) return;

    reportCrash({
      message: event.message || 'Unknown window.onerror exception',
      stack: event.error?.stack || null,
      source: event.filename || 'unknown',
      lineno: event.lineno || 0,
      colno: event.colno || 0,
      type: 'uncaught_exception'
    });
  });

  // Unhandled Promise rejections
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const message = typeof reason === 'string' 
      ? reason 
      : (reason?.message || 'Unhandled Promise Rejection');
    const stack = reason?.stack || null;

    reportCrash({
      message,
      stack,
      type: 'unhandled_rejection'
    });
  });
}

/**
 * Updates the user reference when auth state changes
 */
export function setCrashTelemetryUser(user) {
  currentUserRef = user;
}

/**
 * Dispatches a crash report to Firestore with rate-limiting & deduplication
 */
/**
 * Reports nobody can act on, left out so the Quality page shows real problems:
 * - "Script error." with no details: a script from another site failed and the browser hides why.
 * - reCAPTCHA "already been rendered": link-checking bots load several copies of the page script at once.
 */
function isUnactionable({ message, stack, source }) {
  const msg = String(message || '');
  if (/^Script error\.?$/i.test(msg.trim()) && !stack) return true;
  if (/reCAPTCHA has already been rendered/i.test(msg) && /recaptcha/i.test(String(source || '') + String(stack || ''))) return true;
  return false;
}

export async function reportCrash({ message, stack, source, lineno, colno, type = 'error', componentStack = null }) {
  try {
    if (isUnactionable({ message, stack, source })) return;
    const errorSignature = `${message}_${lineno || 0}_${source || ''}`;
    // Deduplicate: Don't flood if the same error fires in a loop within 60 seconds
    if (recentErrorSignatures.has(errorSignature)) {
      return;
    }
    recentErrorSignatures.add(errorSignature);
    setTimeout(() => recentErrorSignatures.delete(errorSignature), 60000);

    const isNative = Capacitor.isNativePlatform();
    const platform = isNative ? Capacitor.getPlatform() : 'web';
    const user = currentUserRef || auth.currentUser;

    const crashData = {
      message: (message || 'Unknown Error').substring(0, 500),
      stack: (stack || componentStack || '').substring(0, 3000),
      source: source || 'bundle',
      lineno: lineno || null,
      colno: colno || null,
      type,
      platform,
      ...(await getAppVersion()),
      url: window.location.href,
      userAgent: navigator.userAgent,
      userId: user?.uid || 'anonymous',
      userEmail: user?.email || 'unauthenticated',
      status: 'unresolved', // unresolved | resolved | dismissed
      timestamp: new Date().toISOString()
    };

    // The local dev server (npm run dev) only logs: test errors never reach the real error list.
    if (import.meta.env.DEV) {
      console.warn('[CrashTelemetry] Not sent from the dev server:', crashData.message);
      return;
    }
    await addDoc(collection(db, 'app_crashes'), crashData);
    console.warn('[CrashTelemetry] App error logged to Firestore:', crashData.message);
  } catch (err) {
    console.error('Failed to report crash to Firestore:', err);
  }
}

/**
 * React Error Boundary Component
 * Wraps critical component trees, prevents white-screen crashes, and reports to Firestore.
 */
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    reportCrash({
      message: error?.message || 'React Component Crash',
      stack: error?.stack || null,
      componentStack: errorInfo?.componentStack || null,
      type: 'react_boundary'
    });
  }

  handleRestart = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#0f172a',
          color: '#f8fafc',
          padding: '24px',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
        }}>
          <div style={{
            maxWidth: '480px',
            backgroundColor: '#1e293b',
            borderRadius: '16px',
            padding: '32px',
            textAlign: 'center',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)'
          }}>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>⚠️</div>
            <h2 style={{ margin: '0 0 12px 0', fontSize: '20px', fontWeight: '700' }}>
              Something went wrong
            </h2>
            <p style={{ margin: '0 0 20px 0', fontSize: '14px', color: '#94a3b8', lineHeight: 1.5 }}>
              A temporary issue occurred. We've automatically logged the error for the developer team.
            </p>
            <button
              onClick={this.handleRestart}
              style={{
                backgroundColor: '#4f46e5',
                color: '#fff',
                border: 'none',
                padding: '12px 24px',
                borderRadius: '8px',
                fontWeight: '600',
                fontSize: '14px',
                cursor: 'pointer'
              }}
            >
              🔄 Reload Planner
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
