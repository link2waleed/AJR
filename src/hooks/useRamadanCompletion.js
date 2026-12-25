/**
 * Who in the Circle completed today's Ramadan challenge (live), and marking your own.
 *
 * The tick shows at once and is saved in the background: Firestore keeps it on the phone
 * and its promise only settles when the server confirms, so waiting for it would leave
 * the button spinning on a weak connection. A rejected change is undone with an error.
 */
import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import FirebaseService from '../services/FirebaseService';

/** Taps closer together than this count as one (an accidental double tap would undo itself). */
export const DOUBLE_TAP_MS = 500;

export const useRamadanCompletion = (challengeKey, memberIds, currentUserId) => {
    const [completed, setCompleted] = useState(() => new Set());
    const lastTapAt = useRef(0);
    const changeId = useRef(0);
    const idsKey = memberIds.join(',');

    useEffect(() => {
        if (!challengeKey) return undefined;
        return FirebaseService.listenToRamadanChallenge(challengeKey, memberIds, setCompleted);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [challengeKey, idsKey]);

    const isDone = completed.has(currentUserId);

    const toggle = () => {
        const now = Date.now();
        if (Math.abs(now - lastTapAt.current) < DOUBLE_TAP_MS) return;
        lastTapAt.current = now;
        const id = ++changeId.current;
        const show = (done) => setCompleted((prev) => {
            const next = new Set(prev);
            if (done) next.add(currentUserId); else next.delete(currentUserId);
            return next;
        });
        show(!isDone);
        FirebaseService.setRamadanChallengeDone(challengeKey, !isDone).catch((e) => {
            console.error('Ramadan challenge update failed:', e);
            if (id === changeId.current) show(isDone); // unless changed again since
            Alert.alert('Error', 'Could not update the challenge. Please try again.');
        });
    };

    return { completed, isDone, toggle };
};

export default useRamadanCompletion;
