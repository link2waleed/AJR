/**
 * Hijri correction from the remote config, so the app can follow Saudi Arabia's
 * moon-sighting announcements without an app update.
 *
 * The app follows the Umm al-Qura calendar, which is calculated in advance. When
 * Saudi Arabia announces a month start a day apart from it (e.g. the moon is not
 * seen and the month is completed to 30 days), add to the remote config JSON
 * (src/update-screens/UpdateService.js, REMOTE_CONFIG_URL):
 *
 *   "hijriCorrection": { "days": -1, "from": "2027-02-08" }
 *
 *   e.g. the app (Umm al-Qura) starts Ramadan on Mon 8 Feb 2027 but Saudi Arabia
 *   announces Tue 9 Feb: from 8 Feb every Islamic date moves a day back, so 8 Feb is
 *   30 Sha'ban and 9 Feb is 1 Ramadan.
 *
 *   days   -1: the month began a day LATER than Umm al-Qura (Islamic dates move a day back)
 *          +1: the month began a day EARLIER (Islamic dates move a day forward)
 *   from   first day (Gregorian, YYYY-MM-DD) the correction applies; optional
 *   until  last day it applies, inclusive; optional (without it, it applies until removed)
 *
 * A list of such objects is accepted too. Remove the field (or "days": 0) to undo.
 * It moves everything that uses the Islamic date: the Hijri date on Home and Prayer
 * Times, Ramadan / Eid banners and pop-ups, the Ramadan journal prompt and daily
 * challenge, White Days pop-up and notification, and Umm al-Qura's Ramadan Isha.
 *
 * The last correction downloaded is kept on the phone, so it applies offline too.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getHijriCorrection, parseHijriCorrection, setHijriCorrection } from './prayer/hijri';
import { notifySeasonChange } from '../components/seasonal/seasonClock';
import FreeAccess from './freeAccess';

export const HIJRI_CORRECTION_KEY = 'hijri.correction';
/** Download the config at most this often (launch and returns to the app). */
export const REFRESH_INTERVAL_MS = 60 * 60 * 1000;

const sameAs = (list) => JSON.stringify(list) === JSON.stringify(getHijriCorrection());

let loading = null;
let fetching = null;
let lastFetchedAt = 0;

/** The Islamic date may have changed: recalculate screens, saved prayer data and notifications. */
const applyEverywhere = async ({ resyncNotifications }) => {
    notifySeasonChange();
    try {
        await require('./PrayerTimeService').default.refreshForCalendarChange();
    } catch (e) {
        console.warn('[HijriCorrection] could not refresh prayer data:', e?.message);
    }
    if (!resyncNotifications) return;
    try {
        await require('./NotificationService').default.resyncPrayerNotifications();
    } catch (e) {
        console.warn('[HijriCorrection] could not reschedule notifications:', e?.message);
    }
};

/** Load the correction saved on the phone (once). Resolves when it is in use. */
const ready = () => {
    if (!loading) {
        loading = (async () => {
            try {
                const saved = parseHijriCorrection(JSON.parse(await AsyncStorage.getItem(HIJRI_CORRECTION_KEY)));
                if (!saved.length || sameAs(saved)) return;
                setHijriCorrection(saved);
                // Anything calculated before this loaded used the uncorrected date
                await applyEverywhere({ resyncNotifications: false });
            } catch (e) { /* nothing saved, or unreadable: no correction */ }
        })();
    }
    return loading;
};

/**
 * Use the `hijriCorrection` of a downloaded remote config. A config without it
 * clears the correction. Returns true when the correction changed.
 */
const applyRemoteConfig = async (config, { resyncNotifications = true } = {}) => {
    if (!config || typeof config !== 'object') return false;
    await ready();
    const next = parseHijriCorrection(config.hijriCorrection);
    if (sameAs(next)) return false;
    setHijriCorrection(next);
    console.log('[HijriCorrection] now', next.length ? JSON.stringify(next) : 'none (Umm al-Qura)');
    await AsyncStorage.setItem(HIJRI_CORRECTION_KEY, JSON.stringify(next)).catch(() => { });
    await applyEverywhere({ resyncNotifications });
    return true;
};

/**
 * Load the saved correction, then (at most every REFRESH_INTERVAL_MS) download the
 * remote config in the background. Resolves once the saved correction is in use;
 * the download never delays the caller. If the download fails the saved one stays.
 */
const refresh = async ({ force = false } = {}) => {
    await ready();
    if (fetching || (!force && Date.now() - lastFetchedAt < REFRESH_INTERVAL_MS)) return;
    fetching = (async () => {
        try {
            const config = await require('../update-screens/UpdateService').default.fetchRemoteConfig();
            if (!config) return;
            lastFetchedAt = Date.now();
            // The same download carries the free-access switch
            await FreeAccess.applyRemoteConfig(config).catch(() => { });
            await applyRemoteConfig(config);
        } catch (e) {
            console.warn('[HijriCorrection] refresh failed:', e?.message);
        } finally {
            fetching = null;
        }
    })();
};

/** For tests: wait for a background download started by refresh(). */
const settled = () => fetching || Promise.resolve();

const HijriCorrection = { ready, refresh, applyRemoteConfig, settled };
export default HijriCorrection;
