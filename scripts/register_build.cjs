/**
 * scripts/register_build.cjs
 * Detects new Android release build, parses versionName/versionCode from build.gradle,
 * inspects releases/ folder for artifacts, and registers the build in Firestore `builds` collection.
 * 
 * Usage:
 *   node scripts/register_build.cjs "Optional release notes here"
 */

const fs = require("fs");
const path = require("path");

// Require firebase-admin from functions directory
const admin = require(path.join(__dirname, "../functions/node_modules/firebase-admin"));

// 1. Parse android/app/build.gradle
const buildGradlePath = path.join(__dirname, "../android/app/build.gradle");
if (!fs.existsSync(buildGradlePath)) {
  console.error("build.gradle not found at:", buildGradlePath);
  process.exit(1);
}

const buildGradleContent = fs.readFileSync(buildGradlePath, "utf-8");

const versionCodeMatch = buildGradleContent.match(/versionCode\s+(\d+)/);
const versionNameMatch = buildGradleContent.match(/versionName\s+["']([^"']+)["']/);

if (!versionCodeMatch || !versionNameMatch) {
  console.error("Could not parse versionCode or versionName from build.gradle");
  process.exit(1);
}

const versionCode = parseInt(versionCodeMatch[1], 10);
const versionName = versionNameMatch[1];
const releaseNotes = process.argv.slice(2).join(" ") || `Release build v${versionName} (vc${versionCode})`;

console.log("==========================================");
console.log(` Registering Build: v${versionName} (Code: ${versionCode}) `);
console.log("==========================================");

// 2. Scan releases/ directory for latest .aab or .apk artifact
const releasesDir = path.join(__dirname, "../releases");
let artifactFileName = "app-release.aab";
let artifactFileSize = "Unknown";
let artifactPath = null;

if (fs.existsSync(releasesDir)) {
  function findArtifacts(dir) {
    let results = [];
    const files = fs.readdirSync(dir);
    for (const f of files) {
      const full = path.join(dir, f);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        results = results.concat(findArtifacts(full));
      } else if (f.endsWith(".aab") || f.endsWith(".apk")) {
        results.push({ name: f, full, size: stat.size, mtime: stat.mtime });
      }
    }
    return results;
  }

  const artifacts = findArtifacts(releasesDir);
  if (artifacts.length > 0) {
    // Sort by mtime descending
    artifacts.sort((a, b) => b.mtime - a.mtime);
    const latest = artifacts[0];
    artifactFileName = latest.name;
    artifactPath = latest.full;
    artifactFileSize = (latest.size / (1024 * 1024)).toFixed(2) + " MB";
  }
}

console.log(`Artifact: ${artifactFileName} (${artifactFileSize})`);
console.log(`Notes: "${releaseNotes}"`);

// 3. Save to releases/builds_manifest.json (local log)
const manifestPath = path.join(releasesDir, "builds_manifest.json");
let manifestList = [];
if (fs.existsSync(manifestPath)) {
  try {
    manifestList = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
  } catch (e) {
    manifestList = [];
  }
}

const buildRecord = {
  versionName,
  versionCode,
  notes: releaseNotes,
  fileName: artifactFileName,
  fileSize: artifactFileSize,
  playTrack: "production",
  status: "built",
  timestamp: new Date().toISOString()
};

// Add or update entry
manifestList = [buildRecord, ...manifestList.filter(b => b.versionCode !== versionCode)];
fs.writeFileSync(manifestPath, JSON.stringify(manifestList, null, 2), "utf-8");
console.log(`[LOCAL SAVED] Written to releases/builds_manifest.json`);

// 4. Initialize Firebase Admin and sync to Firestore `builds` collection if credentials available
if (!admin.apps.length) {
  try {
    admin.initializeApp({
      projectId: "my-monthly-planner-ab3ab"
    });
  } catch (e) {
    admin.initializeApp();
  }
}

const db = admin.firestore();

async function registerBuild() {
  try {
    const docRef = await db.collection("builds").add(buildRecord);
    console.log(`[FIRESTORE SYNC] Build registered with Document ID: ${docRef.id}`);
  } catch (err) {
    console.log(`[NOTE] Firestore cloud sync skipped (${err.message.split('\n')[0]}). Build is preserved in local builds_manifest.json.`);
  }
  console.log("==========================================");
}

registerBuild().then(() => {
  process.exit(0);
});
