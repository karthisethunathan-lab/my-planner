// functions/index.js
const { onRequest } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const admin = require("firebase-admin");
const crypto = require("crypto");
const Razorpay = require("razorpay");
const { defineSecret } = require("firebase-functions/params");

// Secrets live in Google Secret Manager. A function only receives the ones it lists in `secrets`,
// and they reach the code as process.env values of the same name.
const RAZORPAY_KEY_SECRET = defineSecret("RAZORPAY_KEY_SECRET");
const RAZORPAY_WEBHOOK_SECRET = defineSecret("RAZORPAY_WEBHOOK_SECRET");
const PLAY_SERVICE_ACCOUNT_JSON = defineSecret("PLAY_SERVICE_ACCOUNT_JSON");
const lifetime = require("./payments/lifetime");

// Initialize Firebase Admin globally to satisfy system initialization container checks
initializeApp();

const ALLOWED_ORIGINS = [
    "https://monthlyplanner.fireapps.in",
    "https://monthlyplanner.web.app",
    "https://monthlyplanner.firebaseapp.com",
    "https://localhost",
    "http://localhost",
    "capacitor://localhost",
    "http://localhost:5173",
    "http://127.0.0.1:5173"
];

/**
 * Lazily initializes the Razorpay SDK using environment variables.
 */
function getRazorpayClient() {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
        throw new Error("Razorpay server credentials are not configured.");
    }
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

/**
 * Verifies the Firebase ID token from the Authorization: Bearer header.
 */
async function verifyCallerToken(req) {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
        const err = new Error("Missing Authorization Bearer token.");
        err.statusCode = 401;
        throw err;
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
        const err = new Error("Empty Authorization Bearer token.");
        err.statusCode = 401;
        throw err;
    }
    try {
        return await admin.auth().verifyIdToken(idToken);
    } catch {
        const err = new Error("Invalid or expired authentication token.");
        err.statusCode = 401;
        throw err;
    }
}

exports.createSubscription = onRequest({
    cors: ALLOWED_ORIGINS,
    secrets: [RAZORPAY_KEY_SECRET],
    minInstances: 0,
    maxInstances: 10,
    concurrency: 80,
    memory: "512MiB",
    timeoutSeconds: 60
}, async (req, res) => {
    if (req.method !== "POST") {
        return res.status(405).json({ error: "Method Not Allowed" });
    }

    try {
        const decodedToken = await verifyCallerToken(req);
        const { planTier, userUid } = req.body || {};

        if (userUid && userUid !== decodedToken.uid) {
            return res.status(403).json({ error: "Forbidden: User identity mismatch." });
        }

        if (planTier !== "monthly" && planTier !== "yearly") {
            return res.status(400).json({ error: "Invalid planTier. Expected 'monthly' or 'yearly'." });
        }

        const razorpay = getRazorpayClient();
        // Map tier requests directly to your structural dashboard Plan IDs
        const planId = planTier === "monthly" ? "plan_Svsy732mZfGHte" : "plan_Sz1b8u5fYDn866";

        // Call Razorpay's API to generate a unique subscription container mandate
        const subscription = await razorpay.subscriptions.create({
            plan_id: planId,
            total_count: planTier === "monthly" ? 12 : 1, // Number of billing cycles
            quantity: 1,
            customer_notify: 1,
            notes: {
                firebase_user_uid: decodedToken.uid
            }
        });

        // Return the unique subscriptionId (sub_xxxxxxxxxxxx) back to your React app workspace
        return res.status(200).json({ subscriptionId: subscription.id });
    } catch (error) {
        console.error("createSubscription error:", error);
        const status = error.statusCode || 500;
        return res.status(status).json({
            error: status < 500 ? error.message : "Failed to initialize subscription checkout."
        });
    }
});

exports.razorpayWebhook = onRequest({ cors: false, secrets: [RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, PLAY_SERVICE_ACCOUNT_JSON] }, async (req, res) => {
    if (req.method !== "POST") {
        return res.status(405).send("Method Not Allowed");
    }

    const signature = req.headers["x-razorpay-signature"];
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
        console.error("RAZORPAY_WEBHOOK_SECRET is not configured.");
        return res.status(500).send("Webhook configuration error.");
    }

    if (typeof signature !== "string" || !signature || !req.rawBody) {
        return res.status(400).send("Missing signature or raw body.");
    }

    // 1. Verify webhook signature using the raw request body and constant-time comparison
    const expectedSignature = crypto.createHmac("sha256", webhookSecret)
                                   .update(req.rawBody)
                                   .digest("hex");

    const sigBuf = Buffer.from(signature, "utf8");
    const expectedBuf = Buffer.from(expectedSignature, "utf8");
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        console.error("Razorpay webhook signature verification failed.");
        return res.status(400).send("Signature verification failed.");
    }

    try {
        const { event, payload } = req.body;
        console.log(`Received Razorpay webhook event: ${event}`);

        if (event === "subscription.cancelled" || event === "subscription.halted") {
            const subscriptionObj = payload.subscription.entity;
            const notes = subscriptionObj.notes || {};
            const userUid = notes.firebase_user_uid;

            if (userUid) {
                const admin = require("firebase-admin");
                const db = admin.firestore();
                const userDocRef = db.collection("users").doc(userUid);

                // Ignore cancellation of an older subscription (e.g. the monthly plan we
                // auto-cancel after a yearly upgrade) so the user's new plan stays active.
                const currentSnap = await userDocRef.get();
                if (currentSnap.exists && lifetime.isLifetime(currentSnap.data())) {
                    console.log(`Ignoring ${event} for ${subscriptionObj.id}; user ${userUid} has Lifetime Premium`);
                    return res.status(200).send("OK");
                }
                // Moved to a Google Play plan: we stopped this Razorpay plan ourselves, Premium continues on Play
                if (currentSnap.exists && currentSnap.data().paymentProvider === "google_play") {
                    console.log(`Ignoring ${event} for ${subscriptionObj.id}; user ${userUid} is now billed by Google Play`);
                    return res.status(200).send("OK");
                }
                const currentSubId = currentSnap.exists ? currentSnap.data().razorpaySubscriptionId : null;
                if (currentSubId && currentSubId !== subscriptionObj.id) {
                    console.log(`Ignoring ${event} for old subscription ${subscriptionObj.id}; user ${userUid} is on ${currentSubId}`);
                    return res.status(200).send("OK");
                }

                await userDocRef.update({
                    isPremium: false,
                    premiumPlanTier: "",
                    razorpaySubscriptionId: subscriptionObj.id,
                    subscriptionStatus: subscriptionObj.status,
                    premiumCancelledDate: new Date().toISOString()
                });

                console.log(`Updated premium status to FALSE for user: ${userUid}`);
            }
        } else if (event === "subscription.charged") {
            const subscriptionObj = payload.subscription.entity;
            const paymentObj = payload.payment.entity;
            const notes = subscriptionObj.notes || {};
            const userUid = notes.firebase_user_uid;

            if (userUid) {
                const admin = require("firebase-admin");
                const db = admin.firestore();
                const userDocRef = db.collection("users").doc(userUid);

                const planId = subscriptionObj.plan_id;
                const planTier = planId === "plan_Svsy732mZfGHte" ? "monthly" : "yearly";

                try {
                    const userDoc = await userDocRef.get();
                    if (userDoc.exists && lifetime.isLifetime(userDoc.data())) {
                        console.warn(`subscription.charged for ${subscriptionObj.id} but user ${userUid} has Lifetime; cancelling the subscription`);
                        try { await getRazorpayClient().subscriptions.cancel(subscriptionObj.id, false); } catch (e) { console.error("Cancel after Lifetime failed:", e.message); }
                        return res.status(200).send("OK");
                    }
                    if (userDoc.exists) {
                        const userData = userDoc.data();
                        const oldSubscriptionId = userData.razorpaySubscriptionId;
                        const oldPlanTier = userData.premiumPlanTier;

                        // Check if upgrading from monthly to yearly
                        if (userData.isPremium && oldPlanTier === "monthly" && planTier === "yearly" && oldSubscriptionId && oldSubscriptionId !== subscriptionObj.id) {
                            console.log(`User ${userUid} upgraded to Yearly. Auto-cancelling old Monthly subscription: ${oldSubscriptionId}`);
                            try {
                                // Cancel old subscription immediately
                                const razorpay = getRazorpayClient();
                                await razorpay.subscriptions.cancel(oldSubscriptionId, false);
                                console.log(`Successfully cancelled old Monthly subscription: ${oldSubscriptionId}`);
                            } catch (cancelErr) {
                                console.error(`Failed to cancel old subscription ${oldSubscriptionId}:`, cancelErr);
                            }
                        }

                        // Moving from a Google Play plan to this Razorpay plan: stop the Play plan so it can't renew too
                        const oldProvider = userData.paymentProvider || (userData.playPurchaseToken ? "google_play" : "");
                        if (userData.isPremium && oldProvider === "google_play" && userData.playPurchaseToken && userData.playProductId
                            && (oldPlanTier === "monthly" || oldPlanTier === "yearly")) {
                            try {
                                await require("./admin/playService").cancelPlaySubscription(userData.playProductId, userData.playPurchaseToken);
                                console.log(`User ${userUid} moved from Google Play to Razorpay; Play ${userData.playProductId} cancelled`);
                            } catch (playErr) {
                                console.error(`Failed to cancel Play subscription for ${userUid}:`, playErr.message || playErr);
                            }
                        }
                    }
                } catch (readErr) {
                    console.error("Error reading user profile for upgrade check:", readErr);
                }

                await userDocRef.update({
                    isPremium: true,
                    premiumPlanTier: planTier,
                    razorpayPaymentId: paymentObj.id,
                    razorpaySubscriptionId: subscriptionObj.id,
                    subscriptionStatus: subscriptionObj.status,
                    premiumActivationDate: new Date().toISOString(),
                    cancelAtCycleEnd: false,
                    paymentProvider: "razorpay"
                });

                console.log(`Updated premium status to TRUE (${planTier}) for user: ${userUid}`);
            }
        } else if (event === "order.paid") {
            // Backup for Lifetime purchases when the buyer closed the page before the app confirmed
            const orderObj = payload.order?.entity || {};
            const paymentObj = payload.payment?.entity || {};
            const notes = orderObj.notes || {};
            if (notes.product === "lifetime" && notes.firebase_user_uid && paymentObj.id) {
                await lifetime.confirmRazorpayPayment(notes.firebase_user_uid, { orderId: orderObj.id, paymentId: paymentObj.id }, { fromWebhook: true });
                console.log(`Lifetime granted from order.paid for user ${notes.firebase_user_uid}`);
            }
        } else if (event === "refund.processed" || event === "refund.created") {
            const refundObj = payload.refund.entity;
            const paymentId = refundObj.payment_id;
            const notes = refundObj.notes || {};
            let userUid = notes.firebase_user_uid || (payload.payment && payload.payment.entity && payload.payment.entity.notes && payload.payment.entity.notes.firebase_user_uid);

            const admin = require("firebase-admin");
            const db = admin.firestore();

            if (!userUid && paymentId) {
                console.log(`Searching Firestore for user with payment ID: ${paymentId}`);
                const usersSnap = await db.collection("users").where("razorpayPaymentId", "==", paymentId).limit(1).get();
                if (!usersSnap.empty) {
                    userUid = usersSnap.docs[0].id;
                    console.log(`Found user ${userUid} via payment ID: ${paymentId}`);
                }
            }

            if (userUid) {
                const userDocRef = db.collection("users").doc(userUid);
                const userDoc = await userDocRef.get();
                let subscriptionId = null;
                if (userDoc.exists) {
                    subscriptionId = userDoc.data().razorpaySubscriptionId;
                }

                // Lifetime: only a refund of the Lifetime payment itself takes Premium away.
                if (userDoc.exists && lifetime.isLifetime(userDoc.data())) {
                    const lt = userDoc.data().lifetime || {};
                    if (lt.paymentId && lt.paymentId === paymentId) {
                        await lifetime.revokeLifetime(userUid, "refunded");
                        console.log(`Lifetime refunded for user ${userUid}`);
                    } else {
                        console.log(`Ignoring refund of ${paymentId}; user ${userUid} has Lifetime from another payment`);
                    }
                    return res.status(200).send("OK");
                }

                // A refund on a payment from an older subscription must not revoke the current plan.
                const refundedSubId = payload.payment?.entity?.subscription_id;
                if (refundedSubId && subscriptionId && refundedSubId !== subscriptionId) {
                    console.log(`Ignoring refund for old subscription ${refundedSubId}; user ${userUid} is on ${subscriptionId}`);
                    return res.status(200).send("OK");
                }

                await userDocRef.update({
                    isPremium: false,
                    premiumPlanTier: "",
                    subscriptionStatus: "refunded",
                    refundProcessedDate: new Date().toISOString()
                });
                console.log(`Updated premium status to FALSE (Refunded) for user: ${userUid}`);

                if (subscriptionId) {
                    console.log(`Auto-cancelling active subscription ${subscriptionId} for refunded user ${userUid}`);
                    try {
                        const razorpay = getRazorpayClient();
                        await razorpay.subscriptions.cancel(subscriptionId, false);
                        console.log(`Successfully auto-cancelled subscription ${subscriptionId}`);
                    } catch (cancelErr) {
                        console.error(`Failed to auto-cancel subscription ${subscriptionId}:`, cancelErr);
                    }
                }
            } else {
                console.warn(`No user found for processed refund of payment: ${paymentId}`);
            }
        }

        return res.status(200).send("OK");
    } catch (error) {
        console.error("Error processing Razorpay webhook:", error);
        return res.status(500).send("Internal Server Error");
    }
});

exports.verifyPlaySubscription = onRequest({
    cors: ALLOWED_ORIGINS,
    secrets: [PLAY_SERVICE_ACCOUNT_JSON, RAZORPAY_KEY_SECRET],
    minInstances: 0,
    maxInstances: 10,
    memory: "512MiB",
    timeoutSeconds: 60
}, async (req, res) => {
    if (req.method !== "POST") {
        return res.status(405).json({ error: "Method Not Allowed" });
    }

    try {
        const decodedToken = await verifyCallerToken(req);
        const uid = decodedToken.uid;

        const { purchaseToken, productId } = req.body || {};
        if (!purchaseToken || typeof purchaseToken !== "string" || purchaseToken.length > 1024) {
            return res.status(400).json({ error: "Invalid or missing purchaseToken." });
        }

        // Lifetime is a one-time product, checked differently from subscriptions
        if (lifetime.isLifetimeSku(productId)) {
            const lt = await lifetime.confirmPlayPurchase(uid, productId, purchaseToken);
            if (lt.pending) return res.status(202).json({ pending: true, error: "Your payment is pending. Premium unlocks as soon as Google Play confirms it." });
            return res.status(200).json({ success: true, planTier: "lifetime", productId, oldSubscription: lt.oldSubscription, oldProvider: lt.oldProvider });
        }

        const { verifyPlaySubscriptionToken } = require("./admin/playService");
        const verification = await verifyPlaySubscriptionToken(purchaseToken);

        // A Lifetime member re-checking an old subscription keeps Lifetime either way
        const lifetimeSnap = await admin.firestore().collection("users").doc(uid).get();
        if (lifetimeSnap.exists && lifetime.isLifetime(lifetimeSnap.data())) {
            return res.status(200).json({ success: true, planTier: "lifetime", productId: lifetimeSnap.data().playProductId || "" });
        }

        if (!verification.active) {
            const db = admin.firestore();
            const userDocRef = db.collection("users").doc(uid);
            const userSnap = await userDocRef.get();
            if (userSnap.exists && userSnap.data()?.paymentProvider === "google_play") {
                await userDocRef.set({
                    isPremium: false,
                    premiumPlanTier: "",
                    subscriptionStatus: verification.subscriptionState || "expired",
                    cancelAtCycleEnd: false,
                    premiumCancelledDate: new Date().toISOString()
                }, { merge: true });
            }
            return res.status(403).json({
                error: `Google Play subscription is not active (state: ${verification.subscriptionState}).`,
                subscriptionState: verification.subscriptionState
            });
        }

        if (verification.obfuscatedExternalAccountId && verification.obfuscatedExternalAccountId !== uid) {
            return res.status(403).json({
                error: "Google Play purchase belongs to a different account."
            });
        }

        const db = admin.firestore();
        const existingClaimSnap = await db.collection("users")
            .where("playPurchaseToken", "==", purchaseToken)
            .limit(2)
            .get();
        const claimedByAnotherUser = existingClaimSnap.docs.some(docSnap => docSnap.id !== uid);
        if (claimedByAnotherUser) {
            return res.status(403).json({
                error: "This Google Play purchase is already linked to another account."
            });
        }

        const resolvedProductId = verification.productId || productId || "monthly_premium";
        const planTier = resolvedProductId.includes("yearly") ? "yearly" : "monthly";
        const nowIso = new Date().toISOString();

        // Keep the original activation date when re-verifying the same purchase on app launch.
        const currentSnap = await db.collection("users").doc(uid).get();
        const currentData = currentSnap.exists ? currentSnap.data() : {};
        const isSamePurchase = currentData.playPurchaseToken === purchaseToken && currentData.premiumActivationDate;

        // Moving from a website (Razorpay) plan to Google Play: stop the Razorpay plan so it can't renew too
        const oldProvider = currentData.paymentProvider || (currentData.playPurchaseToken ? "google_play" : (currentData.razorpaySubscriptionId ? "razorpay" : ""));
        const extra = {};
        if (!isSamePurchase && currentData.isPremium === true && oldProvider === "razorpay" && currentData.razorpaySubscriptionId
            && (currentData.premiumPlanTier === "monthly" || currentData.premiumPlanTier === "yearly")) {
            try {
                await getRazorpayClient().subscriptions.cancel(currentData.razorpaySubscriptionId, false);
                console.log(`User ${uid} moved from Razorpay to Google Play; ${currentData.razorpaySubscriptionId} cancelled`);
            } catch (rzpErr) {
                console.error(`Failed to cancel Razorpay subscription for ${uid}:`, rzpErr.message || rzpErr.error?.description || rzpErr);
            }
            extra.previousRazorpaySubscriptionId = currentData.razorpaySubscriptionId;
        }

        await db.collection("users").doc(uid).set({
            isPremium: true,
            premiumPlanTier: planTier,
            subscriptionStatus: "active",
            premiumActivationDate: isSamePurchase ? currentData.premiumActivationDate : nowIso,
            playPurchaseToken: purchaseToken,
            playOrderId: verification.orderId || "",
            playProductId: resolvedProductId,
            playExpiryTime: verification.expiryTime || "",
            cancelAtCycleEnd: Boolean(verification.cancelAtCycleEnd),
            paymentProvider: "google_play",
            ...extra
        }, { merge: true });

        return res.status(200).json({
            success: true,
            planTier,
            productId: resolvedProductId,
            orderId: verification.orderId,
            expiryTime: verification.expiryTime,
            subscriptionState: verification.subscriptionState
        });
    } catch (error) {
        // Google Play API rejected our service account (missing Play Console permissions).
        // The user's payment already went through, so tell them activation is pending, not failed.
        const googleStatus = error?.response?.status || (typeof error?.code === "number" ? error.code : null);
        const isPlayApiCall = String(error?.response?.config?.url || "").includes("androidpublisher");
        if (isPlayApiCall && (googleStatus === 401 || googleStatus === 403)) {
            console.error(`verifyPlaySubscription: Play API permission denied (${googleStatus}). ` +
                "Grant the Cloud Functions service account 'View financial data' and " +
                "'Manage orders and subscriptions' in Play Console > Users and permissions.");
            return res.status(503).json({
                code: "PLAY_VERIFY_UNAVAILABLE",
                error: "Your Google Play payment was received, but we couldn't confirm it yet. " +
                    "Premium will activate shortly. If it doesn't, tap Restore Purchases."
            });
        }

        console.error("verifyPlaySubscription error:", error);
        const status = error.statusCode || 500;
        return res.status(status).json({
            error: status < 500 ? error.message : "Failed to verify Google Play subscription."
        });
    }
});

/**
 * Lifetime Premium (website checkout + offer details for the app).
 *   GET  /api/lifetime/offer            current price, founding seats left, upgrade eligibility (token optional)
 *   POST /api/lifetime/order { kind }   Razorpay one-time order ("upgrade" for Yearly subscribers)
 *   POST /api/lifetime/confirm { orderId, paymentId, signature }
 */
exports.lifetimeApi = onRequest({ cors: ALLOWED_ORIGINS, secrets: [RAZORPAY_KEY_SECRET, PLAY_SERVICE_ACCOUNT_JSON], memory: "256MiB", timeoutSeconds: 60 }, async (req, res) => {
    const route = String(req.path || "").replace(/^\/api\/lifetime/, "").replace(/\/+$/, "") || "/";
    try {
        // Landing page funnel counts (no sign-in; values are cleaned and only ever incremented)
        if (route === "/track" && req.method === "POST") {
            await lifetime.trackLanding(req.body || {});
            return res.status(204).send("");
        }
        if (route === "/offer" && req.method === "GET") {
            let uid = null;
            if (req.headers.authorization) uid = (await verifyCallerToken(req)).uid;
            res.set("Cache-Control", "private, no-store");
            return res.status(200).json(await lifetime.getOfferFor(uid));
        }
        if (req.method !== "POST") return res.status(405).json({ error: "Method Not Allowed" });
        const { uid } = await verifyCallerToken(req);
        if (route === "/order") {
            const kind = req.body?.kind === "upgrade" ? "upgrade" : "lifetime";
            return res.status(200).json(await lifetime.createRazorpayOrder(uid, kind));
        }
        if (route === "/confirm") {
            const { orderId, paymentId, signature } = req.body || {};
            const out = await lifetime.confirmRazorpayPayment(uid, { orderId, paymentId, signature });
            return res.status(200).json({ success: true, planTier: "lifetime", ...out });
        }
        return res.status(404).json({ error: "Not found" });
    } catch (error) {
        const status = error.statusCode || 500;
        if (status >= 500) console.error("lifetimeApi error:", error);
        const rzpDesc = error?.error?.description;
        return res.status(status).json({ error: status < 500 ? error.message : (rzpDesc || "Lifetime checkout failed. Please try again.") });
    }
});

exports.cancelSubscription = onRequest({ cors: ALLOWED_ORIGINS, secrets: [RAZORPAY_KEY_SECRET] }, async (req, res) => {
    if (req.method !== "POST") {
        return res.status(405).json({ error: "Method Not Allowed" });
    }

    try {
        const decodedToken = await verifyCallerToken(req);
        const uid = decodedToken.uid;
        const { subscriptionId, userUid } = req.body || {};

        if (!subscriptionId || typeof subscriptionId !== "string") {
            return res.status(400).json({ error: "Missing required parameter: subscriptionId." });
        }
        if (userUid && userUid !== uid) {
            return res.status(403).json({ error: "Forbidden: User identity mismatch." });
        }

        const db = admin.firestore();
        const userDocRef = db.collection("users").doc(uid);
        const userDoc = await userDocRef.get();

        if (!userDoc.exists) {
            return res.status(404).json({ error: "User profile not found." });
        }

        const userData = userDoc.data();
        if (lifetime.isLifetime(userData)) {
            return res.status(409).json({ error: "You have Lifetime Premium, so there is nothing to cancel." });
        }
        if (userData.razorpaySubscriptionId !== subscriptionId) {
            return res.status(403).json({ error: "Unauthorized access: Subscription ID mismatch." });
        }

        const razorpay = getRazorpayClient();
        const existingSub = await razorpay.subscriptions.fetch(subscriptionId);
        const existingStatus = existingSub?.status || "";

        if (["cancelled", "completed", "expired"].includes(existingStatus)) {
            await userDocRef.update({
                isPremium: false,
                premiumPlanTier: "",
                subscriptionStatus: existingStatus,
                cancelAtCycleEnd: false,
                premiumCancelledDate: new Date().toISOString()
            });
            console.log(`Subscription ${subscriptionId} already ${existingStatus}; synced Firestore for user ${uid}`);
            return res.status(200).json({ status: "success", alreadyCancelled: true, subscription: existingSub });
        }

        // Cancel immediately (false => cancel_at_cycle_end: 0) so Razorpay revokes the Auto-Pay mandate right away
        const response = await razorpay.subscriptions.cancel(subscriptionId, false);

        await userDocRef.update({
            isPremium: false,
            premiumPlanTier: "",
            subscriptionStatus: response?.status || "cancelled",
            cancelAtCycleEnd: false,
            premiumCancelledDate: new Date().toISOString()
        });

        console.log(`Successfully cancelled subscription ${subscriptionId} and revoked Auto-Pay for user ${uid}`);
        return res.status(200).json({ status: "success", subscription: response });
    } catch (error) {
        console.error("Failed to cancel subscription:", error);
        const rzpDesc = error?.error?.description || error?.description;
        const status = error.statusCode || (rzpDesc ? 400 : 500);
        return res.status(status).json({
            error: rzpDesc || (status < 500 ? error.message : "Failed to cancel subscription.")
        });
    }
});

// ==========================================
// ADMIN DASHBOARD BACKEND SERVICES & APIS
// ==========================================
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { verifyAdmin, requireRecentLogin, auditLog } = require("./admin/authHelper");
const { getTodayData } = require("./admin/todayService");
const { computeSummary, getSummary } = require("./admin/summaryService");
const { syncPlayConsoleStats, syncPlayReviews, replyToPlayReview } = require("./admin/playService");
const { estimateNotificationRecipients, sendAdminNotification, processScheduledNotifications } = require("./admin/notificationsService");
const ops = require("./admin/opsService");
const alerts = require("./admin/alertService");
const finance = require("./admin/financeService");
const social = require("./admin/socialService");
const { onDocumentCreated, onDocumentUpdated } = require("firebase-functions/v2/firestore");

/**
 * Scheduled function running daily at 02:00 UTC to sync Google Play Console data
 */
exports.syncPlayScheduled = onSchedule({
    schedule: "0 2 * * *",
    secrets: [PLAY_SERVICE_ACCOUNT_JSON],
    timeZone: "UTC",
    memory: "512MiB"
}, async () => {
    console.log("Running scheduled Play Console daily sync...");
    try {
        await syncPlayConsoleStats();
        await syncPlayReviews();
        console.log("Scheduled sync finished successfully.");
    } catch (err) {
        console.error("Scheduled sync error:", err);
    }
});

/**
 * Play reviews more often than the daily sync, so 1–2★ review alerts arrive the same day.
 */
exports.syncPlayReviewsFrequent = onSchedule({ schedule: "0 */3 * * *", timeZone: "UTC", memory: "256MiB", secrets: [PLAY_SERVICE_ACCOUNT_JSON] }, async () => {
    try { await syncPlayReviews(); } catch (err) { console.error("Review sync error:", err.message); }
});

/**
 * Admin phone alerts (Firestore triggers). Failures are logged and never affect the write.
 */
exports.alertOnCrash = onDocumentCreated({ document: "app_crashes/{id}", region: "us-central1" }, async (event) => {
    try { await alerts.onCrashCreated(event.data?.data()); } catch (err) { console.error("alertOnCrash:", err.message); }
});
exports.alertOnReview = onDocumentCreated({ document: "reviews/{id}", region: "us-central1" }, async (event) => {
    try { await alerts.onReviewCreated(event.data?.data()); } catch (err) { console.error("alertOnReview:", err.message); }
});
exports.alertOnSubscriber = onDocumentUpdated({ document: "users/{uid}", region: "us-central1" }, async (event) => {
    try { await alerts.onUserUpdated(event.data?.before?.data(), event.data?.after?.data()); } catch (err) { console.error("alertOnSubscriber:", err.message); }
});

/**
 * Sends admin notifications that were scheduled for later, every 5 minutes.
 */
// Nightly growth & revenue summary for the admin dashboard (India time, after midnight)
exports.buildAdminSummary = onSchedule({
    schedule: "30 0 * * *",
    timeZone: "Asia/Kolkata",
    memory: "512MiB",
    timeoutSeconds: 300
}, async () => {
    const s = await computeSummary();
    console.log("Admin summary built:", s.generatedAt, "users:", s.totalUsers);
});

// Money: imports (Play earnings, Cloud bill, Meta ads), spending alert, and the 1st-of-month profit summary
exports.financeNightly = onSchedule({
    schedule: "0 8 * * *",
    timeZone: "Asia/Kolkata",
    memory: "512MiB",
    timeoutSeconds: 300,
    secrets: [PLAY_SERVICE_ACCOUNT_JSON, RAZORPAY_KEY_SECRET]
}, async () => {
    const out = await finance.nightly();
    console.log("financeNightly:", JSON.stringify(out).slice(0, 500));
});

// Social: views, likes, comments and followers from Instagram, Facebook and YouTube, every 6 hours
exports.socialSync = onSchedule({
    schedule: "15 */6 * * *",
    timeZone: "Asia/Kolkata",
    memory: "256MiB",
    timeoutSeconds: 300
}, async () => {
    const out = await social.syncSocial();
    console.log("socialSync:", JSON.stringify(Object.fromEntries(Object.entries(out.status).map(([k, v]) => [k, v.state]))));
});

exports.sendScheduledNotifications = onSchedule({
    schedule: "every 5 minutes",
    timeZone: "UTC",
    memory: "256MiB"
}, async () => {
    try {
        const { sent } = await processScheduledNotifications();
        if (sent > 0) console.log(`Sent ${sent} scheduled notification(s).`);
    } catch (err) {
        console.error("Scheduled notification run failed:", err);
    }
});

/**
 * Central authenticated Admin Dashboard API
 */
exports.adminApi = onRequest({
    cors: ALLOWED_ORIGINS,
    secrets: [PLAY_SERVICE_ACCOUNT_JSON, RAZORPAY_KEY_SECRET],
    memory: "512MiB",
    timeoutSeconds: 60
}, async (req, res) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.includes(origin)) {
        res.set("Access-Control-Allow-Origin", origin);
        res.set("Vary", "Origin");
    }
    res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (req.method === "OPTIONS") {
        return res.status(204).send("");
    }

    let adminUser;
    try {
        adminUser = await verifyAdmin(req);
    } catch (authErr) {
        return res.status(authErr.statusCode || 401).json({ error: authErr.message, code: authErr.code || "unauthenticated" });
    }

    const path = req.path || req.url || "";
    const db = require("firebase-admin").firestore();

    try {
        // 0. GET /api/admin/today  (home page: needs attention, key numbers, activity)
        if (path.endsWith("/today")) {
            return res.status(200).json(await getTodayData());
        }

        // 0a. GET /api/admin/summary  (Growth + Revenue; ?refresh=1 recalculates now)
        if (path.endsWith("/summary")) {
            const fresh = req.query.refresh === "1" || req.body?.refresh === true;
            return res.status(200).json(fresh ? await computeSummary() : await getSummary());
        }

        // 0b. GET /api/admin/audit  (latest admin actions)
        if (path.endsWith("/audit")) {
            const snap = await db.collection("admin_audit").orderBy("at", "desc").limit(50).get();
            return res.status(200).json({ entries: snap.docs.map(d => ({ id: d.id, ...d.data() })) });
        }

        // 0c. Phase 3 pages. Every change is checked here and written to the audit log.
        const body = req.body || {};
        const needPost = () => { if (req.method !== "POST") { const e = new Error("Method Not Allowed"); e.statusCode = 405; throw e; } };

        if (path.endsWith("/users/detail")) {
            return res.status(200).json(await ops.getUserDetail(String(req.query.uid || body.uid || "")));
        }
        if (path.endsWith("/errors/update")) {
            needPost();
            const result = await ops.updateErrors(body.ids, body.action);
            await auditLog(adminUser, `errors.${body.action}`, { count: result.updated, sample: String(body.message || "").slice(0, 80) });
            return res.status(200).json(result);
        }
        if (path.endsWith("/errors")) {
            return res.status(200).json({ errors: await ops.listErrors() });
        }
        // Money: expenses the admin enters, money received and profit per month
        if (path.endsWith("/finance/expense/add")) {
            needPost();
            const expense = await finance.addExpense(body.expense, adminUser.uid);
            await auditLog(adminUser, "finance.expense_add", { category: expense.category, amountInr: expense.amountInr, repeat: expense.repeat });
            await finance.checkSpendLimit().catch((e) => console.error("spend limit check:", e.message));
            return res.status(200).json({ expense });
        }
        if (path.endsWith("/finance/expense/update")) {
            needPost();
            const expense = await finance.updateExpense(body.id, body.expense);
            await auditLog(adminUser, "finance.expense_update", { id: expense.id, category: expense.category, amountInr: expense.amountInr });
            await finance.checkSpendLimit().catch((e) => console.error("spend limit check:", e.message));
            return res.status(200).json({ expense });
        }
        if (path.endsWith("/finance/expense/delete")) {
            needPost();
            const result = await finance.deleteExpense(body.id);
            await auditLog(adminUser, "finance.expense_delete", result);
            return res.status(200).json(result);
        }
        if (path.endsWith("/finance/settings")) {
            if (req.method === "POST") {
                const settings = await finance.saveSettings(body.settings);
                const changedToken = typeof body.settings?.metaToken === "string";
                await auditLog(adminUser, "finance.settings", { limit: settings.monthlySpendLimitInr, gst: settings.gstRegistered, taxPct: settings.incomeTaxPct, play: !!settings.playReportsBucket, cloud: !!settings.billingTable, meta: !!settings.metaAdAccountId, tokenChanged: changedToken });
                return res.status(200).json({ settings });
            }
            return res.status(200).json({ settings: await finance.getPublicSettings() });
        }
        if (path.endsWith("/finance/sync")) {
            needPost();
            const result = await finance.syncNow();
            await auditLog(adminUser, "finance.sync", { states: Object.fromEntries(Object.entries(result.status).map(([k, v]) => [k, v.state])) });
            return res.status(200).json(result);
        }
        if (path.endsWith("/finance/summary-test")) {
            needPost();
            return res.status(200).json(await finance.sendMonthlySummary({ force: true, onlyUid: adminUser.uid }));
        }
        if (path.endsWith("/finance")) {
            return res.status(200).json(await finance.getFinance(req.query.months));
        }
        // Social: Instagram, Facebook and YouTube numbers (read-only)
        if (path.endsWith("/social/settings")) {
            if (req.method === "POST") {
                const settings = await social.saveSettings(body.settings);
                await auditLog(adminUser, "social.settings", { page: !!settings.fbPageId, instagram: !!settings.igUserId, youtube: settings.ytChannel || "", metaTokenChanged: typeof body.settings?.metaToken === "string", ytKeyChanged: typeof body.settings?.ytApiKey === "string" });
                return res.status(200).json({ settings });
            }
            return res.status(200).json({ settings: await social.getPublicSettings() });
        }
        if (path.endsWith("/social/sync")) {
            needPost();
            const result = await social.syncSocial();
            await auditLog(adminUser, "social.sync", { states: Object.fromEntries(Object.entries(result.status).map(([k, v]) => [k, v.state])) });
            return res.status(200).json(await social.getSocial());
        }
        if (path.endsWith("/social")) {
            return res.status(200).json(await social.getSocial());
        }
        if (path.endsWith("/lifetime")) {
            return res.status(200).json(await lifetime.getLifetimeStats());
        }
        if (path.endsWith("/landing")) {
            return res.status(200).json(await lifetime.getLandingStats());
        }
        if (path.endsWith("/versions")) {
            return res.status(200).json(await ops.getVersionsData());
        }
        if (path.endsWith("/promo/add")) {
            needPost();
            const result = await ops.addContacts(body.entries, body.countryCode);
            if (result.added.length) await auditLog(adminUser, "promo.add", { count: result.added.length });
            return res.status(200).json(result);
        }
        if (path.endsWith("/promo/update")) {
            needPost();
            const contact = await ops.updateContact(String(body.code || ""), body.change || {});
            await auditLog(adminUser, body.change?.inviteSent ? "promo.invite_sent" : "promo.update", { code: contact.code, status: contact.status });
            return res.status(200).json({ contact });
        }
        if (path.endsWith("/promo/delete")) {
            needPost();
            const result = await ops.deleteContact(String(body.code || ""));
            await auditLog(adminUser, "promo.delete", { code: result.deleted });
            return res.status(200).json(result);
        }
        if (path.endsWith("/promo/config")) {
            needPost();
            const config = await ops.savePromoConfig(body);
            await auditLog(adminUser, "promo.message", { length: config.inviteTemplate.length });
            return res.status(200).json({ config });
        }
        if (path.endsWith("/alerts/settings")) {
            needPost();
            const settings = await alerts.saveMySettings(adminUser.uid, body.kinds || {});
            await auditLog(adminUser, "alerts.settings", { on: settings.kinds.filter(k => k.on).map(k => k.id) });
            return res.status(200).json(settings);
        }
        if (path.endsWith("/alerts/test")) {
            needPost();
            const sent = await alerts.sendAlert("test", { title: "Test alert ✅", body: "Phone alerts from the admin dashboard are working.", onlyUid: adminUser.uid });
            return res.status(200).json({ sent });
        }
        if (path.endsWith("/alerts")) {
            return res.status(200).json(await alerts.getMySettings(adminUser.uid));
        }
        if (path.endsWith("/promo")) {
            return res.status(200).json(await ops.listPromo({ sync: req.query.sync !== "0" }));
        }

        // 2. POST /api/admin/play/sync
        if (path.endsWith("/play/sync")) {
            const stats = await syncPlayConsoleStats();
            const reviewsResult = await syncPlayReviews();
            return res.status(200).json({
                message: "Google Play data synced successfully",
                stats,
                reviewsResult
            });
        }

        // 3. POST /api/admin/play/reply
        if (path.endsWith("/play/reply")) {
            const { reviewId, replyText } = req.body;
            if (!reviewId || !replyText) {
                return res.status(400).json({ error: "Missing reviewId or replyText" });
            }
            const result = await replyToPlayReview(reviewId, replyText);
            await auditLog(adminUser, "review.reply", { reviewId, length: String(replyText).length });
            return res.status(200).json(result);
        }

        // 4. GET or POST /api/admin/users
        if (path.endsWith("/users")) {
            const {
                tab = "all", // all, premium, free
                search = "",
                sortBy = "createdAt",
                sortDir = "desc",
                page = 1,
                pageSize = 20,
                exportCsv = false
            } = req.method === "POST" ? req.body : req.query;

            const snapshot = await db.collection("users").get();
            let users = snapshot.docs.map(d => {
                const data = d.data();
                return {
                    uid: d.id,
                    email: data.email || "",
                    username: data.username || data.displayName || "User",
                    signUpMethod: data.signUpMethod || (data.email ? "Email/Password" : "Google OAuth"),
                    firstSignUpDate: data.firstSignUpDate || data.createdAt || "",
                    createdAt: data.createdAt || "",
                    isPremium: data.isPremium === true,
                    premiumPlanTier: data.premiumPlanTier || "",
                    subscriptionStatus: data.subscriptionStatus || "",
                    premiumActivationDate: data.premiumActivationDate || "",
                    lastActive: data.lastActive || data.createdAt || "",
                    appVersion: data.appVersion || "",
                    appBuildCode: data.appBuildCode || 0,
                    platform: data.platform || "",
                    referral: data.referral ? { source: data.referral.source || null, medium: data.referral.medium || null, code: data.referral.code || null } : null,
                    hasFcmToken: !!data.fcmToken,
                    paymentProvider: data.paymentProvider || (data.playPurchaseToken ? "google_play" : (data.razorpaySubscriptionId ? "razorpay" : "")),
                    cancelAtCycleEnd: data.cancelAtCycleEnd === true,
                    premiumCancelledDate: data.premiumCancelledDate || "",
                    playExpiryTime: data.playExpiryTime || "",
                    trialActivationDate: data.trialActivationDate && typeof data.trialActivationDate.toDate === "function"
                        ? data.trialActivationDate.toDate().toISOString()
                        : (data.trialActivationDate || "")
                };
            });

            // Filter by tab
            if (tab === "premium") {
                users = users.filter(u => u.isPremium);
            } else if (tab === "free") {
                users = users.filter(u => !u.isPremium);
            }

            // Filter by search
            if (search.trim()) {
                const s = search.toLowerCase();
                users = users.filter(u => 
                    u.email.toLowerCase().includes(s) ||
                    u.username.toLowerCase().includes(s) ||
                    u.uid.toLowerCase().includes(s) ||
                    (u.appVersion && u.appVersion.toLowerCase().includes(s))
                );
            }

            // Sort
            users.sort((a, b) => {
                let valA = a[sortBy] || "";
                let valB = b[sortBy] || "";
                if (typeof valA === "string") valA = valA.toLowerCase();
                if (typeof valB === "string") valB = valB.toLowerCase();
                if (valA < valB) return sortDir === "asc" ? -1 : 1;
                if (valA > valB) return sortDir === "asc" ? 1 : -1;
                return 0;
            });

            if (exportCsv === "true" || exportCsv === true) {
                return res.status(200).json({ users });
            }

            const total = users.length;
            const p = parseInt(page, 10) || 1;
            const ps = parseInt(pageSize, 10) || 20;
            const paginated = users.slice((p - 1) * ps, p * ps);

            return res.status(200).json({
                users: paginated,
                pagination: {
                    page: p,
                    pageSize: ps,
                    totalUsers: total,
                    totalPages: Math.ceil(total / ps) || 1
                }
            });
        }

        // 4b. POST /api/admin/users/premium  { uid, action: "grant" | "revoke", planTier, reason }
        // Complimentary Premium for support cases. Paid subscriptions are left to their store.
        if (path.endsWith("/users/premium")) {
            if (req.method !== "POST") return res.status(405).json({ error: "Method Not Allowed" });
            const { uid, action, planTier, reason } = req.body || {};
            if (!uid || typeof uid !== "string") return res.status(400).json({ error: "uid is required." });
            if (action !== "grant" && action !== "revoke") return res.status(400).json({ error: "action must be 'grant' or 'revoke'." });
            requireRecentLogin(adminUser);

            const userRef = db.collection("users").doc(uid);
            const snap = await userRef.get();
            if (!snap.exists) return res.status(404).json({ error: "User not found." });
            const current = snap.data();
            const hasPaidSub = current.isPremium === true &&
                (current.paymentProvider === "google_play" || current.paymentProvider === "razorpay" ||
                 (!current.paymentProvider && (current.playPurchaseToken || current.razorpaySubscriptionId)));

            const nowIso = new Date().toISOString();
            let update;
            if (action === "grant") {
                if (hasPaidSub) return res.status(409).json({ error: "This user already has a paid subscription." });
                if (current.isPremium === true) return res.status(409).json({ error: "This user already has Premium." });
                update = {
                    isPremium: true,
                    premiumPlanTier: ["monthly", "yearly", "lifetime"].includes(planTier) ? planTier : "yearly",
                    subscriptionStatus: "active",
                    paymentProvider: "manual",
                    premiumActivationDate: nowIso,
                    cancelAtCycleEnd: false
                };
            } else {
                if (hasPaidSub) {
                    return res.status(409).json({ error: "This is a paid subscription. Cancel or refund it in Google Play / Razorpay instead." });
                }
                update = {
                    isPremium: false,
                    premiumPlanTier: "",
                    subscriptionStatus: "revoked",
                    premiumCancelledDate: nowIso,
                    cancelAtCycleEnd: false
                };
            }
            await userRef.set(update, { merge: true });
            await auditLog(adminUser, action === "grant" ? "premium.grant" : "premium.revoke", {
                target: uid,
                planTier: update.premiumPlanTier || null,
                reason: typeof reason === "string" ? reason.slice(0, 300) : ""
            });
            return res.status(200).json({ success: true, user: { uid, ...update } });
        }

        // 5. POST /api/admin/notifications/estimate
        if (path.endsWith("/notifications/estimate")) {
            const estimate = await estimateNotificationRecipients(req.body);
            return res.status(200).json(estimate);
        }

        // 6. POST /api/admin/notifications/send
        if (path.endsWith("/notifications/send")) {
            const { title, body, imageUrl, deepLink, audience, targetUserId, versionFilter, scheduledFor } = req.body;
            if (!title || !body) {
                return res.status(400).json({ error: "Notification title and body are required." });
            }
            requireRecentLogin(adminUser);
            const record = await sendAdminNotification({
                title,
                body,
                imageUrl,
                deepLink,
                audience: audience || "all",
                targetUserId,
                versionFilter,
                scheduledFor,
                adminUserEmail: adminUser.email
            });
            await auditLog(adminUser, scheduledFor ? "notification.schedule" : "notification.send", {
                id: record?.id || null, audience: audience || "all", title: String(title).slice(0, 120),
                delivered: record?.deliveredCount ?? null
            });
            return res.status(200).json({ success: true, notification: record });
        }

        // 6b. POST /api/admin/notifications/cancel  { id }  (only while still scheduled)
        if (path.endsWith("/notifications/cancel")) {
            const { id } = req.body || {};
            if (!id) return res.status(400).json({ error: "id is required." });
            const ref = db.collection("notifications_history").doc(id);
            const result = await db.runTransaction(async (tx) => {
                const snap = await tx.get(ref);
                if (!snap.exists) return { status: 404, error: "Notification not found." };
                if (snap.data().status !== "scheduled") return { status: 409, error: "Only scheduled notifications can be cancelled." };
                tx.update(ref, { status: "cancelled", cancelledBy: adminUser.email || adminUser.uid, cancelledAt: new Date().toISOString() });
                return { status: 200 };
            });
            if (result.status !== 200) return res.status(result.status).json({ error: result.error });
            await auditLog(adminUser, "notification.cancel", { id });
            return res.status(200).json({ success: true });
        }

        // 7. GET /api/admin/notifications/history
        if (path.endsWith("/notifications/history")) {
            // Sent items (sentAt set) plus anything still waiting, which has no sentAt yet.
            const [sentSnap, pendingSnap] = await Promise.all([
                db.collection("notifications_history").orderBy("sentAt", "desc").limit(50).get(),
                db.collection("notifications_history").where("status", "in", ["scheduled", "sending"]).get()
            ]);
            const byId = new Map();
            [...pendingSnap.docs, ...sentSnap.docs].forEach(d => byId.set(d.id, { id: d.id, ...d.data() }));
            const when = (h) => new Date(h.sentAt || h.scheduledFor || h.createdAt || 0).getTime();
            const history = [...byId.values()].sort((a, b) => when(b) - when(a));
            return res.status(200).json({ history });
        }

        // 8. GET /api/admin/reviews
        if (path.endsWith("/reviews")) {
            const reviewsSnap = await db.collection("reviews")
                .orderBy("lastModified", "desc")
                .limit(100)
                .get();
            const reviews = reviewsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
            return res.status(200).json({ reviews });
        }

        // 9. GET or POST /api/admin/builds
        if (path.endsWith("/builds")) {
            if (req.method === "POST") {
                const { versionName, versionCode, notes, fileName, fileSize, playTrack } = req.body;
                if (!versionName || !versionCode) {
                    return res.status(400).json({ error: "versionName and versionCode are required" });
                }
                const buildDoc = {
                    versionName,
                    versionCode: parseInt(versionCode, 10),
                    notes: notes || "",
                    fileName: fileName || "",
                    fileSize: fileSize || "",
                    playTrack: playTrack || "production",
                    timestamp: new Date().toISOString(),
                    registeredBy: adminUser.email
                };
                const ref = await db.collection("builds").add(buildDoc);
                await auditLog(adminUser, "build.register", { id: ref.id, versionName, versionCode: buildDoc.versionCode });
                return res.status(200).json({ id: ref.id, ...buildDoc });
            }

            const buildsSnap = await db.collection("builds").orderBy("timestamp", "desc").limit(50).get();
            const builds = buildsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
            return res.status(200).json({ builds });
        }

        return res.status(404).json({ error: `Admin route '${path}' not found` });
    } catch (err) {
        console.error("Admin API Error:", err);
        const status = err.statusCode || 500;
        return res.status(status).json({
            // Errors we raised on purpose (statusCode set) carry a safe, useful message.
            error: err.statusCode ? err.message : "Internal server error.",
            code: err.code && err.statusCode ? err.code : undefined
        });
    }
});

/**
 * Invite links /i/CODE. Android phones get a server redirect straight to the Play Store with the
 * invite code in the install referrer: a server redirect after the tap in WhatsApp keeps that tap,
 * so Chrome hands it to the Play Store app (a JS redirect on a loaded page does not).
 * Everyone else (iPhone, computers, link-preview bots) goes to the website with ?ref=CODE,
 * which the page remembers for the next sign-in.
 */
exports.inviteLink = onRequest({ cors: false }, async (req, res) => {
    // POST /i/CODE/installed: the Android app's first start after installing from this invite
    const inst = (req.path || "").match(/^\/i\/([A-Za-z0-9]{4,12})\/installed\/?$/);
    if (inst) {
        if (req.method === "POST") {
            try { await ops.markInstalled(inst[1]); } catch (e) { console.error("markInstalled failed:", e.message); }
        }
        res.status(204).send("");
        return;
    }
    const m = (req.path || "").match(/^\/i\/([A-Za-z0-9]{4,12})\/?$/);
    const code = m ? m[1].toUpperCase() : "";
    const rawSrc = String(req.query.utm_source || "whatsapp");
    const src = /^[a-z0-9_.-]{1,40}$/i.test(rawSrc) ? rawSrc : "whatsapp";
    const ua = String(req.headers["user-agent"] || "");
    res.set("Cache-Control", "private, no-store");
    res.set("Vary", "User-Agent");
    if (code && /Android/i.test(ua)) {
        const ref = `utm_source=${src}&utm_medium=invite&utm_campaign=friends_family&utm_content=${code}`;
        res.redirect(302, `https://play.google.com/store/apps/details?id=com.fireapps.monthlyplanner&referrer=${encodeURIComponent(ref)}`);
        return;
    }
    res.redirect(302, code ? `/?ref=${code}&utm_source=${encodeURIComponent(src)}` : "/");
});
