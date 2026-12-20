/**
 * Free access for everyone (e.g. during Ramadan), switched on from the remote
 * config without an app update (src/update-screens/UpdateService.js,
 * REMOTE_CONFIG_URL):
 *
 *   "freeAccess": { "from": "2027-02-07", "until": "2027-03-10" }
 *
 *   from   first day (phone's local date, YYYY-MM-DD) with free access; optional
 *   until  last day with free access, inclusive; optional (without it, free until removed)
 *
 * Remove the field (or add "enabled": false) to switch it off. A malformed entry
 * (a date that isn't YYYY-MM-DD, or "from" after "until") is ignored: the paywall stays.
 *
 * While it is on, nobody is sent to the paywall (app start, sign-in, end of
 * onboarding) and every feature is open. Paying subscribers keep their subscription
 * and are charged as usual. When it ends, people without a subscription see the
 * paywall the next time the app starts.
 *
 * The last setting downloaded is kept on the phone, so it applies offline too.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const FREE_ACCESS_KEY = 'freeAccess.window';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s) => typeof s === 'string' && DAY.test(s)
    && !isNaN(new Date(`${s}T12:00:00Z`).getTime())
    && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;

/** Phone's local calendar day, e.g. "2027-02-07". */
export const localDay = (date = new Date()) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Remote value → { from, until } (either may be null), or null when off or invalid. */
export const parseFreeAccess = (value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    if (value.enabled === false || value.enabled === 'false') return null;
    const from = value.from ?? null;
    const until = value.until ?? null;
    if (from !== null && !isDay(from)) return null;
    if (until !== null && !isDay(until)) return null;
    if (from && until && from > until) return null;
    return { from, until };
};

/** True when `window` covers the phone's local date of `date`. */
export const isFreeAccessOn = (window, date = new Date()) => {
    if (!window) return false;
    const today = localDay(date);
    return (!window.from || window.from <= today) && (!window.until || today <= window.until);
};

/** "10 Mar" for "2027-03-10" (phone's language). */
export const formatFreeAccessDay = (day) => {
    if (!isDay(day)) return '';
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d, 12).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

let current = null;
let loading = null;
const listeners = new Set();

const set = (next) => {
    if (JSON.stringify(next) === JSON.stringify(current)) return false;
    current = next;
    listeners.forEach((fn) => { try { fn(current); } catch (e) { /* listener error */ } });
    return true;
};

/** Load the setting saved on the phone (once). */
const ready = () => {
    if (!loading) {
        loading = (async () => {
            try {
                const saved = parseFreeAccess(JSON.parse(await AsyncStorage.getItem(FREE_ACCESS_KEY)));
                if (saved) set(saved);
            } catch (e) { /* nothing saved, or unreadable: off */ }
        })();
    }
    return loading;
};

/** Use the `freeAccess` of a downloaded remote config; a config without it switches it off. */
const applyRemoteConfig = async (config) => {
    if (!config || typeof config !== 'object') return false;
    await ready();
    const next = parseFreeAccess(config.freeAccess);
    if (!set(next)) return false;
    console.log('[FreeAccess] now', next ? JSON.stringify(next) : 'off');
    await AsyncStorage.setItem(FREE_ACCESS_KEY, JSON.stringify(next)).catch(() => { });
    return true;
};

/** Free access today? (Uses what is loaded; call ready() first at startup.) */
const isActive = (date = new Date()) => isFreeAccessOn(current, date);

/** The current window ({ from, until } or null). */
const get = () => current;

/** Called with the new window whenever it changes. Returns an unsubscribe function. */
const subscribe = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
};

/** For tests: forget everything loaded. */
const _reset = () => { current = null; loading = null; listeners.clear(); };

const FreeAccess = { ready, applyRemoteConfig, isActive, get, subscribe, _reset };
export default FreeAccess;
