# Monthly Planner & Habit Tracker

A comprehensive monthly matrix planner, habit tracker, and workout companion built with React 19, Vite, Firebase Firestore, and Capacitor Android.

---

## Admin Dashboard (`/admin`)

The owner Admin Dashboard provides real-time monitoring of Google Play Store vitals, customer reviews, user subscriptions, traffic engagement metrics, native push notification broadcasting, and release build tracking.

### 1. Access Control
Access to `/admin` is restricted strictly to authorized administrators:
- **Admin Allowlist:** a fixed list of verified owner emails (see `functions/admin/authHelper.js`)
- **Server Enforcement:** Firestore security rules and Cloud Functions ID-token verification block non-admins from reading/writing admin collections and sending push notifications.

### 2. Dashboard Features
1. **Google Play Overview:** Installs, active installs, uninstalls, 4.8★ ratings, crash/ANR rates, and current production release version.
2. **Customer Reviews:** Permanent archive of user reviews with filters and in-app developer response tool via `reviews.reply`.
3. **Users Management:** All / Premium / Free user tabs, search, sorting, pagination, CSV export, and slide-out profile drawer.
4. **Traffic Analytics:** Recharts visualizations for signups over time, DAU/WAU/MAU stickiness, auth method breakdown, and app version adoption.
5. **Push Notifications:** Dispatch native Android FCM push notifications and in-app alerts with confirmation modals and audience segmentation.
6. **Version & Build Tracking:** Compares local release builds against Google Play production tracks with instant "Upload to Play Console" shortcut.

---

## Build & Run Instructions

### Development Server
```bash
npm run dev
```
Open `http://localhost:5173/admin` to view the Admin Dashboard.

### Build Web App
```bash
npm run build
```

### Deploy to Firebase Hosting & Functions
```bash
# Deploy Hosting (Dashboard & Web App)
npx firebase deploy --only hosting

# Deploy Security Rules
npx firebase deploy --only firestore:rules

# Deploy Cloud Functions
npx firebase deploy --only functions
```

### Register a New Android Release Build
After generating an Android APK or AAB release:
```bash
npm run register-build "Release notes describing the new version"
```
This automatically parses `versionName` and `versionCode` from `android/app/build.gradle`, detects artifacts in `releases/`, and logs the build to the dashboard.

### Run One-Time User Data Migration
To backfill `signUpMethod` (Google OAuth vs Email) and `firstSignUpDate` on existing accounts:
```bash
npm run backfill-users
```

---

## Google Play API Integration
To connect live Google Play Console stats and review replies, follow the step-by-step instructions in [SETUP_PLAY_API.md](./SETUP_PLAY_API.md).
