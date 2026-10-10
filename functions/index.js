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

exports.aiCoach = onRequest({ cors: true }, async (req, res) => {
    if (req.method !== "POST") {
        return res.status(405).send("Method Not Allowed");
    }

    const { habitsData, userUid, longTermGoal, analysisType } = req.body;

    if (!userUid || (!habitsData && !longTermGoal)) {
        return res.status(400).json({ error: "Missing required attributes: userUid, along with habitsData or longTermGoal." });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.status(503).json({ error: "Gemini API key is not configured on the server." });
    }

    try {
        const { GoogleGenerativeAI } = require("@google/generative-ai");
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({
            model: "gemini-1.5-flash",
            generationConfig: { responseMimeType: "application/json" }
        });

        let prompt = "";
        let searchResearch = "";
        let searchUsed = false;

        if (analysisType === "goal" || !habitsData || Object.keys(habitsData).length === 0) {
            try {
                const searchModel = genAI.getGenerativeModel({
                    model: "gemini-1.5-flash",
                    tools: [{ googleSearch: {} }]
                });
                const searchQuery = `Perform an online web search to find the best, most up-to-date, actionable roadmaps, strategies, and concrete tasks needed to achieve this long-term goal: "${longTermGoal}". Focus on real, actionable, modern steps (not generic high-level habits, but specific daily/weekly tasks like "Create a promotional video for TikTok/Instagram", "Contact influencers for marketing outreach", "Review competitor pricing models", "Draft sales copy"). Synthesize the key steps and actionable recommendations.`;
                const searchResult = await searchModel.generateContent(searchQuery);
                const searchResponse = await searchResult.response;
                searchResearch = searchResponse.text();
                searchUsed = true;
                console.log("Successfully performed Gemini Google Search grounding.");
            } catch (searchErr) {
                console.error("Google Search grounding failed, falling back to standard synthesis:", searchErr);
            }
        }

        if (analysisType === "goal" || !habitsData || Object.keys(habitsData).length === 0) {
            if (searchUsed) {
                prompt = `
You are an elite, world-class Habit Designer and Strategic Vision Coach.
The user has set the following long-term goal: "${longTermGoal || 'Not specified'}"

We have performed an online search to find the most modern, up-to-date strategies and actionable tasks for this goal. Here is the search research synthesis:
"${searchResearch}"

Please format this research into a highly detailed, actionable structured JSON response matching the following schema format:
{
  "report": "### 🎯 Goal Breakdown & Roadmaps\\nProvide a rigorous, step-by-step breakdown of how to transition this long-term goal from a dream into concrete, sequential milestones (e.g., Month 1, Month 3, Month 6 roadmap).\\n\\n### 🧠 Psychological Reframing & Tactical Steps\\nIdentify common psychological barriers or friction points for this goal (e.g., procrastination, overwhelm, fatigue) and provide strategic cognitive reframing. Suggest precise daily/weekly tasks that help build momentum.\\n\\n### ⚡ Action Plan & Roadblock Mitigation\\nDiscuss potential obstacles (e.g., lack of time, environmental distractions) and outline a proactive mitigation plan to handle them.\\n\\n### 💡 Expert Strategy Advice\\nProvide one high-leverage expert recommendation or scientific trick (e.g., environmental design, implementation intentions) to double their chances of success.",
  "suggestedTasks": [
    "Concrete daily task description 1 (max 50 chars)",
    "Concrete daily task description 2 (max 50 chars)",
    "Concrete daily task description 3 (max 50 chars)"
  ]
}

Ensure the "suggestedTasks" contains 3-5 of the absolute BEST, most high-leverage, concrete daily tasks (not generic habits, but specific actionable tasks like "Create a promotional video for TikTok/Instagram", "Contact 5 influencers for marketing outreach", "Review 3 competitor feature pages", or "Draft sales page landing copy") that will immediately help them take action today to achieve this goal.
Only return valid JSON. Do not include markdown code block formatting (like \`\`\`json) inside the JSON response itself.
`;
            } else {
                prompt = `
You are an elite, world-class Habit Designer and Strategic Vision Coach.
The user has set the following long-term goal: "${longTermGoal || 'Not specified'}"

Please perform a deep strategic analysis of this goal and provide a highly detailed, actionable response.
Structure your JSON response matching the following schema format:
{
  "report": "### 🎯 Goal Breakdown & Roadmaps\\nProvide a rigorous, step-by-step breakdown of how to transition this long-term goal from a dream into concrete, sequential milestones (e.g., Month 1, Month 3, Month 6 roadmap).\\n\\n### 🧠 Psychological Reframing & Tactical Steps\\nIdentify common psychological barriers or friction points for this goal (e.g., procrastination, overwhelm, fatigue) and provide strategic cognitive reframing. Suggest precise daily/weekly tasks that help build momentum.\\n\\n### ⚡ Action Plan & Roadblock Mitigation\\nDiscuss potential obstacles (e.g., lack of time, environmental distractions) and outline a proactive mitigation plan to handle them.\\n\\n### 💡 Expert Strategy Advice\\nProvide one high-leverage expert recommendation or scientific trick (e.g., environmental design, implementation intentions) to double their chances of success.",
  "suggestedTasks": [
    "Concrete daily task description 1 (max 50 chars)",
    "Concrete daily task description 2 (max 50 chars)",
    "Concrete daily task description 3 (max 50 chars)"
  ]
}

Ensure the "suggestedTasks" contains 3-5 of the absolute BEST, most high-leverage, concrete daily tasks (not generic habits, but specific actionable tasks like "Create a promotional video for TikTok/Instagram", "Contact 5 influencers for marketing outreach", "Review 3 competitor feature pages", or "Draft sales page landing copy") that will immediately help them take action today to achieve this goal.
Only return valid JSON. Do not include markdown code block formatting (like \`\`\`json) inside the JSON response itself.
`;
            }
        } else {
            prompt = `
You are a highly supportive, expert Habit and Productivity Coach.
Analyze the following user's monthly habit tracking dataset:
${JSON.stringify(habitsData, null, 2)}
Goal context (if provided): "${longTermGoal || 'None'}"

Provide a structured JSON response matching the following schema format:
{
  "report": "### 🤖 Performance Rank & Summary\\nProvide an encouraging performance analysis summarizing how they executed their routines this month. Praise consistency and pacing.\\n\\n### 💪 Key Strengths\\nHighlight positive trends, streaks, and check-in pacing achievements.\\n\\n### 📈 Growth Opportunities & Strategy\\nIdentify lagging habits and provide practical, actionable strategies (e.g., reducing friction, visual cues, time blocking) to improve them.\\n\\n### ⚡ Actionable 7-Day Challenge\\nProvide one specific, highly achievable mini-challenge for the next 7 days based on their lowest-performing habit to kick-start momentum.",
  "suggestedTasks": []
}

Only return valid JSON. Do not include markdown code block formatting (like \`\`\`json) inside the JSON response itself.
`;
        }

        const result = await model.generateContent(prompt);
        const response = await result.response;
        const text = response.text();

        let parsedResult;
        try {
            parsedResult = JSON.parse(text);
        } catch (e) {
            console.error("Failed to parse Gemini JSON response:", text, e);
            parsedResult = {
                report: text,
                suggestedTasks: []
            };
        }

        return res.status(200).json(parsedResult);
    } catch (error) {
        console.error("AI Coach API Error:", error);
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