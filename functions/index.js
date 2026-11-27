// functions/index.js
const { onRequest } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const Razorpay = require("razorpay");

// Initialize Firebase Admin globally to satisfy system initialization container checks
initializeApp();

// Initialize Razorpay securely using your live credentials
// ⚠️ CRITICAL: Replace "YOUR_REAL_LIVE_SECRET_KEY" with your actual live secret key from Razorpay!
const razorpay = new Razorpay({
    key_id: "rzp_live_SvDhrKFAB9iwWg",
    key_secret: "REDACTED_ROTATED_KEY"
});

exports.createSubscription = onRequest({
    cors: true,
    minInstances: 0,
    maxInstances: 10,
    concurrency: 80,
    memory: "512MiB",
    timeoutSeconds: 60
}, async (req, res) => {
    if (req.method !== "POST") {
        return res.status(405).send("Method Not Allowed");
    }

    const { planTier, userUid } = req.body;

    if (!planTier || !userUid) {
        return res.status(400).json({ error: "Missing required attributes: planTier or userUid." });
    }

    // Map tier requests directly to your structural dashboard Plan IDs
    const planId = planTier === "monthly" ? "plan_Svsy732mZfGHte" : "plan_Sz1b8u5fYDn866";

    try {
        // Call Razorpay's API to generate a unique subscription container mandate
        const subscription = await razorpay.subscriptions.create({
            plan_id: planId,
            total_count: planTier === "monthly" ? 12 : 1, // Number of billing cycles
            quantity: 1,
            customer_notify: 1,
            notes: {
                firebase_user_uid: userUid
            }
        });

        // Return the unique subscriptionId (sub_xxxxxxxxxxxx) back to your React app workspace
        return res.status(200).json({ subscriptionId: subscription.id });
    } catch (error) {
        console.error("Backend Infrastructure Processing Error:", error);
        return res.status(500).json({ error: error.message });
    }
});

exports.razorpayWebhook = onRequest({ cors: true }, async (req, res) => {
    if (req.method !== "POST") {
        return res.status(405).send("Method Not Allowed");
    }

    const signature = req.headers["x-razorpay-signature"];
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || "Z58eE$D]j,,VfNe";

    // 1. Verify webhook signature using the raw request body
    const crypto = require("crypto");
    const expectedSignature = crypto.createHmac("sha256", webhookSecret)
                                   .update(req.rawBody)
                                   .digest("hex");

    if (signature !== expectedSignature) {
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
                    if (userDoc.exists) {
                        const userData = userDoc.data();
                        const oldSubscriptionId = userData.razorpaySubscriptionId;
                        const oldPlanTier = userData.premiumPlanTier;

                        // Check if upgrading from monthly to yearly
                        if (userData.isPremium && oldPlanTier === "monthly" && planTier === "yearly" && oldSubscriptionId && oldSubscriptionId !== subscriptionObj.id) {
                            console.log(`User ${userUid} upgraded to Yearly. Auto-cancelling old Monthly subscription: ${oldSubscriptionId}`);
                            try {
                                // Cancel old subscription immediately
                                await razorpay.subscriptions.cancel(oldSubscriptionId, false);
                                console.log(`Successfully cancelled old Monthly subscription: ${oldSubscriptionId}`);
                            } catch (cancelErr) {
                                console.error(`Failed to cancel old subscription ${oldSubscriptionId}:`, cancelErr);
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
                    cancelAtCycleEnd: false
                });

                console.log(`Updated premium status to TRUE (${planTier}) for user: ${userUid}`);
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

exports.cancelSubscription = onRequest({ cors: true }, async (req, res) => {
    if (req.method !== "POST") {
        return res.status(405).send("Method Not Allowed");
    }

    const { subscriptionId, userUid } = req.body;

    if (!subscriptionId || !userUid) {
        return res.status(400).json({ error: "Missing required parameters: subscriptionId or userUid." });
    }

    try {
        const admin = require("firebase-admin");
        const db = admin.firestore();
        const userDocRef = db.collection("users").doc(userUid);
        const userDoc = await userDocRef.get();

        if (!userDoc.exists) {
            return res.status(404).json({ error: "User profile not found." });
        }

        const userData = userDoc.data();
        if (userData.razorpaySubscriptionId !== subscriptionId) {
            return res.status(403).json({ error: "Unauthorized access: Subscription ID mismatch." });
        }

        // Cancel Razorpay Subscription at the end of cycle (second parameter set to true)
        const response = await razorpay.subscriptions.cancel(subscriptionId, true);

        // Update Firestore immediately to indicate cancellation is scheduled
        await userDocRef.update({
            subscriptionStatus: "cancelled",
            cancelAtCycleEnd: true,
            premiumCancelledDate: new Date().toISOString()
        });

        console.log(`Successfully cancelled subscription ${subscriptionId} for user ${userUid}`);
        return res.status(200).json({ status: "success", subscription: response });
    } catch (error) {
        console.error("Failed to cancel subscription:", error);
        return res.status(500).json({ error: error.message });
    }
});

exports.broadcastApkUpdate = onRequest({ cors: true }, async (req, res) => {
    const { token } = req.query;
    if (token !== "my-secret-apk-update-token-2026") {
        return res.status(403).send("Unauthorized");
    }

    try {
        const admin = require("firebase-admin");
        const db = admin.firestore();
        
        console.log("Starting APK Update Clean-up & Premium Broadcast...");
        const usersSnap = await db.collection("users").get();
        console.log(`Found ${usersSnap.size} users to process.`);
        
        const newNotification = {
            id: "apk-update-premium-" + Date.now(),
            text: "📢 New Workout Tracker mobile APK is available! Click 'Download Mobile APK' in the menu to get the latest features.",
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };
        
        const batch = db.batch();
        let notifiedCount = 0;
        
        usersSnap.forEach(userDoc => {
            const data = userDoc.data();
            const systemAlertLogs = data.systemAlertLogs || [];
            
            // 1. Remove all old notifications starting with "apk-update-"
            const filteredLogs = systemAlertLogs.filter(log => !log.id.startsWith("apk-update-"));
            
            // 2. If the user is premium, add the new simple notification
            if (data.isPremium === true) {
                filteredLogs.push(newNotification);
                notifiedCount++;
            }
            
            const userRef = db.collection("users").doc(userDoc.id);
            batch.update(userRef, {
                systemAlertLogs: filteredLogs
            });
        });
        
        await batch.commit();
        console.log(`Cleanup complete. Broadcasted to ${notifiedCount} premium users.`);
        return res.status(200).send(`Success: Cleaned logs for all users. Sent premium alert to ${notifiedCount} users.`);
    } catch (err) {
        console.error("Error updating notifications:", err);
        return res.status(500).send("Error: " + err.message);
    }
});