const admin = require("firebase-admin");

const ADMIN_EMAILS = [
  "karthisethunathan@gmail.com",
  "admin@fireapps.in"
];

/**
 * Validates that an incoming HTTP request is authenticated by an authorized admin.
 * Throws an Error with statusCode if unauthorized.
 * 
 * @param {import("firebase-functions/v2/https").Request} req
 * @returns {Promise<admin.auth.DecodedIdToken>}
 */
async function verifyAdmin(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    const error = new Error("Missing or malformed Authorization header. Expected 'Bearer <token>'.");
    error.statusCode = 401;
    throw error;
  }

  const idToken = authHeader.split("Bearer ")[1].trim();

  let decodedToken;
  try {
    decodedToken = await admin.auth().verifyIdToken(idToken);
  } catch (err) {
    const error = new Error("Invalid or expired Firebase ID token: " + err.message);
    error.statusCode = 401;
    throw error;
  }

  const email = (decodedToken.email || "").toLowerCase();
  const hasAdminClaim = decodedToken.admin === true;
  // Only trust the email allowlist when the email is verified; otherwise anyone could
  // register an unclaimed admin address with email/password sign-up.
  const isAllowlisted = decodedToken.email_verified === true && ADMIN_EMAILS.includes(email);

  if (isAllowlisted || hasAdminClaim) {
    return decodedToken;
  }

  // Also check Firestore user profile role
  try {
    const userDoc = await admin.firestore().collection("users").doc(decodedToken.uid).get();
    if (userDoc.exists && userDoc.data().role === "admin") {
      return decodedToken;
    }
  } catch (dbErr) {
    console.warn("Failed checking user role in Firestore:", dbErr.message);
  }

  const forbiddenError = new Error("Access denied: User " + email + " is not an authorized administrator.");
  forbiddenError.statusCode = 403;
  throw forbiddenError;
}

module.exports = {
  ADMIN_EMAILS,
  verifyAdmin
};
