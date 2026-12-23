// /premium: the landing page for ads. Pick a plan → sign in → pay → go to the app.
// Works inside Instagram's built-in browser: Android gets a one-tap jump to Chrome (Google sign-in is
// blocked inside Instagram), and everyone can use email sign-in, which the Android app also supports.
import { useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged, GoogleAuthProvider, signInWithPopup,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail,
} from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { reportCrash } from '../services/crashTelemetry';
import './PremiumLanding.css';

const PACKAGE = 'com.fireapps.monthlyplanner';
const RAZORPAY_KEY = 'rzp_live_U9CDbhS30yj42f';
const MONTHLY_INR = 19;
const YEARLY_INR = 129;

// Local testing only: ?lp_ua=ig-android or ?lp_ua=ig-ios pretends to be Instagram's browser (removed from live builds)
const DEV_UA = import.meta.env.DEV ? { 'ig-android': 'Mozilla/5.0 (Linux; Android 14) Instagram 300.0', 'ig-ios': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Instagram 300.0' }[new URLSearchParams(window.location.search).get('lp_ua')] : null;
const ua = DEV_UA || (typeof navigator !== 'undefined' ? navigator.userAgent : '');
const IS_INSTAGRAM = /Instagram/i.test(ua);
const IS_FB_APP = /FBAN|FBAV|FB_IAB|FBIOS/i.test(ua);
const IN_APP = IS_INSTAGRAM || IS_FB_APP;
const IS_ANDROID = /Android/i.test(ua);
const IS_IOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
const APP_NAME = IS_INSTAGRAM ? 'Instagram' : 'Facebook';

// Campaign tags from the ad link (also stored by index.html for sign-up tracking)
function readCampaign() {
  const q = new URLSearchParams(window.location.search);
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem('mp_invite') || '{}') || {}; } catch { /* ignore */ }
  const clean = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  return {
    source: clean(q.get('utm_source') || stored.source) || 'direct',
    medium: clean(q.get('utm_medium') || stored.medium),
    campaign: clean(q.get('utm_campaign') || stored.campaign) || 'none',
  };
}

function playUrl(c) {
  const ref = `utm_source=${c.source}&utm_medium=${c.medium || 'landing'}&utm_campaign=${c.campaign}`;
  return `https://play.google.com/store/apps/details?id=${PACKAGE}&referrer=${encodeURIComponent(ref)}`;
}

// Chrome copy of this page carries lp_via=inapp so its visit isn't counted twice
function chromeIntentUrl() {
  const { host, pathname, search } = window.location;
  const q = new URLSearchParams(search);
  q.set('lp_via', 'inapp');
  return `intent://${host}${pathname}?${q}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(window.location.href)};end`;
}

const CAME_FROM_INAPP = new URLSearchParams(window.location.search).get('lp_via') === 'inapp';

// Instagram/Facebook on Android: try once to reopen the page in Chrome straight away
function jumpToChromeOnce() {
  try {
    if (!IN_APP || !IS_ANDROID || sessionStorage.getItem('mp_lp_jump')) return;
    sessionStorage.setItem('mp_lp_jump', '1');
    setTimeout(() => { window.location.href = chromeIntentUrl(); }, 350);
  } catch { /* the banner button stays as the fallback */ }
}

function PlayBadge({ href, onClick }) {
  return (
    <a className="lp-play-badge" href={href} onClick={onClick} aria-label="Get it on Google Play">
      <svg viewBox="0 0 180 54" width="180" height="54" aria-hidden="true">
        <rect x="0.5" y="0.5" width="179" height="53" rx="9" fill="#000" stroke="#a6a6a6" />
        <g transform="translate(13 11.5)">
          <path d="M1.2 0.6 L15.6 15.5 L1.2 30.4 C0.7 30 0.4 29.3 0.4 28.4 V2.6 C0.4 1.7 0.7 1 1.2 0.6 Z" fill="#00a0ff" />
          <path d="M1.2 0.6 C1.7 0.1 2.6 0 3.6 0.6 L21 10.4 L15.6 15.5 Z" fill="#00f076" />
          <path d="M21 10.4 L26 13.2 C27.8 14.2 27.8 16.8 26 17.8 L21 20.6 L15.6 15.5 Z" fill="#ffc900" />
          <path d="M15.6 15.5 L21 20.6 L3.6 30.4 C2.6 31 1.7 30.9 1.2 30.4 Z" fill="#f6365a" />
        </g>
        <text x="50" y="21" fill="#fff" fontSize="10" fontWeight="600" letterSpacing="0.6" fontFamily="Roboto, Arial, sans-serif">GET IT ON</text>
        <text x="49" y="41" fill="#fff" fontSize="20" fontWeight="500" fontFamily="'Product Sans', Roboto, Arial, sans-serif">Google Play</text>
      </svg>
    </a>
  );
}

// Funnel counts for the admin dashboard (once per step per visit)
function track(step, c) {
  try {
    const key = `mp_lp_${step}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    fetch('/api/lifetime/track', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ step, source: c.source, campaign: c.campaign }),
    }).catch(() => {});
  } catch { /* never block the page */ }
}

async function fetchOffer(user) {
  try {
    const headers = user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {};
    const r = await fetch('/api/lifetime/offer', { headers });
    if (!r.ok) return null;
    const o = await r.json();
    o.daysLeft = o.foundingOpen && o.foundingEndsAt ? Math.max(0, Math.ceil((Date.parse(o.foundingEndsAt) - Date.now()) / 86400000)) : null;
    return o;
  } catch { return null; }
}

async function ensureProfile(user, { name, method }) {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return snap.data();
  const data = {
    email: user.email,
    username: (name || user.displayName || user.email?.split('@')[0] || 'Planner User').trim(),
    dob: '',
    role: 'user',
    createdAt: new Date().toISOString(),
    firstSignUpDate: user.metadata?.creationTime ? new Date(user.metadata.creationTime).toISOString() : new Date().toISOString(),
    signUpMethod: method,
  };
  await setDoc(ref, data);
  return data;
}

const BENEFITS = [
  ['♾️', 'Unlimited habits', 'Track every routine, not just 4.'],
  ['📈', 'Charts & streaks', 'See your pace, streaks and 24 badges.'],
  ['✅', 'Daily task list', 'Today’s to-dos next to your habits.'],
  ['🌙', 'Dark mode', 'Easy on the eyes, day or night.'],
  ['☁️', 'Sync everywhere', 'Android, iPhone browser and computer.'],
];

const FAQ = [
  ['How does ₹19 a month work?', 'You approve autopay once with UPI or a card, and ₹19 is charged each month. Cancel anytime from the menu in the app or website, and you keep Premium until the month you paid for ends.'],
  ['Is Lifetime really a one-time payment?', 'Yes. Lifetime is paid once. No autopay, no renewals, no hidden charges.'],
  ['Does it work on my phone?', 'Yes. Use the Android app from Google Play, or the website on iPhone and computers. Sign in with the same account and Premium is there.'],
  ['I already pay for Yearly. Can I get Lifetime?', 'You can switch to Lifetime at a lower upgrade price. We stop your Yearly renewal for you, so you are never charged twice.'],
  ['Can I get a refund?', 'Email admin@fireapps.in with your registered email and payment details. Each request is reviewed, and approved refunds go back to your original payment method.'],
  ['Is my payment safe?', 'Payments go through Razorpay, a licensed Indian payment gateway. We never see your card or UPI details.'],
];

/** A tiny animated version of the monthly grid, so the page shows the product without screenshots. */
function GridPreview() {
  const habits = ['🏋️ Gym', '💧 Water', '📚 Study', '🧘 Meditate'];
  const pattern = [
    '1101111011101111011111011101',
    '1111110111111011111111111111',
    '1011101110111101110111011111',
    '0110111011011101111011101111',
  ];
  return (
    <div className="lp-grid" aria-hidden="true">
      <div className="lp-grid-head"><span>January 2027</span><span className="lp-grid-streak">🔥 21-day streak</span></div>
      {habits.map((h, r) => (
        <div className="lp-grid-row" key={h}>
          <span className="lp-grid-name">{h}</span>
          <span className="lp-grid-cells">
            {pattern[r].split('').map((v, i) => (
              <i key={i} className={v === '1' ? 'is-on' : ''} style={{ animationDelay: `${(i * 4 + r) * 0.03}s` }} />
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function PremiumLanding() {
  const [campaign] = useState(readCampaign);
  const [user, setUser] = useState(undefined); // undefined = still checking
  const [profileState, setProfileState] = useState({ uid: null, data: null });
  const [offer, setOffer] = useState(null);
  const [plan, setPlan] = useState('monthly'); // the plan last tapped
  const [step, setStep] = useState('offer'); // offer | signin | done
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { tone, text }
  const [waitingSub, setWaitingSub] = useState(false);
  const [emailMode, setEmailMode] = useState(IN_APP ? 'signup' : null); // null | signup | signin
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const pendingPay = useRef(null); // plan to pay for right after sign-in
  const waitingSubRef = useRef(null); // plan waiting for the webhook to switch Premium on
  const signinRef = useRef(null);

  // The profile shown always belongs to the signed-in account
  const profile = user && profileState.uid === user.uid ? profileState.data : null;

  useEffect(() => {
    document.title = `Monthly Planner Premium · ₹${MONTHLY_INR} a month`;
    if (CAME_FROM_INAPP) {
      // Already counted in the in-app browser; tidy the address bar
      const q = new URLSearchParams(window.location.search);
      q.delete('lp_via');
      window.history.replaceState(null, '', `${window.location.pathname}${q.toString() ? `?${q}` : ''}`);
    } else {
      track('view', campaign);
    }
    jumpToChromeOnce();
    return onAuthStateChanged(auth, (u) => setUser(u || null));
  }, [campaign]);

  // Live profile: shows Premium as soon as the payment is confirmed (Monthly and Yearly are switched on by the webhook)
  useEffect(() => {
    if (!user) return undefined;
    return onSnapshot(doc(db, 'users', user.uid), (snap) => {
      const data = snap.exists() ? snap.data() : null;
      setProfileState({ uid: user.uid, data });
      if (waitingSubRef.current && data?.isPremium === true) {
        const bought = waitingSubRef.current;
        waitingSubRef.current = null;
        setWaitingSub(false);
        setStep('done');
        track('paid', campaign);
        track(`paid_${bought}`, campaign);
      }
    }, () => {});
  }, [user, campaign]);

  // Offer (price, seats left, upgrade price for Yearly subscribers)
  useEffect(() => {
    if (user === undefined) return undefined;
    let active = true;
    fetchOffer(user).then((o) => { if (active && o) setOffer(o); });
    return () => { active = false; };
  }, [user]);

  const isLifetime = profile?.isPremium === true && profile?.premiumPlanTier === 'lifetime';
  const isPremium = profile?.isPremium === true;
  const upgrade = Boolean(offer?.canUpgrade);
  const lifetimePrice = upgrade ? offer.upgradeInr : (offer?.priceInr ?? 299);
  const wasPrice = upgrade ? (offer?.priceInr ?? 299) : (offer?.wasInr ?? (offer ? null : 999));
  const daysLeft = offer?.daysLeft ?? null;

  const say = (tone, text) => setNotice({ tone, text });

  const payLifetime = async (isUpgrade) => {
    const token = await auth.currentUser.getIdToken();
    const r = await fetch('/api/lifetime/order', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ kind: isUpgrade ? 'upgrade' : 'lifetime' }),
    });
    const order = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(order.error || `HTTP error ${r.status}`);
    return {
      key: order.keyId || RAZORPAY_KEY, order_id: order.orderId, amount: order.amount, currency: order.currency,
      description: isUpgrade ? 'Lifetime Premium (upgrade from Yearly)' : 'Lifetime Premium · pay once',
      handler: async (payment) => {
        setBusy(true);
        try {
          const t = await auth.currentUser.getIdToken();
          const c = await fetch('/api/lifetime/confirm', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
            body: JSON.stringify({ orderId: payment.razorpay_order_id, paymentId: payment.razorpay_payment_id, signature: payment.razorpay_signature }),
          });
          const out = await c.json().catch(() => ({}));
          if (!c.ok) throw new Error(out.error || `HTTP error ${c.status}`);
          if (out.oldSubscription === 'cancel_failed') say('warn', 'We could not stop your old subscription automatically. Please write to admin@fireapps.in and we will cancel it.');
          track('paid', campaign);
          track('paid_lifetime', campaign);
          setStep('done');
        } catch (e) {
          reportCrash({ message: `Landing Lifetime confirm error: ${e?.message || 'Unknown'}`, stack: e?.stack || null, source: 'PremiumLanding.jsx:confirm', type: 'billing_error' });
          say('info', 'Your payment was received. Premium will switch on within a few minutes. If it does not, write to admin@fireapps.in.');
          setStep('done');
        } finally {
          setBusy(false);
        }
      },
    };
  };

  const paySubscription = async (tier) => {
    const token = await auth.currentUser.getIdToken();
    const r = await fetch('/api/createSubscription', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ planTier: tier, userUid: auth.currentUser.uid }),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok || !out.subscriptionId) throw new Error(out.error || `HTTP error ${r.status}`);
    return {
      key: RAZORPAY_KEY, subscription_id: out.subscriptionId, description: tier === 'monthly' ? `Premium Monthly · ₹${MONTHLY_INR} each month` : 'Premium Yearly · renews each year',
      handler: () => { waitingSubRef.current = tier; setWaitingSub(true); say('info', 'Payment authorised. Switching on Premium…'); },
    };
  };

  // ctx lets the sign-in step pass fresh account details before React state has caught up
  const startPayment = async (ctx = {}) => {
    setNotice(null);
    const chosen = ctx.plan || plan;
    setPlan(chosen);
    if (!auth.currentUser) { pendingPay.current = chosen; setStep('signin'); setTimeout(() => signinRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); return; }
    const o = ctx.offer || offer;
    const hasLifetime = ctx.offer ? Boolean(o?.hasLifetime) : isLifetime;
    const premiumNow = ctx.profile !== undefined ? ctx.profile?.isPremium === true : isPremium;
    if (hasLifetime) { setStep('done'); return; }
    if (chosen !== 'lifetime' && premiumNow) { say('info', 'You already have Premium. Lifetime is the only upgrade from here.'); return; }
    if (!window.Razorpay) { say('error', 'The payment window could not load. Please check your connection and try again.'); return; }
    setBusy(true);
    try {
      const opts = chosen === 'lifetime' ? await payLifetime(Boolean(o?.canUpgrade)) : await paySubscription(chosen);
      track('checkout', campaign);
      track(`checkout_${chosen}`, campaign);
      const rzp = new window.Razorpay({
        ...opts,
        name: 'Monthly Planner Premium',
        image: '/logo.png',
        notes: { firebase_user_uid: auth.currentUser.uid, product: chosen, source: campaign.source, campaign: campaign.campaign },
        prefill: { name: (ctx.profile || profile)?.username || auth.currentUser.displayName || '', email: auth.currentUser.email || '' },
        theme: { color: '#207585' },
      });
      rzp.on('payment.failed', (resp) => {
        const e = resp?.error || {};
        reportCrash({ message: `Landing ${chosen} payment failed: [${e.code || ''}/${e.reason || ''}] ${e.description || 'Unknown'}`, stack: null, source: 'PremiumLanding.jsx:payment.failed', type: 'billing_error' });
        say('error', `Your payment didn't go through${e.description ? `: ${e.description}` : '.'} If money left your account, your bank returns it within 5–7 working days.`);
      });
      rzp.open();
    } catch (e) {
      say('error', e.message || 'Could not start the payment. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  // After sign-in: save the profile first, then (if they came from the plan button) go straight to payment
  const signedIn = async (u, method, name) => {
    const prof = await ensureProfile(u, { name, method });
    track('signin', campaign);
    if (pendingPay.current) {
      const chosen = pendingPay.current;
      pendingPay.current = null;
      const o = await fetchOffer(u);
      if (o) setOffer(o);
      setStep('offer');
      await startPayment({ offer: o, profile: prof, plan: chosen });
    }
  };

  const googleSignIn = async () => {
    setNotice(null); setBusy(true);
    try {
      const res = await signInWithPopup(auth, new GoogleAuthProvider());
      await signedIn(res.user, 'Google OAuth');
    } catch (e) {
      if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') {
        reportCrash({ message: `Landing Google sign-in: [${e.code || ''}] ${e.message || ''}`, stack: e?.stack || null, source: 'PremiumLanding.jsx:google', type: 'auth_error' });
        say('error', IN_APP ? `Google sign-in doesn't work inside ${APP_NAME}. Use email below, or open this page in your browser.` : 'Google sign-in did not finish. Please try again or use email.');
        setEmailMode('signup');
      }
    } finally { setBusy(false); }
  };

  const emailSubmit = async (ev) => {
    ev.preventDefault();
    setNotice(null); setBusy(true);
    const email = form.email.trim();
    try {
      if (emailMode === 'signup') {
        if (!form.name.trim()) throw Object.assign(new Error('Please enter your name.'), { code: 'local' });
        const res = await createUserWithEmailAndPassword(auth, email, form.password);
        await signedIn(res.user, 'Email/Password', form.name);
      } else {
        const res = await signInWithEmailAndPassword(auth, email, form.password);
        await signedIn(res.user, 'Email/Password');
      }
    } catch (e) {
      const msg = {
        local: e.message,
        'auth/email-already-in-use': 'This email already has an account. Switch to “I have an account” and sign in.',
        'auth/invalid-email': 'Please enter a valid email address.',
        'auth/weak-password': 'Password must be at least 6 characters.',
        'auth/invalid-credential': 'Incorrect email or password.',
        'auth/wrong-password': 'Incorrect email or password.',
        'auth/user-not-found': 'No account with this email. Switch to “Create account”.',
        'auth/too-many-requests': 'Too many tries. Please wait a minute and try again.',
      }[e.code];
      say('error', msg || 'Sign-in did not work. Please try again.');
    } finally { setBusy(false); }
  };

  const resetPassword = async () => {
    const email = form.email.trim();
    if (!email) { say('error', 'Type your email first, then tap “Forgot password”.'); return; }
    try { await sendPasswordResetEmail(auth, email); say('info', `We sent a reset link to ${email}.`); }
    catch { say('error', 'Could not send the reset email. Check the address and try again.'); }
  };

  // ── Done: Premium is on; send them to the right place ──
  if (step === 'done' || (isLifetime && step !== 'signin' && user)) {
    const email = user?.email || 'your account';
    const isEmailAccount = user?.providerData?.[0]?.providerId === 'password';
    return (
      <main className="lp lp-done">
        <section className="lp-card lp-done-card">
          <img src="/logo.png" alt="" className="lp-logo" />
          <h1>{isLifetime ? 'Lifetime Premium is yours 🎉' : isPremium ? 'Premium is on 🎉' : 'Almost there…'}</h1>
          <p className="lp-lead">Premium is active on <strong>{email}</strong>.</p>
          {notice && <p className={`lp-notice is-${notice.tone}`} role="status">{notice.text}</p>}
          {IS_ANDROID ? (
            <>
              <PlayBadge href={playUrl(campaign)} onClick={() => track('play', campaign)} />
              <p className="lp-small">Open the app and sign in with <strong>{email}</strong>{isEmailAccount ? ' using “Sign in with email” and the same password' : ' using Google'}. Premium will be there.</p>
              <a className="lp-link" href="/">Or use it in the browser</a>
            </>
          ) : (
            <>
              <a className="lp-cta" href="/">Open Monthly Planner</a>
              <p className="lp-small">{IS_IOS ? 'Tip: in Safari tap Share → “Add to Home Screen” to use it like an app.' : 'You are already signed in. Your habits sync to the Android app too.'}</p>
            </>
          )}
        </section>
      </main>
    );
  }

  const payLocked = busy || waitingSub;
  const lifetimeNote = upgrade ? 'Yearly member price' : 'once, forever';

  return (
    <main className="lp">
      <header className="lp-top">
        <a href="/" className="lp-brand"><img src="/logo.png" alt="" /> Monthly Planner</a>
        {user && <span className="lp-who" title={user.email}>{user.email}</span>}
      </header>

      {IN_APP && IS_ANDROID && !user && (
        <a className="lp-inapp" href={chromeIntentUrl()}>
          <strong>Open in Chrome</strong> for one-tap Google sign-in →
        </a>
      )}

      <section className="lp-hero">
        <span className="lp-kicker">🎯 New year, one simple grid</span>
        <h1>Build habits that last all year.</h1>
        <p className="lp-lead">See your whole month at a glance. Tick off habits, keep streaks, and stay on track well past January.</p>
      </section>

      <section className="lp-card" aria-labelledby="lp-plans-title">
        <h2 id="lp-plans-title">{isPremium ? 'Keep Premium forever' : 'Get Premium'}</h2>
        {isPremium ? (
          <button type="button" className="lp-cta" onClick={() => startPayment({ plan: 'lifetime' })} disabled={payLocked}>
            {busy ? 'Opening payment…' : `Get Lifetime · ₹${lifetimePrice} once`}
          </button>
        ) : (
          <>
            <button type="button" className="lp-deal" onClick={() => startPayment({ plan: 'monthly' })} disabled={payLocked}>
              <span className="lp-deal-flag">Special deal</span>
              <span className="lp-deal-price">₹{MONTHLY_INR}<small>/ month</small></span>
              <span className="lp-deal-go">{waitingSub ? 'Switching on Premium…' : busy ? 'Opening payment…' : 'Start Premium now →'}</span>
            </button>
            <p className="lp-small lp-center lp-deal-note">Everything in Premium · renews monthly · cancel anytime</p>
            <div className="lp-alt">
              <button type="button" onClick={() => startPayment({ plan: 'yearly' })} disabled={payLocked}>
                <strong>₹{YEARLY_INR}<small> / year</small></strong><span>Yearly</span>
              </button>
              <button type="button" onClick={() => startPayment({ plan: 'lifetime' })} disabled={payLocked}>
                <strong>₹{lifetimePrice}{wasPrice ? <s>₹{wasPrice}</s> : null}</strong><span>Lifetime · {lifetimeNote}</span>
              </button>
            </div>
          </>
        )}
        {offer?.foundingOpen && !upgrade && (
          <p className="lp-small lp-center">Lifetime early bird price: {daysLeft} day{daysLeft === 1 ? '' : 's'} left</p>
        )}
        {notice && step === 'offer' && <p className={`lp-notice is-${notice.tone}`} role="status">{notice.text}</p>}
        <p className="lp-small lp-center">UPI, cards and net banking via Razorpay · {user ? `Signed in as ${user.email}` : 'You’ll create a free account first'}</p>
        <a className="lp-link" href={IS_ANDROID ? playUrl(campaign) : '/'} onClick={IS_ANDROID ? () => track('play', campaign) : undefined}>Or try it free first</a>
      </section>

      {step !== 'signin' && <GridPreview />}

      {step === 'signin' && !user && (
        <section className="lp-card lp-signin" ref={signinRef} aria-labelledby="lp-signin-title">
          <h2 id="lp-signin-title">Create your account</h2>
          <p className="lp-small">Your Premium is saved to this account. Use the same account in the app.</p>
          {notice && <p className={`lp-notice is-${notice.tone}`} role="status">{notice.text}</p>}

          {IN_APP && IS_ANDROID && (
            <>
              <a className="lp-cta" href={chromeIntentUrl()}>Continue in Chrome</a>
              <p className="lp-small lp-center">One-tap Google sign-in works there. Or create an account with email below.</p>
            </>
          )}
          {!IN_APP && (
            <button type="button" className="lp-google" onClick={googleSignIn} disabled={busy}>
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              Continue with Google
            </button>
          )}
          {IN_APP && IS_IOS && (
            <p className="lp-hint">Want Google sign-in? Tap <strong>•••</strong> at the top → <strong>Open in external browser</strong>. Or use email below.</p>
          )}

          {emailMode ? (
            <form className="lp-form" onSubmit={emailSubmit}>
              <div className="lp-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={emailMode === 'signup'} className={emailMode === 'signup' ? 'is-on' : ''} onClick={() => setEmailMode('signup')}>Create account</button>
                <button type="button" role="tab" aria-selected={emailMode === 'signin'} className={emailMode === 'signin' ? 'is-on' : ''} onClick={() => setEmailMode('signin')}>I have an account</button>
              </div>
              {emailMode === 'signup' && (
                <label>Your name<input type="text" autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={60} /></label>
              )}
              <label>Email<input type="email" autoComplete="email" inputMode="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
              <label>Password<input type="password" autoComplete={emailMode === 'signup' ? 'new-password' : 'current-password'} minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></label>
              {emailMode === 'signup' && <p className="lp-small">At least 6 characters. You’ll use this email and password to sign in to the app.</p>}
              <button type="submit" className={IN_APP && IS_ANDROID ? 'lp-secondary' : 'lp-cta'} disabled={busy}>
                {busy ? 'Please wait…' : emailMode === 'signup' ? 'Create account & continue' : 'Sign in & continue'}
              </button>
              {emailMode === 'signin' && <button type="button" className="lp-link" onClick={resetPassword}>Forgot password?</button>}
            </form>
          ) : (
            <button type="button" className="lp-link" onClick={() => setEmailMode('signup')}>Use email instead</button>
          )}
        </section>
      )}

      <section className="lp-card">
        <h2>Everything in Premium</h2>
        <ul className="lp-benefits">
          {BENEFITS.map(([icon, t, s]) => <li key={t}><span aria-hidden="true">{icon}</span><div><strong>{t}</strong><p>{s}</p></div></li>)}
        </ul>
        <p className="lp-small">Free plan: up to 4 habits, forever.</p>
      </section>

      <section className="lp-card">
        <h2>Questions</h2>
        <div className="lp-faq">
          {FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>

      <footer className="lp-foot">
        <a href={IS_ANDROID ? playUrl(campaign) : '/'} onClick={IS_ANDROID ? () => track('play', campaign) : undefined}>Try it free first</a>
        <span>·</span><a href="/terms/index.html">Terms</a>
        <span>·</span><a href="/privacy/index.html">Privacy</a>
        <span>·</span><a href="mailto:admin@fireapps.in">admin@fireapps.in</a>
      </footer>
    </main>
  );
}
