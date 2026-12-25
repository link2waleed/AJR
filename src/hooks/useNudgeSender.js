/**
 * The "Send Encouragement" pop-up of a Circle.
 *
 * Firestore saves a nudge on the phone at once (the live list shows it straight away)
 * and its promise only settles when the server confirms, which on a weak connection
 * can take very long. So never wait for it: the pop-up closes on tap and another nudge
 * can be sent right after. Only a rejected nudge shows an error.
 */
import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import FirebaseService from '../services/FirebaseService';

export const useNudgeSender = (circleId) => {
    const [visible, setVisible] = useState(false);
    // One message per opening: a double tap while the pop-up slides away sends once
    const sentRef = useRef(false);

    const open = useCallback(() => {
        sentRef.current = false;
        setVisible(true);
    }, []);
    const close = useCallback(() => setVisible(false), []);

    const send = useCallback((message, senderName) => {
        if (sentRef.current) return;
        sentRef.current = true;
        setVisible(false);
        FirebaseService.sendCircleNudge(circleId, message, senderName).catch(() => {
            Alert.alert('Error', 'Failed to send nudge. Please try again.');
        });
    }, [circleId]);

    return { visible, open, close, send };
};

export default useNudgeSender;
