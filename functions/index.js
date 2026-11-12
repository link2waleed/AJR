const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { setGlobalOptions } = require("firebase-functions/v2");
const admin = require("firebase-admin");

admin.initializeApp();

// Set global options for all functions (optional)
setGlobalOptions({ maxInstances: 10 });

// ─────────────────────────────────────────────────────────────────────────────
// Push helpers
//
// Tokens live in `users/{uid}/private/push.fcmTokens` (owner-only; the user root
// document is readable by every signed-in user). Older app builds still write
// `fcmToken` on the root document: those are read too, then moved to the private
// document and deleted from the root. Tokens FCM reports as dead are removed.
// ─────────────────────────────────────────────────────────────────────────────
const ALERTS_CHANNEL_ID = "ajr_alerts_v6"; // must match CHANNELS.alerts in src/services/NotificationService.js
const DEAD_TOKEN_CODES = new Set([
    "messaging/registration-token-not-registered",
    "messaging/invalid-registration-token",
]);

const pushDocRef = (db, uid) => db.collection("users").doc(uid).collection("private").doc("push");

/** [{ uid, token }] for the given user IDs (deduplicated), migrating legacy root tokens. */
async function getUserTokens(db, userIds) {
    const entries = [];
    const seen = new Set();
    const add = (uid, token) => {
        if (typeof token === "string" && token && !seen.has(token)) {
            seen.add(token);
            entries.push({ uid, token });
        }
    };
    for (const uid of [...new Set(userIds)]) {
        const [privateDoc, rootDoc] = await Promise.all([pushDocRef(db, uid).get(), db.collection("users").doc(uid).get()]);
        const privateTokens = privateDoc.exists && Array.isArray(privateDoc.data().fcmTokens) ? privateDoc.data().fcmTokens : [];
        privateTokens.forEach((t) => add(uid, t));

        const root = rootDoc.exists ? rootDoc.data() : {};
        const legacy = [...(Array.isArray(root.fcmTokens) ? root.fcmTokens : []), root.fcmToken].filter((t) => typeof t === "string" && t);
        if (legacy.length) {
            legacy.forEach((t) => add(uid, t));
            try {
                await pushDocRef(db, uid).set({ fcmTokens: admin.firestore.FieldValue.arrayUnion(...legacy) }, { merge: true });
                await db.collection("users").doc(uid).update({
                    fcmToken: admin.firestore.FieldValue.delete(),
                    fcmTokens: admin.firestore.FieldValue.delete(),
                });
            } catch (e) {
                console.error(`Could not migrate tokens for ${uid}:`, e);
            }
        }
    }
    return entries;
}

/** Remove a dead token everywhere it may be stored. */
async function removeDeadToken(db, uid, token) {
    await pushDocRef(db, uid).set({ fcmTokens: admin.firestore.FieldValue.arrayRemove(token) }, { merge: true });
    const ref = db.collection("users").doc(uid);
    const doc = await ref.get();
    if (doc.exists) {
        const data = doc.data();
        const update = {};
        if (data.fcmToken === token) update.fcmToken = admin.firestore.FieldValue.delete();
        if (Array.isArray(data.fcmTokens) && data.fcmTokens.includes(token)) {
            update.fcmTokens = admin.firestore.FieldValue.arrayRemove(token);
        }
        if (Object.keys(update).length) await ref.update(update);
    }
}

/**
 * Send one notification to every device of the given users.
 * @returns {{ sent: number, failed: number, removed: number }}
 */
async function sendToUsers(db, userIds, { title, body, data, badge }) {
    const entries = await getUserTokens(db, userIds);
    if (entries.length === 0) {
        console.log("No FCM tokens for users:", userIds.join(","));
        return { sent: 0, failed: 0, removed: 0 };
    }
    // FCM requires every data value to be a string
    const stringData = Object.fromEntries(
        Object.entries(data || {}).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)])
    );
    const results = await Promise.allSettled(entries.map(({ token }) => admin.messaging().send({
        token,
        notification: { title, body },
        data: stringData,
        android: {
            priority: "high",
            notification: { sound: "default", channelId: ALERTS_CHANNEL_ID },
        },
        apns: {
            payload: {
                aps: { sound: "default", alert: { title, body }, ...(badge ? { badge } : {}) },
            },
        },
    })));

    let sent = 0;
    let failed = 0;
    let removed = 0;
    for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (r.status === "fulfilled") {
            sent++;
            continue;
        }
        failed++;
        const code = r.reason?.errorInfo?.code || r.reason?.code;
        const { uid, token } = entries[i];
        if (DEAD_TOKEN_CODES.has(code)) {
            try {
                await removeDeadToken(db, uid, token);
                removed++;
            } catch (e) {
                console.error(`Could not remove dead token for ${uid}:`, e);
            }
        } else if (code === "messaging/third-party-auth-error") {
            console.error("APNs rejected the push: the APNs key in Firebase Console → Project settings → " +
                "Cloud Messaging must belong to the Apple team that signs the app.");
        } else {
            console.error(`Failed to send to ${uid}:`, r.reason);
        }
    }
    console.log(`Push sent: ${sent}, failed: ${failed}, dead tokens removed: ${removed}`);
    return { sent, failed, removed };
}

/**
 * Cloud Function: onCircleJoinRequest (v2)
 * 
 * Triggered when a new document is created in the `circleMembers` collection.
 */
exports.onCircleJoinRequestV2 = onDocumentCreated("circleMembers/{docId}", async (event) => {
    const snapshot = event.data;
    if (!snapshot) {
        console.log("No data associated with the event");
        return null;
    }

    const memberData = snapshot.data();

    // Only process pending join requests
    if (memberData.status !== "pending") {
        console.log("Not a pending request, skipping");
        return null;
    }

    const db = admin.firestore();

    try {
        // 1. Get circle details
        const circleDoc = await db.collection("circles").doc(memberData.circleId).get();
        if (!circleDoc.exists) {
            console.log("Circle not found:", memberData.circleId);
            return null;
        }

        const circleData = circleDoc.data();
        const creatorId = circleData.createdBy;
        const circleName = circleData.name || "your circle";

        // 2. Get requester name
        const requesterName = memberData.requesterName || "Someone";

        // 3. Notify every device of the circle creator
        console.log("Sending join-request notification to creator:", creatorId);
        await sendToUsers(db, [creatorId], {
            title: "🔔 Request to Join",
            body: `${requesterName} wants to join "${circleName}"`,
            data: {
                type: "circle_join_request",
                circleId: memberData.circleId,
                requesterId: memberData.userId,
            },
            badge: 1,
        });
        return null;
    } catch (error) {
        console.error("Error sending notification:", error);
        return null;
    }
});

/**
 * Cloud Function: onCircleNudge
 * 
 * Triggered when a new nudge is added to a circle.
 * Sends a push notification to all other members in the circle.
 */
exports.onCircleNudge = onDocumentCreated("circles/{circleId}/nudges/{nudgeId}", async (event) => {
    const snapshot = event.data;
    if (!snapshot) return null;

    const nudgeData = snapshot.data();
    const db = admin.firestore();

    try {
        // 1. Get circle details to check anonymity
        const circleDoc = await db.collection("circles").doc(event.params.circleId).get();
        if (!circleDoc.exists) return null;
        
        const circleData = circleDoc.data();
        const isAnonymous = circleData.isAnonymous === true;

        // 2. Determine display name
        const displayName = isAnonymous ? "Someone" : (nudgeData.senderName || "Someone");

        // 3. Get all circle members to find their FCM tokens
        const membersSnapshot = await db.collection("circleMembers")
            .where("circleId", "==", event.params.circleId)
            .get();

        const userIds = membersSnapshot.docs
            .filter(doc => doc.data().status !== "pending") // only actual members, not join requests
            .map(doc => doc.data().userId)
            .filter(id => id && id !== nudgeData.senderId); // Exclude the sender!

        if (userIds.length === 0) return null;

        // 4. Notify every device of every other member
        await sendToUsers(db, userIds, {
            title: nudgeData.message,
            body: `${displayName} just sent encouragement to the group.`,
            data: {
                type: "circle_nudge",
                circleId: event.params.circleId,
            },
        });
        return null;
    } catch (error) {
        console.error("Error sending circle nudge notification:", error);
        return null;
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// London Unified Prayer Timetable proxy
//
// Keeps the londonprayertimes.com API key on the server (it used to ship inside
// the app bundle) and caches each month in Firestore, so upstream is called
// ~12 times a year regardless of user count.
//
//   GET https://us-central1-<project>.cloudfunctions.net/londonPrayerTimes?date=YYYY-MM-DD
//   → the londonprayertimes.com JSON for that day
//
// One-time setup:
//   firebase functions:secrets:set LONDON_PRAYER_API_KEY
//   firebase deploy --only functions:londonPrayerTimes
// ─────────────────────────────────────────────────────────────────────────────
const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");

const LONDON_PRAYER_API_KEY = defineSecret("LONDON_PRAYER_API_KEY");
const LONDON_MONTHS = ["january", "february", "march", "april", "may", "june", "july",
    "august", "september", "october", "november", "december"];

exports.londonPrayerTimes = onRequest(
    { secrets: [LONDON_PRAYER_API_KEY], cors: true, maxInstances: 5, timeoutSeconds: 30, memory: "256MiB" },
    async (req, res) => {
        const date = String(req.query.date || "");
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
        if (req.method !== "GET" || !match) {
            res.status(400).json({ error: "Use GET ?date=YYYY-MM-DD" });
            return;
        }
        const year = Number(match[1]);
        const month = Number(match[2]);
        const nowYear = new Date().getUTCFullYear();
        if (year < nowYear - 1 || year > nowYear + 1 || month < 1 || month > 12) {
            res.status(400).json({ error: "Date out of range" });
            return;
        }

        const db = admin.firestore();
        const monthId = `${match[1]}-${match[2]}`;
        const monthRef = db.collection("londonPrayerTimes").doc(monthId);

        try {
            let snap = await monthRef.get();
            let times = snap.exists ? snap.data().times : null;

            if (!times || !times[date]) {
                const url = "https://www.londonprayertimes.com/api/times/?format=json" +
                    `&key=${encodeURIComponent(LONDON_PRAYER_API_KEY.value())}` +
                    `&year=${year}&month=${LONDON_MONTHS[month - 1]}`;
                const upstream = await fetch(url);
                if (!upstream.ok) {
                    console.error(`londonPrayerTimes: upstream HTTP ${upstream.status} for ${monthId}`);
                    res.status(502).json({ error: "Upstream unavailable" });
                    return;
                }
                const body = await upstream.json();
                if (!body || !body.times || !body.times[date]) {
                    res.status(502).json({ error: "Upstream returned no data for date" });
                    return;
                }
                times = body.times;
                await monthRef.set({ times, fetchedAt: admin.firestore.FieldValue.serverTimestamp() });
            }

            res.set("Cache-Control", "public, max-age=21600");
            res.json(times[date]);
        } catch (error) {
            console.error("londonPrayerTimes error:", error);
            res.status(500).json({ error: "Internal error" });
        }
    }
);
