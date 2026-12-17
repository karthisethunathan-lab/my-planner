// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "firebase/firestore";
import { getAuth } from "firebase/auth";
import { getFunctions } from "firebase/functions";
import { initializeAppCheck, ReCaptchaEnterpriseProvider, CustomProvider } from "firebase/app-check";
import { FirebaseAppCheck } from "@capacitor-firebase/app-check";
import { Capacitor } from "@capacitor/core";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyDy2bpHvn3FBeJxJVjxL5gtQ0hEFVMtqXk",
  authDomain: "my-monthly-planner-ab3ab.firebaseapp.com",
  projectId: "my-monthly-planner-ab3ab",
  storageBucket: "my-monthly-planner-ab3ab.firebasestorage.app",
  messagingSenderId: "187056949459",
  appId: "1:187056949459:web:f04d1f97e7a54b81396c26",
  measurementId: "G-30HP0QM7W6"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
getAnalytics(app);

// App Check: proves requests come from our real website or our real Android app.
// - Website: reCAPTCHA Enterprise (invisible). Skipped on the local dev server, where
//   reCAPTCHA cannot vouch for localhost.
// - Android: Play Integrity, through the native @capacitor-firebase/app-check plugin.
//   The web layer inside the app asks the native side for each token.
// Tokens are fetched only when a Firebase request needs one (no auto-refresh), so
// visitors who never sign in, such as ad traffic on /premium, cost no reCAPTCHA checks.
// If App Check fails, requests still go out without a token (fine while unenforced).
const APP_CHECK_SITE_KEY = "6LfJfUUuAAAAADRP2P7IOSbl6SqrnIfRhvRMCjfk";
try {
  if (Capacitor.isNativePlatform()) {
    let nativeReady = null;
    const startNative = () => {
      nativeReady = nativeReady || FirebaseAppCheck.initialize({ isTokenAutoRefreshEnabled: true }).catch((e) => {
        nativeReady = null;
        throw e;
      });
      return nativeReady;
    };
    initializeAppCheck(app, {
      provider: new CustomProvider({
        getToken: async () => {
          await startNative();
          const { token, expireTimeMillis } = await FirebaseAppCheck.getToken();
          return { token, expireTimeMillis: expireTimeMillis || Date.now() + 30 * 60 * 1000 };
        },
      }),
      isTokenAutoRefreshEnabled: false,
    });
  } else if (!import.meta.env.DEV && !window.__mpAppCheckStarted && !document.getElementById("fire_app_check_[DEFAULT]")) {
    // The guard: some link checkers (e.g. Facebook's) load several copies of this script into one page.
    // A second start would ask reCAPTCHA to render into the same element and throw. The flag lives on
    // window, so every copy sees it, and it is set before starting, so copies running together see it too.
    window.__mpAppCheckStarted = true;
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY),
      isTokenAutoRefreshEnabled: false,
    });
  }
} catch (e) {
  console.warn("App Check not started:", e?.message || e);
}

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
});
export const auth = getAuth(app);
export const functions = getFunctions(app);