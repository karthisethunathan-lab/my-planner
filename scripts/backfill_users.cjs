/**
 * scripts/backfill_users.cjs
 * One-time backfill/migration script for existing users:
 * - Populates `signUpMethod` ('Email/Password' or 'Google OAuth') derived from Auth providerData
 * - Populates `firstSignUpDate` derived from Auth user creation timestamp or doc createdAt
 * - Assigns `role: 'admin'` for allowlisted admin emails (karthisethunathan@gmail.com, admin@fireapps.in)
 * 
 * Usage:
 *   node scripts/backfill_users.cjs
 */

const path = require("path");
// Require firebase-admin from functions directory
const admin = require(path.join(__dirname, "../functions/node_modules/firebase-admin"));

const ADMIN_EMAILS = [
  "karthisethunathan@gmail.com",
  "admin@fireapps.in"
];

// Support passing service account JSON file as first argument
const saArg = process.argv[2];
if (saArg && require("fs").existsSync(saArg)) {
  const sa = require(path.resolve(saArg));
  admin.initializeApp({
    credential: admin.credential.cert(sa),
    projectId: "my-monthly-planner-ab3ab"
  });
} else if (!admin.apps.length) {
  try {
    admin.initializeApp({
      projectId: "my-monthly-planner-ab3ab"
    });
  } catch (e) {
    admin.initializeApp();
  }
}

const db = admin.firestore();
const auth = admin.auth();

async function runBackfill() {
  console.log("==========================================");
  console.log(" Starting User Backfill & Data Migration ");
  console.log("==========================================");

  let processedCount = 0;
  let updatedCount = 0;
  let adminAssignedCount = 0;

  try {
    // 1. Fetch all Firestore user documents
    const usersSnap = await db.collection("users").get();
    console.log(`Found ${usersSnap.size} user documents in Firestore.`);

    for (const docSnap of usersSnap.docs) {
      processedCount++;
      const uid = docSnap.id;
      const data = docSnap.data();

      let updates = {};
      let authUser = null;

      try {
        authUser = await auth.getUser(uid);
      } catch (authErr) {
        // If user not in Firebase Auth, proceed with document data fallback
        console.warn(`User ${uid} not found in Firebase Auth: ${authErr.message}`);
      }

      // Determine signUpMethod
      if (!data.signUpMethod) {
        if (authUser && authUser.providerData && authUser.providerData.length > 0) {
          const providerId = authUser.providerData[0].providerId;
          if (providerId === "google.com") {
            updates.signUpMethod = "Google OAuth";
          } else if (providerId === "password") {
            updates.signUpMethod = "Email/Password";
          } else {
            updates.signUpMethod = `OAuth (${providerId})`;
          }
        } else {
          // Fallback based on profilePic or email domain
          if (data.profilePic && data.profilePic.includes("googleusercontent")) {
            updates.signUpMethod = "Google OAuth";
          } else {
            updates.signUpMethod = "Email/Password";
          }
        }
      }

      // Determine firstSignUpDate
      if (!data.firstSignUpDate) {
        if (authUser && authUser.metadata && authUser.metadata.creationTime) {
          updates.firstSignUpDate = new Date(authUser.metadata.creationTime).toISOString();
        } else if (data.createdAt) {
          updates.firstSignUpDate = data.createdAt;
        } else {
          updates.firstSignUpDate = new Date().toISOString();
        }
      }

      // Ensure lastActive exists
      if (!data.lastActive) {
        updates.lastActive = data.createdAt || updates.firstSignUpDate || new Date().toISOString();
      }

      // Check admin status
      const userEmail = (data.email || (authUser && authUser.email) || "").toLowerCase();
      if (ADMIN_EMAILS.includes(userEmail) && data.role !== "admin") {
        updates.role = "admin";
        adminAssignedCount++;
        // Also set custom claim if possible
        if (authUser) {
          try {
            await auth.setCustomUserClaims(uid, { admin: true });
            console.log(`Assigned custom claim admin:true to ${userEmail} (${uid})`);
          } catch (claimErr) {
            console.warn(`Failed setting custom claim on ${uid}:`, claimErr.message);
          }
        }
      }

      if (Object.keys(updates).length > 0) {
        await docSnap.ref.update(updates);
        updatedCount++;
        console.log(`[OK] Updated ${uid} (${userEmail || "no-email"}):`, updates);
      }
    }

    console.log("==========================================");
    console.log(" Migration Complete! ");
    console.log(` Total processed: ${processedCount}`);
    console.log(` Total updated: ${updatedCount}`);
    console.log(` Admins configured: ${adminAssignedCount}`);
    console.log("==========================================");
  } catch (error) {
    console.error("Migration failed with error:", error);
    process.exit(1);
  }
}

runBackfill().then(() => {
  process.exit(0);
});
