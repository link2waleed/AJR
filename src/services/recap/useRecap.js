/**
 * useRecap(selection, show): the recap for a month or year, kept up to date.
 *
 * - Live: Firestore listeners over the selected dates, so a prayer or dhikr logged
 *   anywhere in the app updates every open recap screen at once (also offline).
 * - Day-aware: after midnight, or when the app comes back to the foreground on a
 *   new day, "today" moves on and the range grows to include it.
 * - Keeps showing the last good recap if a listener fails after the first load.
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { buildRecap, getRecapRange, RECAP_ITEMS, ymd } from './recapStats';
import { loadRecapProfile, subscribeRecapDays } from './recapData';

const msToNextDay = (now = new Date()) => {
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
    return Math.max(1000, next.getTime() - now.getTime());
};

/** Today's date key; changes at midnight and when the app returns on a new day. */
const useTodayKey = () => {
    const [todayKey, setTodayKey] = useState(() => ymd(new Date()));
    useEffect(() => {
        let timer = null;
        const refresh = () => {
            setTodayKey(ymd(new Date()));
            clearTimeout(timer);
            timer = setTimeout(refresh, msToNextDay());
        };
        timer = setTimeout(refresh, msToNextDay());
        const sub = AppState.addEventListener('change', (state) => {
            if (state === 'active') refresh();
        });
        return () => {
            clearTimeout(timer);
            sub?.remove?.();
        };
    }, []);
    return todayKey;
};

export const useRecap = (selection, show = RECAP_ITEMS) => {
    const [state, setState] = useState({ loading: true, error: null, recap: null, profile: null });
    const [profile, setProfile] = useState(null);
    const todayKey = useTodayKey();
    const key = selection ? `${selection.period}-${selection.year}-${selection.month}` : '';
    const showKey = (show || []).join(',');

    useEffect(() => {
        let live = true;
        loadRecapProfile()
            .then((p) => { if (live) setProfile(p); })
            .catch((error) => { if (live) setState({ loading: false, error, recap: null, profile: null }); });
        return () => { live = false; };
    }, []);

    useEffect(() => {
        if (!selection || !profile) return undefined;
        const today = new Date();
        const range = getRecapRange(selection, today, profile.since);
        const build = (days) => buildRecap(days, range, { tracked: profile.tracked, show, today });
        if (!range.keys.length) {
            setState({ loading: false, error: null, recap: build({}), profile });
            return undefined;
        }
        setState((s) => ({ ...s, loading: !s.recap || s.recapKey !== key, error: null }));
        return subscribeRecapDays(
            range.keys[0],
            range.keys[range.keys.length - 1],
            (days) => setState({ loading: false, error: null, recap: build(days), profile, recapKey: key }),
            (error) => {
                console.warn('Recap: live update failed', error?.message);
                // Keep the last good recap on screen; only show the error if there is nothing yet
                setState((s) => (s.recap && s.recapKey === key ? s : { loading: false, error, recap: null, profile }));
            },
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, showKey, profile, todayKey]);

    return state;
};
