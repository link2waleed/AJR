/**
 * Timezone-safe date helpers for prayer times.
 *
 * Pure JS (no React Native imports) so it can be verified in Node by
 * scripts/prayer-times/verify.mjs. Relies only on Intl.DateTimeFormat with
 * the `timeZone` option, which Hermes supports on iOS and Android.
 */

export const PRAYER_ORDER = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const formatterCache = new Map();
const getFormatter = (timeZone) => {
    const key = timeZone || '__device__';
    let fmt = formatterCache.get(key);
    if (!fmt) {
        fmt = new Intl.DateTimeFormat('en-US', {
            timeZone: timeZone || undefined,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23',
        });
        formatterCache.set(key, fmt);
    }
    return fmt;
};

/** IANA timezone of the device, e.g. "Europe/London". Falls back to "UTC". */
export const getDeviceTimeZone = () => {
    try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (tz) return tz;
    } catch (e) { /* ignore */ }
    return 'UTC';
};

/** True if Intl accepts this IANA timezone name. */
export const isValidTimeZone = (timeZone) => {
    if (!timeZone) return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
        return true;
    } catch (e) {
        return false;
    }
};

/** Wall-clock components of `date` in `timeZone`. Month is 1-12. */
export const getZonedParts = (date, timeZone) => {
    const parts = getFormatter(timeZone).formatToParts(date);
    const get = (type) => parseInt(parts.find((p) => p.type === type).value, 10);
    let hour = get('hour');
    if (hour === 24) hour = 0; // some engines emit 24 for midnight
    return {
        year: get('year'),
        month: get('month'),
        day: get('day'),
        hour,
        minute: get('minute'),
        second: get('second'),
    };
};

const pad2 = (n) => n.toString().padStart(2, '0');

/** "YYYY-MM-DD" of `date` as seen in `timeZone`. */
export const ymdInZone = (date, timeZone) => {
    const p = getZonedParts(date, timeZone);
    return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
};

/** "HH:MM" (24h) of `date` as seen in `timeZone`. */
export const formatHHMM = (date, timeZone) => {
    if (!date || isNaN(date.getTime())) return '';
    const p = getZonedParts(date, timeZone);
    return `${pad2(p.hour)}:${pad2(p.minute)}`;
};

/** UTC offset (ms) of `timeZone` at the instant `date`. */
export const getOffsetMs = (date, timeZone) => {
    const p = getZonedParts(date, timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return asUtc - Math.floor(date.getTime() / 1000) * 1000;
};

/**
 * Convert a wall-clock time in `timeZone` to an absolute Date.
 *
 * The offset is evaluated at the target instant itself (two passes), so the
 * result is correct on DST-transition days even when the reference time and
 * the prayer time fall on different sides of the clock change.
 */
export const zonedTimeToUtc = (year, month, day, hour, minute, timeZone) => {
    const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
    let offset = getOffsetMs(new Date(guess), timeZone);
    let result = guess - offset;
    const offset2 = getOffsetMs(new Date(result), timeZone);
    if (offset2 !== offset) {
        result = guess - offset2;
    }
    return new Date(result);
};

/** Parse "HH:MM" (optionally followed by text like " (BST)") into [h, m]. */
export const parseHHMM = (timeString) => {
    if (!timeString || typeof timeString !== 'string') return null;
    const clean = timeString.trim().split(' ')[0];
    const [h, m] = clean.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return [h, m];
};

/**
 * "HH:MM" on the calendar day of `baseDate` (as seen in `timeZone`) → Date.
 */
export const parseTimeInZone = (timeString, timeZone, baseDate = new Date()) => {
    const hm = parseHHMM(timeString);
    if (!hm) return null;
    const p = getZonedParts(baseDate, timeZone);
    return zonedTimeToUtc(p.year, p.month, p.day, hm[0], hm[1], timeZone);
};

/**
 * Turn a day's "HH:MM" timings into absolute Dates, in prayer order.
 *
 * Handles prayers that cross midnight: in high-latitude summers Isha can be
 * "00:40", which belongs to the *next* calendar day, not the morning of the
 * same day. Each prayer must be later than the previous one; if a time goes
 * backwards it is moved forward one day.
 *
 * @returns {Object} e.g. { Fajr: Date, Sunrise: Date, ..., Isha: Date }
 */
export const buildDayInstants = (timings, timeZone, baseDate = new Date()) => {
    const result = {};
    if (!timings) return result;
    const p = getZonedParts(baseDate, timeZone);
    let previous = null;
    for (const name of PRAYER_ORDER) {
        const hm = parseHHMM(timings[name]);
        if (!hm) continue;
        let instant = zonedTimeToUtc(p.year, p.month, p.day, hm[0], hm[1], timeZone);
        while (previous && instant <= previous) {
            instant = new Date(instant.getTime() + DAY_MS);
        }
        result[name] = instant;
        previous = instant;
    }
    return result;
};

/**
 * Move a day's exact instants onto the calendar day of `targetDate` (in
 * `timeZone`) by whole 24h steps.
 *
 * Used when only an older day's times are available. Solar times drift only
 * ~1-2 min/day in absolute (UTC) time, while their wall-clock labels jump by
 * an hour at a DST change — so shifting instants is DST-safe, whereas
 * re-applying yesterday's "05:30" to today is wrong by the DST offset.
 */
export const projectInstantsToDay = (instants, timeZone, targetDate) => {
    const src = reviveInstants(instants);
    if (!src?.Dhuhr) return null;
    const toDayNumber = (d) => {
        const p = getZonedParts(d, timeZone);
        return Date.UTC(p.year, p.month - 1, p.day) / DAY_MS;
    };
    const days = Math.round(toDayNumber(targetDate) - toDayNumber(src.Dhuhr));
    const out = {};
    for (const name of PRAYER_ORDER) {
        if (src[name]) out[name] = new Date(src[name].getTime() + days * DAY_MS);
    }
    return out;
};

/** Revive { Fajr: "2026-...Z" } (or Dates) into { Fajr: Date }. */
export const reviveInstants = (instants) => {
    if (!instants) return null;
    const out = {};
    for (const name of PRAYER_ORDER) {
        const v = instants[name];
        if (!v) continue;
        const d = v instanceof Date ? v : new Date(v);
        if (!isNaN(d.getTime())) out[name] = d;
    }
    return Object.keys(out).length ? out : null;
};

/**
 * Work out which prayer is current and which is next.
 *
 * @param {Object} opts
 * @param {Object} opts.timings      { Fajr: "05:12", ... } for the location's current day
 * @param {string} opts.timezone     IANA timezone the timings are expressed in
 * @param {Object} [opts.instants]   exact instants (preferred when available)
 * @param {Date|string} [opts.nextFajrAt]     exact time of tomorrow's Fajr, if known
 * @param {Date|string} [opts.previousIshaAt] exact time of yesterday's Isha, if known
 * @param {Date}   [opts.now]
 * @param {boolean} [opts.includeSunrise=false] treat Sunrise as an entry in the sequence
 * @returns {{ current: ?{name, at}, next: ?{name, at, isTomorrow} }}
 */
export const getPrayerStatus = ({
    timings,
    timezone,
    instants,
    nextFajrAt,
    previousIshaAt,
    now = new Date(),
    includeSunrise = false,
}) => {
    const day = reviveInstants(instants) || buildDayInstants(timings, timezone, now);
    const order = PRAYER_ORDER.filter((n) => includeSunrise || n !== 'Sunrise');
    const seq = order.filter((n) => day[n]).map((name) => ({ name, at: day[name] }));
    if (!seq.length) return { current: null, next: null };

    // Yesterday's Isha matters when it was after midnight and has not started yet
    // (e.g. 00:15 local time, Isha at 00:40 in a northern summer).
    let prevIsha = previousIshaAt ? new Date(previousIshaAt) : null;
    if (!prevIsha && day.Isha) prevIsha = new Date(day.Isha.getTime() - DAY_MS);

    let tomorrowFajr = nextFajrAt ? new Date(nextFajrAt) : null;
    if (!tomorrowFajr && day.Fajr) tomorrowFajr = new Date(day.Fajr.getTime() + DAY_MS);

    const first = seq[0];
    if (now < first.at) {
        if (prevIsha && now < prevIsha) {
            return {
                current: { name: 'Maghrib', at: null },
                next: { name: 'Isha', at: prevIsha, isTomorrow: false },
            };
        }
        return {
            current: prevIsha ? { name: 'Isha', at: prevIsha } : null,
            next: { name: first.name, at: first.at, isTomorrow: false },
        };
    }

    for (let i = 0; i < seq.length; i++) {
        const entry = seq[i];
        const following = seq[i + 1];
        if (!following || now < following.at) {
            return {
                current: { name: entry.name, at: entry.at },
                next: following
                    ? { name: following.name, at: following.at, isTomorrow: false }
                    : (tomorrowFajr ? { name: 'Fajr', at: tomorrowFajr, isTomorrow: true } : null),
            };
        }
    }
    return { current: null, next: null };
};

export const addMinutes = (date, minutes) => new Date(date.getTime() + minutes * MINUTE_MS);
export const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS);
