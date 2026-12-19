#!/usr/bin/env node
/**
 * Hadith of the Day checks:  npm run verify:hadiths
 *
 * The bundled collection (src/data/hadiths.json) and the daily pick in
 * src/services/hadithOfTheDay.js.
 */
import { readFileSync } from 'node:fs';
import { getHadithOfTheDay } from '../src/services/hadithOfTheDay.js';

let failures = 0;
let checks = 0;
const ok = (cond, msg) => {
    checks++;
    console.log(`${cond ? '✓' : '✗'} ${msg}`);
    if (!cond) failures++;
};

const data = JSON.parse(readFileSync(new URL('../src/data/hadiths.json', import.meta.url), 'utf8'));
const all = [...data.general, ...data.ramadan];

ok(data.general.length >= 365, `at least a year of general hadiths (${data.general.length})`);
ok(data.ramadan.length >= 30, `at least one per day of Ramadan (${data.ramadan.length})`);
ok(all.every((h) => h.id && h.source && h.translation && h.arabic), 'every hadith has id, source, English and Arabic');
ok(new Set(all.map((h) => h.id)).size === all.length, 'ids are unique (saving a hadith to favourites uses the id)');
ok(all.every((h) => /^Sahih al-Bukhari \d+$|^Sahih Muslim \d+[a-z]?$/.test(h.source)), 'every hadith is from Sahih al-Bukhari or Sahih Muslim, with its sunnah.com number (Muslim: with the narration letter, e.g. 1080c)');
// One narration per hadith number, so the same hadith never shows up twice in other words
const baseNumber = (h) => h.source.replace(/[a-z]$/, '');
ok(new Set(all.map(baseNumber)).size === all.length, 'each hadith number appears once (no repeats in other wording)');
ok(!all.some((h) => /\b(Measenger|Huraim|Haraira|penitant|repotted|decions|explation|Exated|AbduUah|Kbudri|wno|thein)\b|[a-z]- [a-z]/.test(h.translation)), 'no known spelling mistakes from the source translation');
ok(!all.some((h) => /jihad|similar|same as|another chain/i.test(h.translation)), 'no filtered topics and no "same hadith via another chain" entries');
ok(!data.general.some((h) => /\b(die|dies|died|dying|death|dead)\b|plague|martyr/i.test(h.translation)), 'no hadiths about death or illness on the daily card');
const plainArabic = (t) => t.replace(/[\u064B-\u0652\u0670\u0640]/g, '');
const withChain = all.filter((h) => /(^|\s)(حدثنا|حدثني|أخبرنا|أخبرني|اخبرنا|اخبرني)\s/.test(plainArabic(h.arabic)));
ok(withChain.length === 0, `the Arabic is the Prophet's words, not the chain of narrators ("haddathana…")${withChain.length ? `: ${withChain.slice(0, 5).map((h) => h.source).join(', ')}` : ''}`);

// Ramadan 1448 AH = 8 Feb – 8 Mar 2027 (Umm al-Qura, 29 days)
const at = (y, m, d, hh = 9) => new Date(y, m - 1, d, hh);
const ramadanDays = [];
for (let d = 0; d < 29; d++) ramadanDays.push(getHadithOfTheDay(at(2027, 2, 8 + d)));
ok(ramadanDays.every((h) => h?.isRamadan), 'during Ramadan the Ramadan set is shown');
ok(new Set(ramadanDays.map((h) => h.id)).size === ramadanDays.length, 'a different Ramadan hadith every day of Ramadan');

const morning = getHadithOfTheDay(at(2026, 12, 13, 1));
const evening = getHadithOfTheDay(at(2026, 12, 13, 23));
ok(morning.id === evening.id && !morning.isRamadan, 'the same hadith all day (outside Ramadan: general set)');
const year = [];
for (let d = 0; d < 365; d++) year.push(getHadithOfTheDay(new Date(2026, 3, 1 + d, 12)).id);
const generalDays = year.filter((id) => data.general.some((h) => h.id === id));
ok(new Set(generalDays).size === generalDays.length, 'no general hadith repeats within a year');

console.log(failures ? `\n${failures} of ${checks} hadith check(s) FAILED\n` : `\nAll ${checks} hadith checks passed\n`);
process.exit(failures ? 1 : 0);
