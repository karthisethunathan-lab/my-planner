import { useEffect, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from '../firebase';
import './AdminGuard.css';

/**
 * Gate for /admin. Admin access comes only from the account's `admin` custom claim
 * (userRole === 'admin', worked out in App.jsx). The server also insists on a Google
 * sign-in, so an admin signed in with a password is asked to continue with Google.
 * Kept small and free of dashboard imports: non-admins never download the dashboard.
 */
export default function AdminGuard({ user, userRole, children, onExitToPlanner }) {
  const [provider, setProvider] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (userRole !== 'admin') return;
    let alive = true;
    user.getIdTokenResult()
      .then(r => { if (alive) setProvider(r.signInProvider || 'unknown'); })
      .catch(() => { if (alive) setProvider('unknown'); });
    return () => { alive = false; };
  }, [user, userRole]);

  const continueWithGoogle = async () => {
    setBusy(true); setError('');
    try {
      const gp = new GoogleAuthProvider();
      gp.setCustomParameters({ login_hint: user.email || '', prompt: 'select_account' });
      const result = await signInWithPopup(auth, gp);
      if (result.user.uid !== user.uid) {
        setError('That Google account is not the admin account.');
        return;
      }
      const r = await result.user.getIdTokenResult(true);
      setProvider(r.signInProvider || 'unknown');
    } catch (err) {
      if (err?.code !== 'auth/popup-closed-by-user') setError('Google sign-in did not finish. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (userRole !== 'admin') {
    return (
      <div className="ad-gate">
        <div className="ad-gate-card">
          <h1>No admin access</h1>
          <p>This account can't open the admin dashboard.</p>
          <button className="ad-gate-btn" onClick={onExitToPlanner}>Back to Monthly Planner</button>
        </div>
      </div>
    );
  }

  if (provider === null) {
    return <div className="ad-gate"><div className="ad-gate-card"><p>Checking access…</p></div></div>;
  }

  if (provider !== 'google.com') {
    return (
      <div className="ad-gate">
        <div className="ad-gate-card">
          <h1>Continue with Google</h1>
          <p>For security, the admin dashboard needs a Google sign-in, so your Google account's 2-Step Verification protects it.</p>
          <button className="ad-gate-btn" onClick={continueWithGoogle} disabled={busy}>
            {busy ? 'Opening Google…' : 'Continue with Google'}
          </button>
          {error && <p className="ad-gate-error">{error}</p>}
          <button className="ad-gate-link" onClick={onExitToPlanner}>Back to Monthly Planner</button>
        </div>
      </div>
    );
  }

  return children;
}
