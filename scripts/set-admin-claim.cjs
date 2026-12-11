/**
 * Grants or removes dashboard admin access. The admin flag lives in the account's Firebase
 * custom claims, which only a server with the service account can set.
 *
 *   node scripts/set-admin-claim.cjs <email> [grant|revoke]
 *
 * The person must sign out and back in (or wait up to an hour) for the change to apply.
 */
const path = require("path");
const fnDir = path.join(__dirname, "..", "functions");
const admin = require(path.join(fnDir, "node_modules", "firebase-admin"));
admin.initializeApp({ credential: admin.credential.cert(require(path.join(fnDir, "service-account.json"))) });

(async () => {
  const [email, action = "grant"] = process.argv.slice(2);
  if (!email || !["grant", "revoke"].includes(action)) {
    console.error("Usage: node scripts/set-admin-claim.cjs <email> [grant|revoke]");
    process.exit(1);
  }
  const user = await admin.auth().getUserByEmail(email);
  if (action === "grant" && !user.emailVerified) throw new Error("Email is not verified; refusing to grant admin.");
  const claims = { ...(user.customClaims || {}) };
  if (action === "grant") claims.admin = true; else delete claims.admin;
  await admin.auth().setCustomUserClaims(user.uid, claims);
  await admin.firestore().collection("admin_audit").add({
    action: action === "grant" ? "admin.grant" : "admin.revoke",
    actor: "cli", target: user.uid, at: new Date().toISOString(),
  });
  console.log(`${action === "grant" ? "Granted" : "Revoked"} admin for uid ${user.uid}`);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
