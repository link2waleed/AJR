/**
 * Live recap data from Firestore:
 * users/{uid}/daily-prayers | daily-quran | daily-dhikr | daily-journals | daily-rings/{YYYY-MM-DD}
 * (one listener per collection over the date range), plus who the user is and
 * which rings they track.
 *
 * Listeners, not one-off reads: a prayer ticked or a dhikr counted while a recap
 * screen is open (or still in the navigation stack) shows up straight away, and
 * offline writes appear too because Firestore applies local writes to listeners.
 */
import auth from '@react-native-firebase/auth';
import firestore, { documentId } from '@react-native-firebase/firestore';
import FirebaseService from '../FirebaseService';
import { parseCreationTime } from '../subscriptionAccess';
import { normalizeStoredDay, RECAP_ITEMS } from './recapStats';

// daily-rings: rings the user marked done by hand on the dashboard (FirebaseService.updateActivityCompletion)
const COLLECTIONS = { prayers: 'daily-prayers', quran: 'daily-quran', dhikr: 'daily-dhikr', journal: 'daily-journals', rings: 'daily-rings' };
const DAY_ID = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Calls onDays(days) with normalised days by "YYYY-MM-DD" once every collection has
 * answered, then again on every change. onError(error) if a listener fails.
 * @returns {() => void} unsubscribe
 */
export const subscribeRecapDays = (startKey, endKey, onDays, onError) => {
    const user = auth().currentUser;
    if (!user) {
        onError?.(new Error('Not signed in'));
        return () => { };
    }
    const userRef = firestore().collection('users').doc(user.uid);
    const idField = documentId(); // v24: a named export, not FieldPath.documentId()
    const docsByKind = {};
    let stopped = false;

    const emit = () => {
        if (stopped || Object.keys(docsByKind).length < Object.keys(COLLECTIONS).length) return;
        const raw = {};
        for (const [kind, docs] of Object.entries(docsByKind)) {
            for (const [day, data] of docs) {
                raw[day] = raw[day] || {};
                raw[day][kind] = data;
            }
        }
        const days = {};
        for (const [day, docs] of Object.entries(raw)) days[day] = normalizeStoredDay(docs);
        onDays(days);
    };

    const unsubscribers = Object.entries(COLLECTIONS).map(([kind, name]) => userRef.collection(name)
        .where(idField, '>=', startKey)
        .where(idField, '<=', endKey)
        .onSnapshot(
            (snap) => {
                docsByKind[kind] = snap.docs.filter((doc) => DAY_ID.test(doc.id)).map((doc) => [doc.id, doc.data()]);
                emit();
            },
            (error) => {
                if (!stopped) onError?.(error);
            },
        ));

    return () => {
        stopped = true;
        unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
};

/** Name, account start and the rings the user tracks. */
export const loadRecapProfile = async () => {
    const user = auth().currentUser;
    const profile = {
        name: (user?.displayName || '').trim().split(/\s+/)[0] || '',
        since: parseCreationTime(user?.metadata?.creationTime),
        tracked: [...RECAP_ITEMS],
    };
    try {
        const info = await FirebaseService.getOnboardingInfo();
        const acts = info?.selectedActivities;
        if (acts && typeof acts === 'object') {
            const tracked = [
                acts.prayers !== false && 'prayer',
                acts.dhikr !== false && 'dhikr',
                acts.quran !== false && 'quran',
                acts.journaling !== false && 'journal',
            ].filter(Boolean);
            if (tracked.length) profile.tracked = tracked;
        }
    } catch (e) {
        console.warn('Recap: could not read selected activities', e?.message);
    }
    return profile;
};
