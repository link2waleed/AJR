#!/usr/bin/env node
/**
 * Quran screen search checks:  npm run verify:quran-search
 *
 * Runs src/services/quranSearch.js on the real surah list from api.alquran.cloud
 * (scripts/fixtures/alquran-surahs.json, the list the Quran screen shows).
 */
import { readFileSync } from 'node:fs';

const { searchSurahs, searchJuzs } = await import('../src/services/quranSearch.js');
const { JUZS } = await import('../src/data/juzData.js');
const SURAHS = JSON.parse(readFileSync(new URL('./fixtures/alquran-surahs.json', import.meta.url), 'utf8'));

let failures = 0;
let checks = 0;
const ok = (cond, msg) => {
    checks++;
    console.log(`${cond ? '✓' : '✗'} ${msg}`);
    if (!cond) failures++;
};
const first = (q) => searchSurahs(SURAHS, q)[0]?.number;
const numbers = (q) => searchSurahs(SURAHS, q).map((s) => s.number);

console.log('\nBy name, however it is spelled\n');
for (const [q, n] of [
    ['fatiha', 1], ['Al-Fatihah', 1], ['al faatiha', 1], ['baqara', 2], ['Al Baqarah', 2],
    ['imran', 3], ['ali imran', 3], ['kahf', 18], ['yasin', 36], ['Yaseen', 36], ['ya sin', 36],
    ['rahman', 55], ['Ar-Rahmaan', 55], ['dhariyat', 51], ['Adh-Dhariyat', 51], ['shams', 91], ['mulk', 67], ['ikhlas', 112], ['falaq', 113], ['nas', 114], ['An-Naas', 114],
]) ok(first(q) === n, `"${q}" → surah ${n} (got ${first(q)})`);

console.log('\nBy meaning, number and Arabic\n');
ok(first('cow') === 2 && first('the cave') === 18 && first('sincerity') === 112, 'meaning: "cow" → 2, "the cave" → 18, "sincerity" → 112');
ok(first('18') === 18 && numbers('1')[0] === 1 && numbers('1').length > 1, 'number: "18" → 18; "1" → 1 first, then 10–19, 100–114');
ok(first('الكهف') === 18 && first('البقرة') === 2 && first('يس') === 36, 'Arabic, without vowel marks: الكهف → 18, البقرة → 2, يس → 36');
ok(first('kah') === 18, 'part of a name while typing: "kah" → Al-Kahf');

console.log('\nList behaviour\n');
ok(searchSurahs(SURAHS, '').length === 114 && searchSurahs(SURAHS, '   ').length === 114, 'empty search shows all 114');
ok(searchSurahs(SURAHS, 'qwerty').length === 0, 'no match → empty list (the screen says "No surah matches")');
ok(numbers('an')[0] !== undefined, 'short queries still work');

console.log('\nJuz tab\n');
ok(searchJuzs(JUZS, '30').map((j) => j.number).join() === '30', 'juz "30" → juz 30');
ok(searchJuzs(JUZS, 'baqara').map((j) => j.number).join() === '1,2,3', '"baqara" → juz 1, 2 and 3 (the juz that cover Al-Baqarah)');
ok(searchJuzs(JUZS, '').length === JUZS.length, 'empty search shows every juz');

const screen = readFileSync(new URL('../src/screens/MyHub/QuranScreen.js', import.meta.url), 'utf8');
ok(screen.includes('searchSurahs(surahs, query)') && screen.includes('<TextInput'), 'the Quran screen filters the list with the search box');

console.log(failures ? `\n${failures} of ${checks} Quran search check(s) FAILED\n` : `\nAll ${checks} Quran search checks passed\n`);
process.exit(failures ? 1 : 0);
