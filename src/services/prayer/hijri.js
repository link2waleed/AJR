/**
 * Offline Hijri date.
 *
 * Uses the Umm al-Qura calendar via Intl when the JS engine supports it,
 * otherwise the tabular (Kuwaiti) Islamic calendar, which is within a day
 * of Umm al-Qura. Local moon-sighting announcements can still differ by a
 * day; users in such regions rely on the official announcement.
 */

import { getZonedParts } from './time.js';

export const HIJRI_MONTHS = [
    'Muharram',
    'Safar',
    "Rabi' al-Awwal",
    "Rabi' al-Thani",
    'Jumada al-Ula',
    'Jumada al-Akhirah',
    'Rajab',
    "Sha'ban",
    'Ramadan',
    'Shawwal',
    "Dhu al-Qi'dah",
    'Dhu al-Hijjah',
];

let intlSupport = null; // null = untested, false = unsupported, Intl.DateTimeFormat otherwise

const getIntlFormatter = () => {
    if (intlSupport !== null) return intlSupport;
    intlSupport = false;
    try {
        const fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
            timeZone: 'UTC',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
        });
        const cal = fmt.resolvedOptions().calendar || '';
        // Sanity check against a known date: 2026-02-18 is 1 Ramadan 1447 (Umm al-Qura)
        const parts = fmt.formatToParts(new Date(Date.UTC(2026, 1, 18, 12)));
        const get = (t) => parseInt((parts.find((p) => p.type === t) || {}).value, 10);
        if (cal.startsWith('islamic') && get('month') === 9 && get('day') === 1 && String(get('year')).startsWith('1447')) {
            intlSupport = fmt;
        }
    } catch (e) {
        intlSupport = false;
    }
    return intlSupport;
};

// ─── Tabular Islamic calendar (civil epoch, Kuwaiti algorithm) ───
const gregorianToJdn = (y, m, d) => {
    const a = Math.floor((14 - m) / 12);
    const yy = y + 4800 - a;
    const mm = m + 12 * a - 3;
    return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
};

const ISLAMIC_EPOCH_JDN = 1948440; // 1 Muharram 1 AH (civil)

const hijriToJdn = (y, m, d) =>
    d + Math.ceil(29.5 * (m - 1)) + (y - 1) * 354 + Math.floor((3 + 11 * y) / 30) + ISLAMIC_EPOCH_JDN - 1;

const jdnToHijri = (jdn) => {
    const year = Math.floor((30 * (jdn - ISLAMIC_EPOCH_JDN) + 10646) / 10631);
    const month = Math.min(12, Math.ceil((jdn - (29 + hijriToJdn(year, 1, 1))) / 29.5) + 1);
    const day = jdn - hijriToJdn(year, month, 1) + 1;
    return { year, month, day };
};

/**
 * Hijri date for the civil day of `date` in `timeZone`.
 * @returns {{ day:number, month:number, year:number, monthName:string, source:string }}
 */
export const getHijriDate = (date = new Date(), timeZone) => {
    const p = getZonedParts(date, timeZone);
    const fmt = getIntlFormatter();
    if (fmt) {
        try {
            const parts = fmt.formatToParts(new Date(Date.UTC(p.year, p.month - 1, p.day, 12)));
            const get = (t) => parseInt((parts.find((x) => x.type === t) || {}).value, 10);
            const day = get('day');
            const month = get('month');
            const year = get('year');
            if (day && month && year) {
                return { day, month, year, monthName: HIJRI_MONTHS[month - 1], source: 'umalqura' };
            }
        } catch (e) { /* fall through */ }
    }
    const h = jdnToHijri(gregorianToJdn(p.year, p.month, p.day));
    return { ...h, monthName: HIJRI_MONTHS[h.month - 1], source: 'tabular' };
};

export const formatHijriDate = (h) => (h ? `${h.day} ${h.monthName} ${h.year}` : '');
