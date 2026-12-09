# Google Play Developer API & Reporting API Setup Guide

This guide walks you through connecting your Google Play Developer Console account with your Firebase project (`my-monthly-planner-ab3ab`) so your Admin Dashboard can fetch live install stats, reviews, crash rates, and reply to user feedback automatically.

---

## Overview of Steps
1. Link your Google Cloud project to Google Play Console.
2. Enable the required Google APIs in Google Cloud Console.
3. Create a dedicated Service Account and generate a JSON key.
4. Grant the Service Account permissions inside Google Play Console.
5. Configure Firebase Functions environment variables with the Service Account credentials.

---

## Step 1: Link Google Cloud Project in Play Console
1. Open the [Google Play Console](https://play.google.com/console).
2. In the left navigation menu, navigate to **Developer account** > **API access** (or **Settings** > **Developer account** > **API access**).
3. If this is your first time:
   - Click **Choose a project to link** or **Link existing Google Cloud project**.
   - Select your existing Firebase project: `my-monthly-planner-ab3ab`.
   - Click **Link project**.

---

## Step 2: Enable Required APIs in Google Cloud Console
1. Open the [Google Cloud Console API Library](https://console.cloud.google.com/apis/library?project=my-monthly-planner-ab3ab).
2. Search for and enable each of the following APIs:
   - **Google Play Android Developer API** (`androidpublisher.googleapis.com`)
   - **Google Play Developer Reporting API** (`playdeveloperreporting.googleapis.com`)
   - **Google Analytics Data API** (optional, for advanced GA4 sessions & real-time telemetry)
3. Click **Enable** on each API page.

---

## Step 3: Create a Service Account and Generate JSON Key
1. In Google Cloud Console, navigate to **IAM & Admin** > **Service Accounts** ([Direct Link](https://console.cloud.google.com/iam-admin/serviceaccounts?project=my-monthly-planner-ab3ab)).
2. Click **+ Create Service Account**.
   - **Service account name:** `play-console-dashboard-sync`
   - **Service account ID:** `play-console-dashboard-sync`
   - **Description:** `Service account for Monthly Planner Admin Dashboard Play API sync`
3. Click **Create and Continue**.
4. (Optional) For project role, you can assign **Viewer** or leave blank (the real permissions will be granted in Play Console in Step 4).
5. Click **Done**.
6. Find the newly created service account in the list, click its **Actions** menu (three dots) > **Manage keys**.
7. Click **Add Key** > **Create new key**.
8. Select **JSON** format and click **Create**.
9. The `.json` private key file will download to your computer.
   > ⚠️ **CRITICAL SECURITY RULE:** Never commit this JSON key file to Git or put it in `public/` or `dist/`. Keep it secure.

---

## Step 4: Grant Permissions in Google Play Console
1. Return to the [Google Play Console](https://play.google.com/console).
2. Go to **Users and permissions** (or **API access** > find the Service Account under Service accounts).
3. Click **Invite new users** (or click **Manage permissions** next to your service account email):
   - **Email address:** paste the service account email (e.g. `play-console-dashboard-sync@my-monthly-planner-ab3ab.iam.gserviceaccount.com`).
4. Under **App permissions**:
   - Add your app: `com.fireapps.monthlyplanner`.
5. Under **Account permissions / App permissions**, ensure the following boxes are checked:
   - ✅ **View app information and download bulk reports (read-only)**
   - ✅ **View financial data, orders, and cancellation survey responses** (if viewing revenue/refunds)
   - ✅ **Manage orders and subscriptions**
   - ✅ **Reply to reviews**
   - ✅ **View quality information in Play Console (Android vitals, crashes, ANRs)**
   - ✅ **Release to production, exclude devices, and use Play App Signing** (or view releases)
6. Click **Invite user** / **Save changes**.

---

## Step 5: Configure Firebase Functions Environment Variables
Your Cloud Functions read the service account from the `PLAY_SERVICE_ACCOUNT_JSON` environment variable.

### Option A: Set via Firebase CLI Secret / Config
You can minify the downloaded JSON key onto a single line and configure it in your `functions/.env` file:

```bash
# In functions/.env
PLAY_PACKAGE_NAME=com.fireapps.monthlyplanner
PLAY_SERVICE_ACCOUNT_JSON={"type":"service_account","project_id":"my-monthly-planner-ab3ab",...}
```

Or deploy as a secure Firebase Secret:
```bash
firebase functions:secrets:set PLAY_SERVICE_ACCOUNT_JSON
# Paste the content of your JSON key file when prompted
```

### Option B: Local File Reference (Server-Side Only)
Place the JSON file in `functions/service-account.json` (ensure it is listed in `.gitignore`!) and set:
```bash
PLAY_SERVICE_ACCOUNT_JSON=./service-account.json
```

---

## Step 6: Deploy & Verify Live Sync
1. Deploy your updated Cloud Functions:
   ```bash
   npx firebase deploy --only functions
   ```
2. Open your Admin Dashboard:
   - Local: `http://localhost:5173/admin`
   - Production: `https://monthlyplanner.fireapps.in/admin`
3. Click **⚡ Sync Play Console**.
4. The status badge will change to **Play Console Live Sync Active (Green)**, and recent reviews and store vitals will populate live directly from Google Play!
