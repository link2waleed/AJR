/**
 * PrayerTimeService
 *
 * Prayer times are calculated ON THE DEVICE (adhan-js, see services/prayer/)
 * using the calculation method of the user's country, so they work offline,
 * never depend on a third-party API being up, and match the local authority.
 *
 *   - Method:   automatic by country (services/prayer/methods.js) or user's choice
 *   - Asr:      user's choice, else regional default (Hanafi in South/Central Asia)
 *   - High-latitude rule + polar-circle resolution always applied
 *   - London:   official London Unified Prayer Timetable via our Cloud Function
 *               proxy (falls back to on-device calculation if unreachable)
 *
 * Accuracy against official timetables is checked by
 * `npm run verify:prayer-times`.
 */

import StorageService from './StorageService';
import { calculateDayWithNeighbours } from './prayer/calculator';
import {
    METHODS,
    listMethods,
    recommendMethodKey,
    recommendSchool,
    countryFromTimeZone,
    isValidMethodKey,
    isValidHighLatitudeRule,
    HIGH_LATITUDE_RULES,
} from './prayer/methods';
import {
    PRAYER_ORDER,
    getDeviceTimeZone,
    ymdInZone,
    formatHHMM,
    zonedTimeToUtc,
    parseTimeInZone,
    buildDayInstants,
    getPrayerStatus,
    reviveInstants,
    projectInstantsToDay,
    getZonedParts,
    addMinutes,
    addDays,
} from './prayer/time';
import { getHijriDate, formatHijriDate } from './prayer/hijri';

// Cloud Function proxy for londonprayertimes.com (keeps the API key server-side).
// See functions/index.js → londonPrayerTimes.
const LONDON_PROXY_URL = 'https://us-central1-ajrapp-8398a.cloudfunctions.net/londonPrayerTimes';
const LONDON_TIMEZONE = 'Europe/London';
const NETWORK_TIMEOUT_MS = 6000;
const RETRY_AFTER_FAILURE_MS = 10 * 60 * 1000; // back off from the network after a failure

const LONDON_BOUNDS = {
    minLat: 51.28,
    maxLat: 51.70,
    minLng: -0.51,
    maxLng: 0.33,
};

const PRAYER_DISPLAY_NAMES = {
    Fajr: 'Fajr',
    Sunrise: 'Sunrise',
    Dhuhr: 'Dhuhr',
    Asr: 'Asr',
    Maghrib: 'Maghrib',
    Isha: 'Isha',
};

const ADJUSTMENT_KEYS = { Fajr: 'fajr', Sunrise: 'sunrise', Dhuhr: 'dhuhr', Asr: 'asr', Maghrib: 'maghrib', Isha: 'isha' };
const GREGORIAN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

// ─── small helpers ───────────────────────────────────────────

const isInLondon = (latitude, longitude) => (
    latitude >= LONDON_BOUNDS.minLat &&
    latitude <= LONDON_BOUNDS.maxLat &&
    longitude >= LONDON_BOUNDS.minLng &&
    longitude <= LONDON_BOUNDS.maxLng
);

const withTimeout = (promise, ms = NETWORK_TIMEOUT_MS) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms);
    promise.then(
        (v) => { clearTimeout(t); resolve(v); },
        (e) => { clearTimeout(t); reject(e); },
    );
});

const toIsoMap = (instants) => {
    const out = {};
    for (const name of PRAYER_ORDER) {
        if (instants?.[name]) out[name] = new Date(instants[name]).toISOString();
    }
    return out;
};

/**
 * Parse time string (HH:MM) into a Date on `baseDate`'s device-local day.
 * Kept for backward compatibility; prefer parseTimeToDateWithTimezone.
 */
const parseTimeToDate = (timeString, baseDate = new Date()) => {
    if (!timeString) return null;
    const [hours, minutes] = timeString.split(' ')[0].split(':').map(Number);
    const date = new Date(baseDate);
    date.setHours(hours, minutes, 0, 0);
    return date;
};

/**
 * "HH:MM" in an IANA timezone on the calendar day of `baseDate` → absolute Date.
 * The UTC offset is taken at the prayer instant itself, so DST-transition
 * days are handled correctly.
 */
const parseTimeToDateWithTimezone = (timeString, timezone = 'UTC', baseDate = new Date()) =>
    parseTimeInZone(timeString, timezone || 'UTC', baseDate);

const formatTo12Hour = (timeString) => {
    if (!timeString) return '';
    const [hours, minutes] = timeString.split(' ')[0].split(':').map(Number);
    const period = hours >= 12 ? 'PM' : 'AM';
    const hour12 = hours % 12 || 12;
    return `${hour12}:${minutes.toString().padStart(2, '0')} ${period}`;
};

/** Backward-compatible name; the device timezone is now always authoritative. */
const estimateTimezoneFromCoordinates = () => getDeviceTimeZone();

// ─── location → country (for method selection) ──────────────

const geoMemo = new Map(); // locationHash → geo
let geocodeUnavailableUntil = 0;

const getCountryInfo = async (latitude, longitude) => {
    const memoKey = `${Math.round(latitude * 100) / 100},${Math.round(longitude * 100) / 100}`;
    if (geoMemo.has(memoKey)) return geoMemo.get(memoKey);

    const cached = await StorageService.getPrayerGeo(latitude, longitude);
    if (cached?.sameLocation && cached.isoCountryCode) {
        geoMemo.set(memoKey, cached);
        return cached;
    }

    if (Date.now() >= geocodeUnavailableUntil) {
        try {
            const Location = require('expo-location');
            const results = await withTimeout(Location.reverseGeocodeAsync({ latitude, longitude }));
            const r = results?.[0];
            if (r?.isoCountryCode) {
                const geo = {
                    city: r.city || r.subregion || r.region || 'Unknown',
                    country: r.country || '',
                    isoCountryCode: r.isoCountryCode.toUpperCase(),
                };
                await StorageService.savePrayerGeo(latitude, longitude, geo);
                geoMemo.set(memoKey, geo);
                return geo;
            }
        } catch (e) {
            console.warn('PrayerTimeService: reverse geocoding unavailable, using timezone fallback:', e?.message);
            geocodeUnavailableUntil = Date.now() + RETRY_AFTER_FAILURE_MS;
        }
    }

    // Offline: the device timezone is a reliable country hint; else last known.
    const tzCountry = countryFromTimeZone(getDeviceTimeZone());
    const geo = {
        city: cached?.sameLocation ? cached.city : 'Unknown',
        country: cached?.sameLocation ? cached.country : '',
        isoCountryCode: tzCountry || cached?.isoCountryCode || null,
    };
    // Not memoised: retry geocoding next time.
    return geo;
};

// ─── London Unified Prayer Timetable ─────────────────────────

const londonMemo = new Map(); // YYYY-MM-DD → timings (session cache)
let londonUnavailableUntil = 0; // skip the network for a while after a failure

/** London API returns 12-hour times without AM/PM for afternoon prayers. */
const londonTo24 = (value, prayer) => {
    if (!value) return value;
    let [h, m] = value.split(':').map(Number);
    if (prayer === 'Dhuhr' && h < 10) h += 12;
    if (['Asr', 'Maghrib', 'Isha'].includes(prayer) && h < 12) h += 12;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const LONDON_BOUNDS_BY_PRAYER = {
    Fajr: [1, 7], Sunrise: [3, 9], Dhuhr: [11, 14], Asr: [13, 19], Maghrib: [15, 22], Isha: [17, 24],
};

/**
 * Official London timings for a date (YYYY-MM-DD, London time), or null.
 * @returns {Promise<{Fajr, Sunrise, Dhuhr, Asr, Maghrib, Isha} | null>}
 */
const fetchLondonTimings = async (ymd, school) => {
    const memoKey = `${ymd}|${school}`;
    if (londonMemo.has(memoKey)) return londonMemo.get(memoKey);
    // A published timetable day never changes: once downloaded, reuse it (also offline)
    const saved = await StorageService.getLondonTimetableDay(memoKey);
    if (saved) {
        londonMemo.set(memoKey, saved);
        return saved;
    }
    if (Date.now() < londonUnavailableUntil) return null;
    try {
        const res = await withTimeout(fetch(`${LONDON_PROXY_URL}?date=${ymd}`));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const timings = {
            Fajr: londonTo24(data.fajr, 'Fajr'),
            Sunrise: londonTo24(data.sunrise, 'Sunrise'),
            Dhuhr: londonTo24(data.dhuhr, 'Dhuhr'),
            Asr: londonTo24(school === 1 ? data.asr_2 : data.asr, 'Asr'),
            Maghrib: londonTo24(data.magrib, 'Maghrib'),
            Isha: londonTo24(data.isha, 'Isha'),
        };
        for (const [name, [min, max]] of Object.entries(LONDON_BOUNDS_BY_PRAYER)) {
            const h = Number((timings[name] || '').split(':')[0]);
            if (!timings[name] || !(h >= min && h <= max)) {
                throw new Error(`Implausible ${name} ${timings[name]}`);
            }
        }
        londonMemo.set(memoKey, timings);
        await StorageService.saveLondonTimetableDay(memoKey, timings);
        return timings;
    } catch (error) {
        console.warn('PrayerTimeService: London timetable unavailable, calculating on device:', error?.message);
        londonUnavailableUntil = Date.now() + RETRY_AFTER_FAILURE_MS;
        return null;
    }
};

// ─── settings ────────────────────────────────────────────────

/**
 * Resolve the settings used for a location.
 * @param {Object} [overrides] { school } — explicit school wins over storage
 */
const getCalculationSettings = async (latitude, longitude, overrides = {}) => {
    const [storedMethod, storedSchool, storedHighLat, adjustments, geo] = await Promise.all([
        StorageService.getCalculationMethod(),
        StorageService.getSchoolPreference(),
        StorageService.getHighLatitudeRule(),
        StorageService.getPrayerAdjustments(),
        getCountryInfo(latitude, longitude),
    ]);

    const countryCode = geo?.isoCountryCode || null;
    const recommendedMethodKey = recommendMethodKey(countryCode);
    const isAutoMethod = !isValidMethodKey(storedMethod);
    const methodKey = isAutoMethod ? recommendedMethodKey : storedMethod;

    const recommendedSchool = recommendSchool(countryCode);
    const explicitSchool = overrides.school === 0 || overrides.school === 1 ? overrides.school : null;
    const school = explicitSchool ?? storedSchool ?? recommendedSchool;

    const useLondonTimetable = isAutoMethod && isInLondon(latitude, longitude);

    return {
        methodKey,
        methodLabel: useLondonTimetable ? 'London Unified Prayer Timetable' : METHODS[methodKey].label,
        isAutoMethod,
        recommendedMethodKey,
        school,
        isAutoSchool: explicitSchool === null && storedSchool === null,
        recommendedSchool,
        highLatitudeRule: isValidHighLatitudeRule(storedHighLat) ? storedHighLat : 'auto',
        adjustments: adjustments || {},
        countryCode,
        city: geo?.city || 'Unknown',
        country: geo?.country || '',
        useLondonTimetable,
    };
};

// ─── core calculation ────────────────────────────────────────

/**
 * Prayer times for one day (lightweight: no hijri formatting, no caching).
 *
 * @returns {Promise<{ date, timings, instants, timezone, nextFajrAt, previousIshaAt,
 *                     methodKey, methodLabel, school, source, settings, hijri }>}
 */
const getPrayerTimesForDate = async (latitude, longitude, date = new Date(), overrides = {}) => {
    const settings = overrides.settings || await getCalculationSettings(latitude, longitude, overrides);

    if (settings.useLondonTimetable) {
        const ymd = ymdInZone(date, LONDON_TIMEZONE);
        const [y, m, d] = ymd.split('-').map(Number);
        const noon = zonedTimeToUtc(y, m, d, 12, 0, LONDON_TIMEZONE);
        const [today, yesterday, tomorrow] = await Promise.all([
            fetchLondonTimings(ymd, settings.school),
            fetchLondonTimings(ymdInZone(addDays(noon, -1), LONDON_TIMEZONE), settings.school),
            fetchLondonTimings(ymdInZone(addDays(noon, 1), LONDON_TIMEZONE), settings.school),
        ]);
        if (today) {
            const adjust = (instants) => {
                const out = {};
                for (const [name, at] of Object.entries(instants)) {
                    out[name] = addMinutes(at, Number(settings.adjustments?.[ADJUSTMENT_KEYS[name]]) || 0);
                }
                return out;
            };
            const instants = adjust(buildDayInstants(today, LONDON_TIMEZONE, noon));
            const timings = {};
            for (const name of PRAYER_ORDER) timings[name] = formatHHMM(instants[name], LONDON_TIMEZONE);
            const prevIsha = yesterday ? adjust(buildDayInstants(yesterday, LONDON_TIMEZONE, addDays(noon, -1))).Isha : null;
            const nextFajr = tomorrow ? adjust(buildDayInstants(tomorrow, LONDON_TIMEZONE, addDays(noon, 1))).Fajr : null;
            return {
                date: ymd,
                timings,
                instants,
                timezone: LONDON_TIMEZONE,
                previousIshaAt: prevIsha,
                nextFajrAt: nextFajr,
                methodKey: 'LONDON_UNIFIED',
                methodLabel: 'London Unified Prayer Timetable',
                school: settings.school,
                source: 'london',
                settings,
                hijri: getHijriDate(noon, LONDON_TIMEZONE),
            };
        }
        // fall through to on-device calculation
    }

    const timezone = getDeviceTimeZone();
    const result = calculateDayWithNeighbours({
        latitude,
        longitude,
        date,
        timezone,
        methodKey: settings.methodKey,
        school: settings.school,
        highLatitudeRule: settings.highLatitudeRule,
        adjustments: settings.adjustments,
    });

    return {
        ...result,
        timezone,
        methodLabel: METHODS[result.methodKey].label,
        school: settings.school,
        source: 'calculated',
        settings,
    };
};

/**
 * Status (current / next prayer) for a prayer-data object as stored in state
 * or cache: { timings, timezone, instants?, nextFajrAt?, previousIshaAt? }.
 *
 * Exact instants are only trusted for the location's current day; stale data
 * (e.g. app left open past midnight) is re-anchored from HH:MM to today.
 */
const getStatusForData = (prayerData, now = new Date(), { includeSunrise = false } = {}) => {
    if (!prayerData?.timings) return { current: null, next: null };
    const timezone = prayerData.timezone || getDeviceTimeZone();
    const instants = reviveInstants(prayerData.instants);
    const fresh = instants?.Dhuhr && ymdInZone(instants.Dhuhr, timezone) === ymdInZone(now, timezone);
    return getPrayerStatus({
        timings: prayerData.timings,
        timezone,
        instants: fresh ? instants : getDayInstants(prayerData, now),
        nextFajrAt: fresh ? prayerData.nextFajrAt : null,
        previousIshaAt: fresh ? prayerData.previousIshaAt : null,
        now,
        includeSunrise,
    });
};

/**
 * Absolute Dates for each prayer of `prayerData`'s day (handles Isha after midnight).
 * Stale data (from another day) is moved onto today by whole days in absolute
 * time, which stays correct across a DST change.
 */
const getDayInstants = (prayerData, now = new Date()) => {
    if (!prayerData?.timings) return {};
    const timezone = prayerData.timezone || getDeviceTimeZone();
    const instants = reviveInstants(prayerData.instants);
    if (instants?.Dhuhr) {
        if (ymdInZone(instants.Dhuhr, timezone) === ymdInZone(now, timezone)) return instants;
        return projectInstantsToDay(instants, timezone, now);
    }
    return buildDayInstants(prayerData.timings, timezone, now);
};

/**
 * Next upcoming prayer — timezone aware, Isha-after-midnight safe.
 * Kept for backward compatibility (includes Sunrise like the previous version).
 */
const calculateNextPrayer = (timings, timezone = 'UTC', baseDate = new Date(), extras = {}) => {
    const status = getPrayerStatus({ timings, timezone, now: baseDate, includeSunrise: true, ...extras });
    if (!status.next) return { name: 'Fajr', time: timings?.Fajr || '' };
    return {
        name: PRAYER_DISPLAY_NAMES[status.next.name] || status.next.name,
        time: formatHHMM(status.next.at, timezone),
        at: status.next.at,
    };
};

/**
 * Full prayer data for display (same shape as before, plus exact instants
 * and method information).
 */
const getCompletePrayerData = async (latitude, longitude, date = new Date(), school) => {
    try {
        const day = await getPrayerTimesForDate(latitude, longitude, date, { school });
        const { timezone, timings, instants, settings } = day;

        const [y, m, d] = day.date.split('-').map(Number);
        const gregorianDate = `${d} ${GREGORIAN_MONTHS[m - 1]} ${y}`;
        const hijriDate = formatHijriDate(day.hijri);

        const now = new Date();
        const isToday = ymdInZone(now, timezone) === day.date;
        const next = calculateNextPrayer(timings, timezone, now, isToday
            ? { instants, nextFajrAt: day.nextFajrAt, previousIshaAt: day.previousIshaAt }
            : {});

        const result = {
            city: settings.city,
            country: settings.country,
            countryCode: settings.countryCode,
            hijriDate,
            gregorianDate,
            date: day.date,
            timings,
            instants: toIsoMap(instants),
            nextFajrAt: day.nextFajrAt ? new Date(day.nextFajrAt).toISOString() : null,
            previousIshaAt: day.previousIshaAt ? new Date(day.previousIshaAt).toISOString() : null,
            nextPrayer: next.name,
            nextPrayerTime: formatTo12Hour(next.time),
            maghribTime: timings.Maghrib,
            timezone,
            isLondonApi: day.source === 'london',
            source: day.source,
            method: {
                key: day.methodKey,
                label: day.methodLabel,
                isAuto: settings.isAutoMethod,
            },
            school: settings.school,
            highLatitudeRule: settings.highLatitudeRule,
        };

        if (isToday) {
            await StorageService.saveDaySnapshot(result, latitude, longitude);
            await StorageService.savePrayerTimes(result, latitude, longitude);
            await StorageService.saveFullTimings(timings, day.date, timezone, {
                instants: result.instants,
                nextFajrAt: result.nextFajrAt,
                previousIshaAt: result.previousIshaAt,
                methodKey: day.methodKey,
            });
        }

        console.log('PrayerTimeService:', day.date, timezone, day.methodKey, settings.school === 1 ? 'Hanafi' : 'Standard', timings);
        return result;
    } catch (error) {
        console.error('PrayerTimeService: Error getting complete prayer data:', error);
        return null;
    }
};

// ─── Maghrib / theme helpers ─────────────────────────────────

const getMaghribTime = async (latitude, longitude) => {
    try {
        const cachedData = await StorageService.getPrayerTimes(latitude, longitude);
        if (cachedData?.maghribTime) return cachedData.maghribTime;
        if (cachedData?.maghrib) return cachedData.maghrib;
        const prayerData = await getCompletePrayerData(latitude, longitude);
        return prayerData?.maghribTime || null;
    } catch (error) {
        console.error('PrayerTimeService: Error getting Maghrib time:', error);
        return null;
    }
};

const getMaghribTimeAsDate = async (latitude, longitude) => {
    try {
        const prayerData = await getCompletePrayerData(latitude, longitude);
        if (!prayerData) return null;
        return getDayInstants(prayerData).Maghrib || null;
    } catch (error) {
        console.error('PrayerTimeService: Error getting Maghrib time as date:', error);
        return null;
    }
};

const isAfterMaghrib = async (latitude, longitude) => {
    try {
        const prayerData = await getCompletePrayerData(latitude, longitude);
        if (!prayerData) return null;
        const maghrib = getDayInstants(prayerData).Maghrib;
        if (!maghrib) return null;
        return new Date() >= maghrib;
    } catch (error) {
        console.error('PrayerTimeService: Error checking if after Maghrib:', error);
        return null;
    }
};

/** True between Maghrib and Isha (used for the evening theme). */
const isBetweenMaghribAndIsha = async (latitude, longitude) => {
    try {
        const prayerData = await getCompletePrayerData(latitude, longitude);
        if (!prayerData) return null;
        const { Maghrib, Isha } = getDayInstants(prayerData);
        if (!Maghrib || !Isha) return null;
        const now = new Date();
        return now >= Maghrib && now < Isha;
    } catch (error) {
        console.error('PrayerTimeService: Error checking if between Maghrib and Isha:', error);
        return null;
    }
};

const refreshPrayerTimes = async (latitude, longitude) => {
    try {
        return await getCompletePrayerData(latitude, longitude);
    } catch (error) {
        console.error('PrayerTimeService: Error refreshing prayer times:', error);
        return null;
    }
};

// ─── settings sync with the user's account ───────────────────

const settingsListeners = new Set();

/** Subscribe to prayer-setting changes (local edits or restored from account). */
const onSettingsChanged = (listener) => {
    settingsListeners.add(listener);
    return () => settingsListeners.delete(listener);
};

const emitSettingsChanged = () => {
    for (const listener of settingsListeners) {
        try { listener(); } catch (e) { /* ignore listener errors */ }
    }
};

const getCurrentUid = () => {
    try {
        return require('@react-native-firebase/auth').default().currentUser?.uid || null;
    } catch (e) {
        return null;
    }
};

const isDefaultPrefs = (prefs) =>
    (prefs.school !== 0 && prefs.school !== 1) &&
    (!prefs.method || prefs.method === 'auto') &&
    (!prefs.highLatitudeRule || prefs.highLatitudeRule === 'auto') &&
    Object.values(prefs.adjustments || {}).every((v) => !Number(v));

/** Validate settings read from Firestore; returns null if unusable. */
const sanitizeRemotePrefs = (remote) => {
    if (!remote || typeof remote !== 'object' || !Number.isFinite(remote.updatedAt)) return null;
    const adjustments = {};
    for (const key of Object.values(ADJUSTMENT_KEYS)) {
        const v = Math.round(Number(remote.adjustments?.[key]) || 0);
        adjustments[key] = Math.max(-60, Math.min(60, v));
    }
    return {
        school: remote.school === 0 || remote.school === 1 ? remote.school : null,
        method: isValidMethodKey(remote.method) ? remote.method : 'auto',
        highLatitudeRule: isValidHighLatitudeRule(remote.highLatitudeRule) ? remote.highLatitudeRule : 'auto',
        adjustments,
        updatedAt: remote.updatedAt,
    };
};

const pushSettingsToAccount = async (uid, updatedAt) => {
    const prefs = await StorageService.getPrayerCalculationPrefs();
    const FirebaseService = require('./FirebaseService').default;
    const saved = await FirebaseService.savePrayerCalculationSettings({ ...prefs, updatedAt });
    await StorageService.savePrayerSettingsStamp({ updatedAt, uid, synced: !!saved });
    return saved;
};

/**
 * Reconcile local prayer calculation settings with the user's account.
 * The most recent change wins; a fresh install / new phone restores the
 * account's settings. Pass the onboarding-info document if already loaded
 * (avoids an extra read).
 *
 * @returns {Promise<{ changed: boolean }>} changed = local settings were replaced
 */
const syncSettingsFromAccount = async (onboardingInfo) => {
    try {
        const uid = getCurrentUid();
        if (!uid) return { changed: false };

        let info = onboardingInfo;
        if (info === undefined) {
            try {
                info = await require('./FirebaseService').default.getOnboardingInfo();
            } catch (e) {
                return { changed: false };
            }
        }
        const remote = sanitizeRemotePrefs(info?.prayerCalculation);
        const stamp = await StorageService.getPrayerSettingsStamp();
        const localAt = stamp?.uid === uid ? (stamp.updatedAt || 0) : 0;

        if (remote && remote.updatedAt > localAt) {
            await StorageService.setPrayerCalculationPrefs(remote);
            await StorageService.savePrayerSettingsStamp({ updatedAt: remote.updatedAt, uid, synced: true });
            londonMemo.clear();
            await StorageService.invalidatePrayerCache();
            emitSettingsChanged();
            console.log('PrayerTimeService: restored prayer settings from account');
            return { changed: true };
        }

        const needsPush = !remote || localAt > remote.updatedAt || (stamp?.uid === uid && stamp.synced === false);
        if (needsPush) {
            const prefs = await StorageService.getPrayerCalculationPrefs();
            // Nothing worth saving if the user never changed anything on this device
            if (!stamp && isDefaultPrefs(prefs)) return { changed: false };
            await pushSettingsToAccount(uid, localAt || Date.now());
        }
        return { changed: false };
    } catch (e) {
        console.warn('PrayerTimeService: settings sync failed:', e?.message);
        return { changed: false };
    }
};

/**
 * Call after any setting that changes prayer times (method, school,
 * high-latitude rule, adjustments): saves it to the account, clears caches,
 * reschedules notifications and notifies listeners (e.g. the Home screen).
 */
const applySettingsChange = async () => {
    londonMemo.clear();
    londonUnavailableUntil = 0;
    await StorageService.invalidatePrayerCache();

    const uid = getCurrentUid();
    const updatedAt = Date.now();
    await StorageService.savePrayerSettingsStamp({ updatedAt, uid, synced: false });
    if (uid) {
        await pushSettingsToAccount(uid, updatedAt).catch(() => false); // retried on next sync if offline
    }

    emitSettingsChanged();
    try {
        const NotificationService = require('./NotificationService').default;
        await NotificationService.resyncPrayerNotifications();
    } catch (e) {
        console.warn('PrayerTimeService: could not reschedule notifications after settings change:', e?.message);
    }
};

/**
 * The Hijri calendar was corrected (services/hijriCorrection.js): the Hijri date
 * shown with prayer times, and Umm al-Qura's Ramadan Isha, may change. Clears the
 * saved prayer data and tells listeners (e.g. Home) to recalculate. Nothing is
 * saved to the account: the correction comes from the remote config.
 */
const refreshForCalendarChange = async () => {
    await StorageService.invalidatePrayerCache();
    emitSettingsChanged();
};

/**
 * Today's prayer data saved by the last getCompletePrayerData for this place
 * (same day, ~1 km, same DST state and phone timezone), for showing instantly
 * at launch while fresh data is calculated. Null when not valid.
 */
const getSavedDayData = (latitude, longitude) => StorageService.getDaySnapshot(latitude, longitude);

/** @deprecated network APIs are no longer used; kept so old imports don't break. */
const fetchPrayerTimes = async (latitude, longitude, date = new Date(), school) => {
    const day = await getPrayerTimesForDate(latitude, longitude, date, { school });
    return { timings: day.timings, meta: { timezone: day.timezone, method: { name: day.methodLabel } } };
};

const PrayerTimeService = {
    // data
    getCompletePrayerData,
    getPrayerTimesForDate,
    refreshPrayerTimes,
    fetchPrayerTimes,
    // settings
    getCalculationSettings,
    applySettingsChange,
    refreshForCalendarChange,
    syncSettingsFromAccount,
    onSettingsChanged,
    listMethods,
    HIGH_LATITUDE_RULES,
    // status helpers
    calculateNextPrayer,
    getStatusForData,
    getSavedDayData,
    getDayInstants,
    getMaghribTime,
    getMaghribTimeAsDate,
    isAfterMaghrib,
    isBetweenMaghribAndIsha,
    // time helpers
    isInLondon,
    parseTimeToDate,
    parseTimeToDateWithTimezone,
    estimateTimezoneFromCoordinates,
    formatTo12Hour,
    formatHHMM,
    getZonedParts,
    getDeviceTimeZone,
    PRAYER_ORDER,
    PRAYER_DISPLAY_NAMES,
};

export default PrayerTimeService;
