/**
 * Search for the Quran screen: find a surah by name (any common spelling), meaning,
 * number or Arabic name; find a juz by number or a surah it covers.
 * Plain functions, no React: tested in scripts/verify-quran-search.mjs.
 */
import { SURAHS } from '../data/surahData.js';

// Latin names: "Al-Faatiha", "Al-Fatihah", "fatiha" and "al fatiha" all become "fatiha"
const ARTICLE = /^(adh|ash|aal|al|an|ar|as|at|ad|az)(?=[a-z]{3,})/;
export const normalizeLatin = (text) => String(text || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')       // accents
    .replace(/['’`ʿʾ\-\s.]/g, '')                             // hyphens, apostrophes, spaces
    .replace(/[^a-z0-9]/g, '')
    .replace(ARTICLE, '')
    .replace(/aa+/g, 'a').replace(/ee+/g, 'i').replace(/ii+/g, 'i').replace(/oo+/g, 'u').replace(/uu+/g, 'u')
    .replace(/ou/g, 'u')
    .replace(/h$/, '')                                         // "Fatihah" / "Fatiha"
    .replace(/(.)\1+/g, '$1');                                 // doubled letters: "Naas" / "Nas", "Muzzammil" / "Muzamil"

// Arabic: no vowel marks, one kind of alef/yaa/taa marbuta, without "سورة"
export const normalizeArabic = (text) => String(text || '')
    .replace(/[ً-ٰٟۖ-ۭـ]/g, '')
    .replace(/[إأآٱا]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/^\s*سوره\s+/, '')
    .replace(/\s+/g, '')
    .replace(/^ال/, '');

const isArabic = (q) => /[؀-ۿ]/.test(q);

/** Every way a surah might be typed, for matching. */
const surahKeys = (s) => {
    const local = SURAHS[(s.number || 0) - 1];
    return {
        names: [s.englishName, local?.name].filter(Boolean).map(normalizeLatin),
        meanings: [s.englishNameTranslation, local?.translation].filter(Boolean).map((t) => t.toLowerCase()),
        arabic: [s.name, local?.arabic].filter(Boolean).map(normalizeArabic),
    };
};

/**
 * Surahs matching `query`, best first. `surahs` has the alquran.cloud shape
 * ({ number, englishName, name, englishNameTranslation, numberOfAyahs }).
 * An empty query returns the list unchanged.
 */
export const searchSurahs = (surahs, query) => {
    const raw = String(query || '').trim();
    if (!raw) return surahs;
    if (/^\d+$/.test(raw)) {
        // A number: that surah first, then others starting with those digits
        return surahs
            .filter((s) => String(s.number).startsWith(raw))
            .sort((a, b) => (String(a.number) === raw ? -1 : String(b.number) === raw ? 1 : a.number - b.number));
    }
    const arabic = isArabic(raw);
    const q = arabic ? normalizeArabic(raw) : normalizeLatin(raw);
    const words = raw.toLowerCase().split(/\s+/).filter(Boolean);
    if (!q) return [];
    const scored = [];
    for (const s of surahs) {
        const k = surahKeys(s);
        let score = null;
        if (arabic) {
            if (k.arabic.some((a) => a === q)) score = 0;
            else if (k.arabic.some((a) => a.startsWith(q))) score = 1;
            else if (k.arabic.some((a) => a.includes(q))) score = 2;
        } else {
            if (k.names.some((n) => n === q)) score = 0;
            else if (k.names.some((n) => n.startsWith(q))) score = 1;
            else if (k.names.some((n) => n.includes(q))) score = 2;
            else if (k.meanings.some((m) => words.every((w) => m.includes(w)))) score = 3;
        }
        if (score !== null) scored.push([score, s]);
    }
    return scored.sort((a, b) => a[0] - b[0] || a[1].number - b[1].number).map(([, s]) => s);
};

/** Juzs matching `query`: by number, or by a surah named in its range ("baqara" finds juz 1–3). */
export const searchJuzs = (juzs, query) => {
    const raw = String(query || '').trim();
    if (!raw) return juzs;
    if (/^\d+$/.test(raw)) return juzs.filter((j) => String(j.number).startsWith(raw));
    const q = normalizeLatin(raw);
    if (!q) return [];
    return juzs.filter((j) => String(j.range || '')
        .split(/\s+-\s+/)
        .map((part) => normalizeLatin(part.replace(/\s*\(.*\)\s*$/, '')))
        .some((name) => name.includes(q)));
};
