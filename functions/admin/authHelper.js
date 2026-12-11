const admin = require("firebase-admin");

/** A risky action needs a sign-in no older than this (seconds). */
const RECENT_LOGIN_SECONDS = 5 * 60;

function httpError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  return error;
}

/**
 * Validates that an incoming HTTP request comes from a dashboard admin.
 * The only way to be an admin is the `admin: true` custom claim, set by
 * scripts/set-admin-claim.cjs with the service account. The claim only counts with a
 * verified email and a Google sign-in (so the Google account's 2-Step Verification applies).
 * Error messages are deliberately generic: they never echo the caller's email.
 *
 * @param {import("firebase-functions/v2/https").Request} req
 * @returns {Promise<admin.auth.DecodedIdToken>}
 */
async function verifyAdmin(req) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    throw httpError(401, "Not signed in.", "unauthenticated");
  }
  const idToken = authHeader.slice(7).trim();

  let decodedToken;
  try {
    // checkRevoked: a signed-out or disabled admin session stops working at once
    decodedToken = await admin.auth().verifyIdToken(idToken, true);
  } catch {
    throw httpError(401, "Your session has expired. Sign in again.", "unauthenticated");
  }

  if (decodedToken.admin !== true || decodedToken.email_verified !== true) {
    throw httpError(403, "This account does not have admin access.", "forbidden");
  }
  if (decodedToken.firebase?.sign_in_provider !== "google.com") {
    throw httpError(403, "Sign in with Google to use the admin dashboard.", "google_required");
  }
  return decodedToken;
}

/**
 * For risky actions (sending notifications, changing premium): the admin must have
 * signed in within the last few minutes. The dashboard then asks to sign in again.
 */
function requireRecentLogin(decodedToken) {
  const age = Math.floor(Date.now() / 1000) - (decodedToken.auth_time || 0);
  if (age > RECENT_LOGIN_SECONDS) {
    throw httpError(401, "Please confirm it's you: sign in again to do this.", "reauth_required");
  }
}

/**
 * Records an admin action in admin_audit. Only the server writes there (rules deny
 * client writes), so the log can't be edited from the dashboard.
 */
async function auditLog(decodedToken, action, details = {}) {
  try {
    await admin.firestore().collection("admin_audit").add({
      action,
      actor: decodedToken.uid,
      at: new Date().toISOString(),
      details,
    });
  } catch (err) {
    console.error("auditLog failed:", action, err.message);
  }
}

module.exports = {
  verifyAdmin,
  requireRecentLogin,
  auditLog,
  RECENT_LOGIN_SECONDS,
};
