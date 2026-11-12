/**
 * On-device prayer time calculation (no network).
 *
 * Wraps adhan-js (https://github.com/batoulapps/adhan-js) with:
 *   - a regional calculation method (see methods.js)
 *   - an explicit high-latitude rule and polar-circle resolution
 *   - Umm al-Qura's Ramadan Isha (+30 min)
 *   - user per-prayer adjustments applied to exact instants (no HH:MM wrap bugs)
 *
 * Pure JS, verified in Node by scripts/prayer-times/verify.mjs.
 */

import { Coordinates, PrayerTimes, Madhab, HighLatitudeRule, PolarCircleResolution } from 'adhan';
import { METHODS, DEFAULT_METHOD_KEY, isValidMethodKey } from './methods.js';
import { getHijriDate } from './hijri.js';
import { PRAYER_ORDER, getZonedParts, formatHHMM, addDays, zonedTimeToUtc } from './time.js';

const ADJUSTMENT_KEYS = { Fajr: 'fajr', Sunrise: 'sunrise', Dhuhr: 'dhuhr', Asr: 'asr', Maghrib: 'maghrib', Isha: 'isha' };
const MAX_ADJUSTMENT_MINUTES = 120;

const clampAdjustment = (v) => {
    const n = Math.round(Number(v) || 0);
    return Math.max(-MAX_ADJUSTMENT_MINUTES, Math.min(MAX_ADJUSTMENT_MINUTES, n));
};

/**
 * Build adhan parameters for a given day.
 */
export const buildParameters = ({ methodKey, school = 0, highLatitudeRule = 'auto', latitude, longitude, hijriMonth }) => {
    const key = isValidMethodKey(methodKey) ? methodKey : DEFAULT_METHOD_KEY;
    const def = METHODS[key];
    const params = def.build();

    params.madhab = school === 1 ? Madhab.Hanafi : Madhab.Shafi;

    params.highLatitudeRule =
        !highLatitudeRule || highLatitudeRule === 'auto'
            ? HighLatitudeRule.recommended(new Coordinates(latitude, longitude))
            : highLatitudeRule;

    // Above the polar circles the sun may not rise or set at all; use the
    // times of the nearest latitude where it does (65°) instead of failing.
    params.polarCircleResolution = PolarCircleResolution.AqrabBalad;

    if (def.ramadanIshaInterval && hijriMonth === 9 && params.ishaInterval > 0) {
        params.ishaInterval = def.ramadanIshaInterval;
    }
    return { params, methodKey: key };
};

/**
 * Calculate prayer times for one civil day at a location.
 *
 * @param {Object} o
 * @param {number} o.latitude
 * @param {number} o.longitude
 * @param {Date}   [o.date=new Date()]  any instant on the wanted day (as seen in `timezone`)
 * @param {string} o.timezone           IANA timezone used to pick the day and format HH:MM
 * @param {string} [o.methodKey]
 * @param {number} [o.school=0]         0 = Standard, 1 = Hanafi
 * @param {string} [o.highLatitudeRule='auto']
 * @param {Object} [o.adjustments]      { fajr: +2, isha: -1, ... } minutes
 * @returns {{ date: string, timings: Object, instants: Object, methodKey: string, highLatitudeRule: string, hijri: Object }}
 */
export const calculateDay = ({
    latitude,
    longitude,
    date = new Date(),
    timezone,
    methodKey,
    school = 0,
    highLatitudeRule = 'auto',
    adjustments = {},
}) => {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        throw new Error(`Invalid coordinates: ${latitude}, ${longitude}`);
    }
    const p = getZonedParts(date, timezone);
    const hijri = getHijriDate(date, timezone);

    const { params, methodKey: usedKey } = buildParameters({
        methodKey,
        school,
        highLatitudeRule,
        latitude,
        longitude,
        hijriMonth: hijri.month,
    });

    for (const key of Object.values(ADJUSTMENT_KEYS)) {
        params.adjustments[key] = clampAdjustment(adjustments?.[key]);
    }

    // adhan reads only the Y/M/D components (via getFullYear etc.), so build a
    // local Date at noon with those components; noon avoids DST-midnight gaps.
    const coordinates = new Coordinates(latitude, longitude);
    const wantedKey = p.year * 10000 + p.month * 100 + p.day;
    const dayKey = (d) => {
        const z = getZonedParts(d, timezone);
        return z.year * 10000 + z.month * 100 + z.day;
    };
    let pt = new PrayerTimes(coordinates, new Date(p.year, p.month - 1, p.day, 12, 0, 0), params);
    // Near the date line a timezone can be ~a day away from solar time
    // (e.g. Kiritimati is UTC+14 at 157°W). adhan then returns the instants of
    // the neighbouring local day, so shift the input day until Dhuhr falls on
    // the wanted local date.
    const shiftKey = dayKey(pt.dhuhr);
    if (shiftKey !== wantedKey) {
        const shift = shiftKey > wantedKey ? -1 : 1;
        pt = new PrayerTimes(coordinates, new Date(p.year, p.month - 1, p.day + shift, 12, 0, 0), params);
    }

    // adhan rounds seconds but can leave sub-second residue (night-fraction
    // rules); snap to whole minutes so instants equal the displayed HH:MM.
    const snap = (d) => new Date(Math.round(d.getTime() / 60000) * 60000);
    const instants = {
        Fajr: snap(pt.fajr),
        Sunrise: snap(pt.sunrise),
        Dhuhr: snap(pt.dhuhr),
        Asr: snap(pt.asr),
        Maghrib: snap(pt.maghrib),
        Isha: snap(pt.isha),
    };

    const timings = {};
    for (const name of PRAYER_ORDER) {
        const d = instants[name];
        if (!d || isNaN(d.getTime())) {
            throw new Error(`Could not calculate ${name} for ${latitude},${longitude} on ${p.year}-${p.month}-${p.day}`);
        }
        timings[name] = formatHHMM(d, timezone);
    }

    const pad = (n) => String(n).padStart(2, '0');
    return {
        date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
        timings,
        instants,
        methodKey: usedKey,
        highLatitudeRule: params.highLatitudeRule,
        hijri,
    };
};

/**
 * Today's times plus the neighbouring Isha/Fajr needed to answer
 * "what is next?" correctly across midnight.
 */
export const calculateDayWithNeighbours = (opts) => {
    const today = calculateDay(opts);
    // Step from local noon so ±24h always lands on the neighbouring civil day,
    // even across 23h/25h DST days.
    const p = getZonedParts(opts.date || new Date(), opts.timezone);
    const base = zonedTimeToUtc(p.year, p.month, p.day, 12, 0, opts.timezone);
    let previousIshaAt = null;
    let nextFajrAt = null;
    try {
        previousIshaAt = calculateDay({ ...opts, date: addDays(base, -1) }).instants.Isha;
    } catch (e) { /* optional */ }
    try {
        nextFajrAt = calculateDay({ ...opts, date: addDays(base, 1) }).instants.Fajr;
    } catch (e) { /* optional */ }
    return { ...today, previousIshaAt, nextFajrAt };
};
