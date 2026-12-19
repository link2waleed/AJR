/**
 * What the app shows for the Islamic calendar on a given day (offline, Umm al-Qura
 * via services/prayer/hijri.js). Plain functions, no React: tested in
 * scripts/verify-seasons.mjs.
 *
 *  - Ramadan banner every day of Ramadan; "Eid Mubarak" on 1–3 Shawwal (Eid al-Fitr)
 *    and 10–12 Dhul Hijjah (Eid al-Adha).
 *  - White Days reminder at 7 pm on the 12th.
 *  - Pop-ups: Ramadan welcome on 1 Ramadan, "The Last Ten Nights" on 19 Ramadan,
 *    White Days the day before 13 (i.e. on the 12th) of each month.
 *  - White Days (13, 14, 15) are not announced in Ramadan (everyone is fasting) or in
 *    Dhul Hijjah (the 13th is a day of Tashreeq, when fasting isn't allowed).
 *  - Ramadan journal prompt for the day.
 *
 * hijriOffset (days, e.g. -1 or +1) lets a region that starts the month a day apart
 * from Umm al-Qura be matched later without changing this file.
 */
import { getHijriDate } from './prayer/hijri.js';
import ramadanPrompts from '../data/ramadanJournalPrompts.json';
import ramadanChallenges from '../data/ramadanChallenges.json';

export const RAMADAN = 9;
export const SHAWWAL = 10;
export const DHUL_HIJJAH = 12;
export const WHITE_DAYS = [13, 14, 15];
const WHITE_DAYS_SKIPPED_MONTHS = [RAMADAN, DHUL_HIJJAH];
/** Local time of the White Days notification on the evening before (the 12th): 7 pm, before the 8 pm ring reminder. */
export const WHITE_DAYS_REMINDER_HOUR = 19;

const addDays = (date, days) => {
    const d = new Date(date.getTime());
    d.setDate(d.getDate() + days);
    return d;
};

/** Hijri date of the civil day `date`, shifted by hijriOffset days if a region needs it. */
export const hijriFor = (date = new Date(), { timeZone, hijriOffset = 0 } = {}) =>
    getHijriDate(hijriOffset ? addDays(date, hijriOffset) : date, timeZone);

/**
 * @returns {{ id: 'ramadan'|'eid-fitr'|'eid-adha'|null, ramadanDay: number|null, hijri: object }}
 */
export const getSeason = (date = new Date(), options = {}) => {
    const hijri = hijriFor(date, options);
    if (hijri.month === RAMADAN) return { id: 'ramadan', ramadanDay: hijri.day, hijri };
    if (hijri.month === SHAWWAL && hijri.day <= 3) return { id: 'eid-fitr', ramadanDay: null, hijri };
    if (hijri.month === DHUL_HIJJAH && hijri.day >= 10 && hijri.day <= 12) return { id: 'eid-adha', ramadanDay: null, hijri };
    return { id: null, ramadanDay: null, hijri };
};

/** Banner for the Home dashboard, or null. */
export const getBanner = (date = new Date(), options = {}) => {
    const season = getSeason(date, options);
    if (season.id === 'ramadan') return { id: 'ramadan', title: 'Ramadan Mubarak' };
    if (season.id === 'eid-fitr' || season.id === 'eid-adha') return { id: season.id, title: 'Eid Mubarak' };
    return null;
};

/** Today is the 12th of a month whose White Days are announced. */
export const isWhiteDaysEve = (hijri) => hijri.day === WHITE_DAYS[0] - 1 && !WHITE_DAYS_SKIPPED_MONTHS.includes(hijri.month);

/**
 * The pop-up due today (at most one), with a key that is the same all day so it is
 * shown once: { id, key } or null.
 */
export const getPopup = (date = new Date(), options = {}) => {
    const season = getSeason(date, options);
    const { hijri } = season;
    const key = (id) => `${id}:${hijri.year}-${hijri.month}`;
    if (season.id === 'ramadan' && season.ramadanDay === 1) return { id: 'ramadan-welcome', key: key('ramadan-welcome') };
    if (season.id === 'ramadan' && season.ramadanDay === 19) return { id: 'last-ten-nights', key: key('last-ten-nights') };
    if (isWhiteDaysEve(hijri)) {
        // The three fasts start tomorrow (the 13th)
        const startsOn = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12);
        return { id: 'white-days', key: key('white-days'), monthName: hijri.monthName, startsOn };
    }
    return null;
};

/** The Ramadan journal prompt for today ({ day, title, prompt }), or null outside Ramadan. */
export const getRamadanPrompt = (date = new Date(), options = {}) => {
    const season = getSeason(date, options);
    if (season.id !== 'ramadan') return null;
    return ramadanPrompts[Math.min(season.ramadanDay, ramadanPrompts.length) - 1] || null;
};

/**
 * The Daily Ramadan Challenge for today ({ day, title, action, key }), or null outside
 * Ramadan. key ("1448-05") identifies the day across every Circle.
 */
export const getRamadanChallenge = (date = new Date(), options = {}) => {
    const season = getSeason(date, options);
    if (season.id !== 'ramadan') return null;
    const challenge = ramadanChallenges[Math.min(season.ramadanDay, ramadanChallenges.length) - 1];
    if (!challenge) return null;
    return { ...challenge, key: `${season.hijri.year}-${String(season.ramadanDay).padStart(2, '0')}` };
};

/** The prompt for the Du'a list the "Last Ten Nights" pop-up opens. */
export const DUA_LIST_PROMPT = ramadanPrompts.find((p) => /Du.a List/.test(p.title)) || ramadanPrompts[17];

/**
 * The next White Days reminders from `from`: Date objects at WHITE_DAYS_REMINDER_HOUR on
 * the evening before the 13th, skipping Ramadan and Dhul Hijjah. Looks `days` ahead.
 */
export const upcomingWhiteDaysReminders = (from = new Date(), { days = 90, ...options } = {}) => {
    const out = [];
    const start = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 12);
    for (let i = 0; i <= days; i++) {
        const day = addDays(start, i);
        const hijri = hijriFor(day, options);
        if (!isWhiteDaysEve(hijri)) continue;
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), WHITE_DAYS_REMINDER_HOUR, 0, 0);
        if (at > from) out.push({ at, hijri });
    }
    return out;
};
