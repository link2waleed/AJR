/**
 * Today's Ramadan / Eid banner and the seasonal pop-up for Home.
 *
 * - Banner and pop-up follow services/islamicSeasons for today's date, refreshed when
 *   Home comes back into focus or the app returns to the foreground (e.g. the next day).
 * - Each pop-up is shown once (its key is remembered on the phone).
 * - Development builds only: open ajr://season-preview?date=2027-02-08 to preview a
 *   date (add &reset=1 to see its pop-up again); ajr://season-preview clears it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { getBanner, getPopup } from '../../services/islamicSeasons';
import { seasonNow, isPreviewing, setSeasonPreview, onSeasonPreviewChange } from './seasonClock';

const SHOWN_KEY = 'seasonal.popupsShown';
const POPUP_DELAY_MS = 900;
const today = seasonNow;
const devLog = (...args) => { if (__DEV__) console.log('[SEASONAL]', ...args); };
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

const readShown = async () => {
    try {
        const list = JSON.parse(await AsyncStorage.getItem(SHOWN_KEY));
        return Array.isArray(list) ? list : [];
    } catch (e) {
        return [];
    }
};

const markShown = async (key) => {
    const list = await readShown();
    if (list.includes(key)) return;
    // Keep the last 40 keys: a year of White Days plus Ramadan
    await AsyncStorage.setItem(SHOWN_KEY, JSON.stringify([...list, key].slice(-40))).catch(() => { });
};

export default function useSeasonal({ blocked = false } = {}) {
    const [date, setDate] = useState(today);
    const [popup, setPopup] = useState(null);
    const timer = useRef(null);

    const refreshDate = useCallback(() => {
        const now = today();
        setDate((prev) => (dayKey(prev) === dayKey(now) && !isPreviewing() ? prev : now));
    }, []);

    useFocusEffect(useCallback(() => {
        refreshDate();
    }, [refreshDate]));

    useEffect(() => {
        const sub = AppState.addEventListener('change', (state) => {
            if (state === 'active') refreshDate();
        });
        return () => sub?.remove?.();
    }, [refreshDate]);

    // The Hijri correction (remote config) or a preview date changed: recalculate
    useEffect(() => onSeasonPreviewChange(() => setDate(today())), []);

    // Development: preview another day with a link
    useEffect(() => {
        if (!__DEV__) return undefined;
        const handle = async ({ url }) => {
            if (!url || !url.includes('season-preview')) return;
            devLog('preview link', url);
            const match = url.match(/date=(\d{4})-(\d{2})-(\d{2})/);
            setSeasonPreview(match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : null);
            if (/reset=1/.test(url)) await AsyncStorage.removeItem(SHOWN_KEY).catch(() => { });
            setPopup(null);
            setDate(today());
        };
        const sub = Linking.addEventListener('url', handle);
        Linking.getInitialURL().then((url) => url && handle({ url })).catch(() => { });
        return () => sub?.remove?.();
    }, []);

    const banner = useMemo(() => getBanner(date), [date]);

    // Pop-up due today, if not seen and nothing else (e.g. the update prompt) is showing
    useEffect(() => {
        clearTimeout(timer.current);
        if (blocked) return undefined;
        const due = getPopup(date);
        devLog('date', date.toDateString(), '→ banner', getBanner(date)?.id || 'none', '· pop-up', due?.id || 'none', blocked ? '(waiting: update prompt)' : '');
        if (!due) return undefined;
        let live = true;
        readShown().then((shown) => {
            if (live && shown.includes(due.key)) devLog('pop-up already seen:', due.key);
            if (!live || shown.includes(due.key)) return;
            timer.current = setTimeout(() => {
                if (!live) return;
                devLog('showing pop-up', due.id);
                setPopup(due);
            }, POPUP_DELAY_MS);
        });
        return () => { live = false; clearTimeout(timer.current); };
    }, [date, blocked]);

    const closePopup = useCallback(() => {
        setPopup((current) => {
            if (current) devLog('pop-up closed', current.id);
            if (current) markShown(current.key);
            return null;
        });
    }, []);

    return { banner, popup, closePopup };
}
