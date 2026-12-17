/**
 * Hadith of the Day: one hadith per local calendar day from the bundled
 * collection (src/data/hadiths.json, built by scripts/build-hadiths.mjs).
 *
 * During Ramadan (Hijri month 9) the Ramadan set is used, one per day of the
 * month, moving on each year; otherwise the general set, in order, one a day.
 */
import hadiths from '../data/hadiths.json';
import { getHijriDate } from './prayer/hijri';

const RAMADAN_MONTH = 9;

const localDayNumber = (date) => Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);

export const isRamadan = (date = new Date()) => getHijriDate(date).month === RAMADAN_MONTH;

/** @returns {{ id, source, translation, arabic, isRamadan } | null} */
export const getHadithOfTheDay = (date = new Date(), data = hadiths) => {
    const general = (data?.general || []).filter((h) => h?.translation && h?.arabic);
    const ramadan = (data?.ramadan || []).filter((h) => h?.translation && h?.arabic);
    const hijri = getHijriDate(date);

    if (hijri.month === RAMADAN_MONTH && ramadan.length) {
        const index = ((hijri.year * 30) + (hijri.day - 1)) % ramadan.length;
        return { ...ramadan[index], isRamadan: true };
    }
    if (!general.length) return null;
    return { ...general[localDayNumber(date) % general.length], isRamadan: false };
};

export default getHadithOfTheDay;
