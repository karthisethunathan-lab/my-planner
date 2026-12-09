# Project Instructions & Permanent Decisions: Monthly Planner

## 1. APK Hosting & Distribution Rule (CRITICAL)
- **NEVER** upload, place, or bundle Android `.apk` files inside `public/` or `dist/` for Firebase Hosting deployment.
- Large APK files (~120MB+) consume Firebase Hosting storage and download bandwidth, risking extra charges under the Firebase Blaze plan.
- **ALWAYS** distribute APK files via **GitHub Releases** (`https://github.com/karthisethunathan-lab/my-planner/releases/download/vX.Y.Z/monthlyplanner.apk`).
- GitHub Releases provides 100% free, unlimited bandwidth and storage for public repositories.
- Keep Firebase Hosting strictly for the lightweight static web application bundle (~1-2MB).

## 2. Authentication Architecture
- **Mobile App (Android / Capacitor):**
  - Use `@capacitor-firebase/authentication` for native Google 1-tap authentication.
  - Web popup OAuth flows (`signInWithPopup`) must not be used on native Android because WebViews do not share `sessionStorage` with external Chrome, triggering `auth/missing-initial-state` errors.
  - Keep `android/app/google-services.json` updated with the valid SHA-1 debug and release fingerprints in Firebase Console.
- **Web App (monthlyplanner.fireapps.in / monthlyplanner.web.app):**
  - Use standard `signInWithPopup(auth, provider)` in browser environments.
  - Any custom domain must remain whitelisted in Firebase Console -> Authentication -> Settings -> Authorized Domains.

## 3. Build & Deployment Commands
- **Web Build:** `npm run build`
- **Firebase Hosting Deploy:** `npx firebase deploy --only hosting`
- **Android Sync:** `npx cap sync android`
- **Android Compile:** `$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"; ./gradlew assembleDebug`

## 4. AAB Release Bundle Generation & Archiving Rule (CRITICAL)
- **ALWAYS ASK FIRST:** **NEVER** compile or build an Android `.aab` bundle file automatically without explicit user permission. Always ask the user first before running `./gradlew bundleRelease`.
- **PRESERVE ALL VERSIONS (NO OVERWRITING):** Once permission is granted and a new `.aab` is created, **NEVER** overwrite previous version files.
- **Dedicated Version Folders:** Always copy and archive each newly built bundle into its own dedicated versioned folder under `releases/aab/v<versionName>_vc<versionCode>/` (e.g., `releases/aab/v1.0.4_vc5/app-release.aab`).
- Keep all release archives strictly inside `releases/` (never inside `public/` or `dist/` per Rule 1).
