#!/usr/bin/env node
/**
 * Prayer-time accuracy & edge-case checks.
 *
 *   npm run verify:prayer-times
 *   (= node --experimental-default-type=module scripts/prayer-times/verify.mjs)
 *
 * 1. Compares the app's on-device calculation (src/services/prayer) with
 *    official published timetables stored in ./fixtures (see fetch-fixtures.mjs)
 *    and fails if accuracy drops below the documented thresholds.
 * 2. Exercises the hard cases: DST transitions, Isha after midnight, polar
 *    latitudes, the date line, half/quarter-hour timezones, user adjustments.
 *
 * Runs in any machine timezone — results must not depend on it.
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculateDay, calculateDayWithNeighbours } from '../../src/services/prayer/calculator.js';
import { recommendMethodKey, recommendSchool, METHODS } from '../../src/services/prayer/methods.js';
import {
    zonedTimeToUtc,
    parseTimeInZone,
    buildDayInstants,
    getPrayerStatus,
    formatHHMM,
    getZonedParts,
    PRAYER_ORDER,
} from '../../src/services/prayer/time.js';
import { getHijriDate } from '../../src/services/prayer/hijri.js';

const here = dirname(fileURLToPath(import.meta.url));
const NAMES = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const pct = (n, d) => `${((100 * n) / d).toFixed(1)}%`;

let failures = 0;
const fail = (msg) => { failures++; console.log(`  ✗ ${msg}`); };
const pass = (msg) => console.log(`  ✓ ${msg}`);
const check = (cond, msg) => (cond ? pass(msg) : fail(msg));

// ─────────────────────────────────────────────────────────────
// 1. Official timetables
// ─────────────────────────────────────────────────────────────
// Minimum share of days within ±1 / ±2 minutes, per source and prayer.
// Numbers reflect measured accuracy; a drop means a regression.
const THRESHOLDS = {
    kemenag: { within1: 0.99, within2: 1.0 },
    diyanet: { within1: 0.99, within2: 1.0 },
    jakim: { within1: 0.75, within2: 0.85 }, // zone reference points vary; Kelantan Isha is ~4 min earlier
    london: null, // informational: London users get the official timetable via the API
};

const fixtureDir = join(here, 'fixtures');
console.log('\n1. Official timetables\n');
if (existsSync(fixtureDir)) {
    for (const file of readdirSync(fixtureDir).filter((f) => f.endsWith('.json')).sort()) {
        const name = file.replace('.json', '');
        const fx = JSON.parse(readFileSync(join(fixtureDir, file), 'utf8'));
        const methodKey = recommendMethodKey(fx.country);
        const stats = Object.fromEntries(NAMES.map((n) => [n, { n: 0, exact: 0, w1: 0, w2: 0, max: 0 }]));
        for (const loc of fx.locations) {
            for (const row of loc.days) {
                const [y, m, d] = row[0].split('-').map(Number);
                const date = zonedTimeToUtc(y, m, d, 12, 0, loc.timezone);
                const res = calculateDay({
                    latitude: loc.lat,
                    longitude: loc.lng,
                    date,
                    timezone: loc.timezone,
                    methodKey,
                    school: fx.school ?? recommendSchool(fx.country),
                });
                NAMES.forEach((p, i) => {
                    const diff = Math.abs(toMin(row[i + 1]) - toMin(res.timings[p]));
                    const s = stats[p];
                    s.n++;
                    if (diff === 0) s.exact++;
                    if (diff <= 1) s.w1++;
                    if (diff <= 2) s.w2++;
                    s.max = Math.max(s.max, diff);
                });
            }
        }
        const days = stats.Fajr.n;
        console.log(`  ${fx.source} — ${fx.locations.length} locations, ${days} days, method ${methodKey}`);
        for (const p of NAMES) {
            const s = stats[p];
            console.log(`    ${p.padEnd(8)} exact ${pct(s.exact, s.n).padStart(6)}  ±1 ${pct(s.w1, s.n).padStart(6)}  ±2 ${pct(s.w2, s.n).padStart(6)}  max ${s.max} min`);
        }
        const t = THRESHOLDS[name];
        if (t) {
            for (const p of NAMES.filter((x) => x !== 'Sunrise')) {
                const s = stats[p];
                if (s.w1 / s.n < t.within1) fail(`${name} ${p}: ±1 min ${pct(s.w1, s.n)} < ${pct(t.within1, 1)}`);
                if (s.w2 / s.n < t.within2) fail(`${name} ${p}: ±2 min ${pct(s.w2, s.n)} < ${pct(t.within2, 1)}`);
            }
        }
        console.log('');
    }
} else {
    console.log('  (no fixtures — run fetch-fixtures.mjs)');
}

// ─────────────────────────────────────────────────────────────
// 2. Edge cases
// ─────────────────────────────────────────────────────────────
console.log('2. Edge cases\n');

const ordered = (instants) => PRAYER_ORDER.every((p, i) => i === 0 || instants[p] > instants[PRAYER_ORDER[i - 1]]);

// DST: wall-clock → instant must use the offset in force at that instant.
{
    // London springs forward 2026-03-29 01:00 GMT; 05:00 that day is BST (UTC+1).
    const d = zonedTimeToUtc(2026, 3, 29, 5, 0, 'Europe/London');
    check(d.toISOString() === '2026-03-29T04:00:00.000Z', 'London 05:00 on spring-forward day = 04:00Z');
    // Reference time before the change (00:30 GMT) must not leak its offset into later prayers.
    const base = new Date('2026-03-29T00:30:00Z');
    const p = parseTimeInZone('19:30', 'Europe/London', base);
    check(p.toISOString() === '2026-03-29T18:30:00.000Z', 'parseTimeInZone uses offset at prayer time, not at reference time');
    // New York falls back 2026-11-01 02:00 EDT → 01:00 EST.
    const ny = zonedTimeToUtc(2026, 11, 1, 6, 0, 'America/New_York');
    check(ny.toISOString() === '2026-11-01T11:00:00.000Z', 'New York 06:00 on fall-back day = 11:00Z (EST)');
    const r = calculateDay({ latitude: 40.7128, longitude: -74.006, date: new Date('2026-11-01T16:00:00Z'), timezone: 'America/New_York', methodKey: 'ISNA' });
    check(ordered(r.instants) && r.timings.Fajr < '06:00' && r.timings.Maghrib < '17:00', `New York fall-back day times sane (${r.timings.Fajr} … ${r.timings.Maghrib})`);
}

// Isha after midnight (high latitude summer).
{
    const tz = 'Europe/Oslo';
    const day = calculateDayWithNeighbours({ latitude: 59.9139, longitude: 10.7522, date: new Date('2026-06-21T10:00:00Z'), timezone: tz, methodKey: 'MWL' });
    check(ordered(day.instants), `Oslo midsummer: prayers strictly ordered (Isha ${day.timings.Isha}, Fajr ${day.timings.Fajr})`);
    // Synthetic timings with Isha after midnight.
    const timings = { Fajr: '02:30', Sunrise: '03:50', Dhuhr: '13:20', Asr: '17:50', Maghrib: '22:40', Isha: '00:40' };
    const inst = buildDayInstants(timings, tz, new Date('2026-06-21T10:00:00Z'));
    check(inst.Isha > inst.Maghrib, 'buildDayInstants moves 00:40 Isha to the next day');
    const s1 = getPrayerStatus({ timings, timezone: tz, now: new Date('2026-06-21T21:30:00Z') }); // 23:30 local
    check(s1.next?.name === 'Isha', `23:30 local → next is Isha (got ${s1.next?.name})`);
    const s2 = getPrayerStatus({ timings, timezone: tz, now: new Date('2026-06-21T22:15:00Z') }); // 00:15 local, 22nd
    check(s2.next?.name === 'Isha' && s2.current?.name === 'Maghrib', `00:15 local, before yesterday's Isha → next Isha (got ${s2.next?.name})`);
    const s3 = getPrayerStatus({ timings, timezone: tz, now: new Date('2026-06-21T23:00:00Z') }); // 01:00 local
    check(s3.next?.name === 'Fajr' && s3.current?.name === 'Isha', `01:00 local → current Isha, next Fajr (got ${s3.current?.name}/${s3.next?.name})`);
    // 23:55 local on the 21st, Isha was 23:50 → next is tomorrow's Fajr.
    const s4 = getPrayerStatus({ timings: { ...timings, Isha: '23:50' }, timezone: tz, now: new Date('2026-06-21T21:55:00Z'), nextFajrAt: new Date('2026-06-22T00:31:00Z') });
    check(s4.next?.name === 'Fajr' && s4.next.isTomorrow && s4.next.at.toISOString() === '2026-06-22T00:31:00.000Z', 'after Isha → tomorrow\'s exact Fajr is used');
}

// Polar latitudes (sun never sets / never rises).
for (const [city, lat, lng, tz] of [['Tromsø', 69.6492, 18.9553, 'Europe/Oslo'], ['Longyearbyen', 78.2232, 15.6267, 'Arctic/Longyearbyen'], ['Utqiaġvik', 71.2906, -156.7886, 'America/Anchorage']]) {
    for (const iso of ['2026-06-21T12:00:00Z', '2026-12-21T12:00:00Z']) {
        try {
            const r = calculateDay({ latitude: lat, longitude: lng, date: new Date(iso), timezone: tz, methodKey: 'MWL' });
            check(ordered(r.instants), `${city} ${iso.slice(0, 10)}: valid ordered times (${NAMES.map((n) => r.timings[n]).join(' ')})`);
        } catch (e) {
            fail(`${city} ${iso.slice(0, 10)}: ${e.message}`);
        }
    }
}

// Date line & unusual offsets: the civil day must be the local one.
for (const [city, lat, lng, tz, methodKey] of [
    ['Kiritimati (UTC+14)', 1.8721, -157.4278, 'Pacific/Kiritimati', 'MWL'],
    ['Apia (UTC+13)', -13.8507, -171.7514, 'Pacific/Apia', 'MWL'],
    ['Suva', -18.1416, 178.4419, 'Pacific/Fiji', 'MWL'],
    ['Auckland', -36.8485, 174.7633, 'Pacific/Auckland', 'MWL'],
    ['Honolulu (UTC-10)', 21.3069, -157.8583, 'Pacific/Honolulu', 'ISNA'],
    ['Kathmandu (UTC+5:45)', 27.7172, 85.324, 'Asia/Kathmandu', 'KARACHI'],
    ['Delhi (UTC+5:30)', 28.6139, 77.209, 'Asia/Kolkata', 'KARACHI'],
    ["St John's (UTC-3:30)", 47.5615, -52.7126, 'America/St_Johns', 'ISNA'],
    ['Adelaide (UTC+9:30/10:30)', -34.9285, 138.6007, 'Australia/Adelaide', 'MWL'],
    ['Makkah', 21.4225, 39.8262, 'Asia/Riyadh', 'UMM_AL_QURA'],
]) {
    const date = new Date('2026-01-15T00:00:00Z');
    const r = calculateDay({ latitude: lat, longitude: lng, date, timezone: tz, methodKey });
    const local = getZonedParts(date, tz);
    const expected = `${local.year}-${String(local.month).padStart(2, '0')}-${String(local.day).padStart(2, '0')}`;
    const dhuhrDay = getZonedParts(r.instants.Dhuhr, tz).day;
    const dhuhrMin = toMin(r.timings.Dhuhr);
    check(r.date === expected && dhuhrDay === local.day && ordered(r.instants) && dhuhrMin > 10 * 60 && dhuhrMin < 14 * 60,
        `${city}: day ${r.date}, Dhuhr ${r.timings.Dhuhr}, ordered`);
}

// Umm al-Qura: Isha 90 min after Maghrib, 120 in Ramadan.
{
    const base = { latitude: 21.4225, longitude: 39.8262, timezone: 'Asia/Riyadh', methodKey: 'UMM_AL_QURA' };
    const normal = calculateDay({ ...base, date: new Date('2026-01-15T09:00:00Z') });
    const ramadan = calculateDay({ ...base, date: new Date('2026-03-01T09:00:00Z') });
    const gap = (r) => (r.instants.Isha - r.instants.Maghrib) / 60000;
    check(Math.abs(gap(normal) - 90) <= 1, `Makkah normal day Isha = Maghrib + ${gap(normal)} min`);
    check(Math.abs(gap(ramadan) - 120) <= 1, `Makkah in Ramadan (hijri month ${ramadan.hijri.month}) Isha = Maghrib + ${gap(ramadan)} min`);
}

// User adjustments are applied to instants (no "-1:-5" across midnight).
{
    const base = { latitude: 59.9139, longitude: 10.7522, date: new Date('2026-06-21T10:00:00Z'), timezone: 'Europe/Oslo', methodKey: 'MWL' };
    const plain = calculateDay(base);
    const adj = calculateDay({ ...base, adjustments: { isha: 45, fajr: -30 } });
    check((adj.instants.Isha - plain.instants.Isha) / 60000 === 45 && /^\d\d:\d\d$/.test(adj.timings.Isha), `Isha +45 min across midnight → ${adj.timings.Isha}`);
    check((plain.instants.Fajr - adj.instants.Fajr) / 60000 === 30 && /^\d\d:\d\d$/.test(adj.timings.Fajr), `Fajr -30 min → ${adj.timings.Fajr}`);
}

// Hanafi Asr is later than Standard.
{
    const base = { latitude: 24.8607, longitude: 67.0011, date: new Date('2026-05-01T07:00:00Z'), timezone: 'Asia/Karachi', methodKey: 'KARACHI' };
    const std = calculateDay({ ...base, school: 0 });
    const han = calculateDay({ ...base, school: 1 });
    check(han.instants.Asr > std.instants.Asr, `Karachi Asr: Standard ${std.timings.Asr}, Hanafi ${han.timings.Asr}`);
}

// Country → method and school.
check(recommendMethodKey('US') === 'ISNA' && recommendMethodKey('SA') === 'UMM_AL_QURA' && recommendMethodKey('TR') === 'DIYANET'
    && recommendMethodKey('MY') === 'JAKIM' && recommendMethodKey('ID') === 'KEMENAG' && recommendMethodKey('PK') === 'KARACHI'
    && recommendMethodKey('XX') === 'MWL' && recommendMethodKey(null) === 'MWL', 'country → method mapping');
check(recommendSchool('PK') === 1 && recommendSchool('TR') === 0 && recommendSchool('EG') === 0, 'country → Asr school mapping');

// Every method calculates for a normal and a high-latitude location.
for (const key of Object.keys(METHODS)) {
    try {
        for (const [lat, lng, tz] of [[33.6844, 73.0479, 'Asia/Karachi'], [57.7089, 11.9746, 'Europe/Stockholm']]) {
            const r = calculateDay({ latitude: lat, longitude: lng, date: new Date('2026-06-21T12:00:00Z'), timezone: tz, methodKey: key });
            if (!ordered(r.instants)) throw new Error(`unordered at ${lat}: ${JSON.stringify(r.timings)}`);
        }
    } catch (e) {
        fail(`method ${key}: ${e.message}`);
        continue;
    }
}
pass(`all ${Object.keys(METHODS).length} methods produce ordered times (incl. 57.7°N midsummer)`);

// Hijri: known Umm al-Qura dates, and agreement with Diyanet / JAKIM published Hijri.
{
    const h1 = getHijriDate(new Date('2026-02-18T12:00:00Z'), 'Asia/Riyadh');
    check(h1.year === 1447 && h1.month === 9 && h1.day === 1, `2026-02-18 → ${h1.day}/${h1.month}/${h1.year} (1 Ramadan 1447) [${h1.source}]`);
    const jakim = join(fixtureDir, 'jakim.json');
    if (existsSync(jakim)) {
        const fx = JSON.parse(readFileSync(jakim, 'utf8'));
        let same = 0, near = 0, total = 0;
        for (const [date, hijri] of fx.locations[0].hijri || []) {
            const [y, m, d] = date.split('-').map(Number);
            const h = getHijriDate(zonedTimeToUtc(y, m, d, 12, 0, 'Asia/Kuala_Lumpur'), 'Asia/Kuala_Lumpur');
            const [hy, hm, hd] = hijri.split('-').map(Number);
            total++;
            if (h.year === hy && h.month === hm && h.day === hd) same++;
            const a = h.year * 354 + h.month * 29.5 + h.day;
            const b = hy * 354 + hm * 29.5 + hd;
            if (Math.abs(a - b) <= 1.5) near++;
        }
        console.log(`  · Hijri vs Malaysia's official calendar: same day ${pct(same, total)}, within a day ${pct(near, total)} (moon sighting can differ by a day)`);
        check(near / total > 0.95, 'Hijri date within a day of the official Malaysian calendar');
    }
}

// Independent of the machine timezone.
{
    const r = calculateDay({ latitude: 51.5074, longitude: -0.1278, date: new Date('2026-07-01T12:00:00Z'), timezone: 'Europe/London', methodKey: 'MOONSIGHTING' });
    check(formatHHMM(r.instants.Dhuhr, 'Europe/London') === r.timings.Dhuhr, `formatting is machine-timezone independent (machine TZ: ${Intl.DateTimeFormat().resolvedOptions().timeZone})`);
}

console.log(failures ? `\n${failures} check(s) FAILED\n` : '\nAll checks passed\n');
process.exit(failures ? 1 : 0);
