#!/usr/bin/env node
/**
 * Daylight-saving-time checks for prayer times, worldwide.
 *
 *   npm run verify:prayer-dst
 *
 * Part A — every IANA timezone known to the JS engine:
 *   finds every UTC-offset change (DST start/end, permanent changes,
 *   Morocco's Ramadan switch, Lord Howe's 30-min DST, …) in the checked years
 *   and verifies that wall-clock ↔ instant conversion is exact around each one.
 *
 * Part B — cities in DST-observing countries, each run as if the phone were
 *   set to that city's timezone (process.env.TZ). Across every transition:
 *   - consecutive civil days, no skipped/duplicated day (notification loop)
 *   - prayer instants move smoothly in absolute time (no 1-hour jumps)
 *   - wall-clock times jump by exactly the DST offset change
 *   - "HH:MM" read back from the cache gives the same instants
 *   - next-prayer status is correct every 10 minutes through the transition day
 *   - stale data (yesterday's) projected onto today is never an hour off
 */

import { recommendMethodKey } from '../../src/services/prayer/methods.js';
import { calculateDayWithNeighbours } from '../../src/services/prayer/calculator.js';
import {
    zonedTimeToUtc,
    formatHHMM,
    ymdInZone,
    getOffsetMs,
    getZonedParts,
    buildDayInstants,
    getPrayerStatus,
    projectInstantsToDay,
} from '../../src/services/prayer/time.js';

const YEARS = [2026, 2027];
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const MIN = 60e3;
let failures = 0;
const failed = [];
const fail = (msg) => { failures++; if (failed.length < 40) failed.push(msg); };

const pad = (n) => String(n).padStart(2, '0');

/** All offset changes of `tz` within YEARS → [{ at: Date (first instant with new offset), before, after }] */
const findTransitions = (tz) => {
    const out = [];
    const start = Date.UTC(YEARS[0], 0, 1, 12);
    const end = Date.UTC(YEARS[YEARS.length - 1], 11, 31, 12);
    let prev = getOffsetMs(new Date(start), tz);
    for (let t = start + DAY; t <= end; t += DAY) {
        const off = getOffsetMs(new Date(t), tz);
        if (off !== prev) {
            // binary search the exact minute
            let lo = t - DAY;
            let hi = t;
            while (hi - lo > MIN) {
                const mid = Math.floor((lo + hi) / 2 / MIN) * MIN;
                if (getOffsetMs(new Date(mid), tz) === prev) lo = mid; else hi = mid;
            }
            out.push({ at: new Date(hi), before: prev, after: off });
            prev = off;
        }
    }
    return out;
};

// ─────────────────────────────────────────────────────────────
// Part A: every timezone
// ─────────────────────────────────────────────────────────────
const zones = Intl.supportedValuesOf('timeZone');
let zonesWithChanges = 0;
let transitionCount = 0;
let minuteChecks = 0;
const transitionsByZone = new Map();

for (const tz of zones) {
    const transitions = findTransitions(tz);
    transitionsByZone.set(tz, transitions);
    if (!transitions.length) continue;
    zonesWithChanges++;
    for (const tr of transitions) {
        transitionCount++;
        // Every 5 min over the local day(s) touching the transition, every minute ±3h around it.
        const instantsToCheck = new Set();
        for (let t = tr.at.getTime() - 30 * HOUR; t <= tr.at.getTime() + 30 * HOUR; t += 5 * MIN) instantsToCheck.add(t);
        for (let t = tr.at.getTime() - 3 * HOUR; t <= tr.at.getTime() + 3 * HOUR; t += MIN) instantsToCheck.add(t);
        for (const t of instantsToCheck) {
            // Take a real instant, read its wall clock, convert back: must round-trip
            // (for ambiguous fall-back times either occurrence is acceptable).
            const real = new Date(t);
            const p = getZonedParts(real, tz);
            const back = zonedTimeToUtc(p.year, p.month, p.day, p.hour, p.minute, tz);
            minuteChecks++;
            const sameWall = formatHHMM(back, tz) === `${pad(p.hour)}:${pad(p.minute)}` && ymdInZone(back, tz) === ymdInZone(real, tz);
            const diff = Math.abs(back.getTime() - Math.floor(t / MIN) * MIN);
            if (!sameWall || (diff !== 0 && diff !== Math.abs(tr.after - tr.before))) {
                fail(`[A] ${tz} ${real.toISOString()} wall ${p.hour}:${p.minute} → ${back.toISOString()}`);
                break;
            }
        }
    }
}
console.log(`\nA. ${zones.length} timezones, ${zonesWithChanges} with offset changes in ${YEARS.join('–')}, ${transitionCount} transitions, ${minuteChecks.toLocaleString()} wall-clock round-trips`);

// ─────────────────────────────────────────────────────────────
// Part B: cities, emulating a phone in that timezone
// ─────────────────────────────────────────────────────────────
const CITIES = [
    ['London', 'GB', 51.5074, -0.1278, 'Europe/London'],
    ['Birmingham', 'GB', 52.4862, -1.8904, 'Europe/London'],
    ['Dublin', 'IE', 53.3498, -6.2603, 'Europe/Dublin'],
    ['Lisbon', 'PT', 38.7223, -9.1393, 'Europe/Lisbon'],
    ['Madrid', 'ES', 40.4168, -3.7038, 'Europe/Madrid'],
    ['Paris', 'FR', 48.8566, 2.3522, 'Europe/Paris'],
    ['Amsterdam', 'NL', 52.3676, 4.9041, 'Europe/Amsterdam'],
    ['Berlin', 'DE', 52.52, 13.405, 'Europe/Berlin'],
    ['Oslo', 'NO', 59.9139, 10.7522, 'Europe/Oslo'],
    ['Tromsø', 'NO', 69.6492, 18.9553, 'Europe/Oslo'],
    ['Stockholm', 'SE', 59.3293, 18.0686, 'Europe/Stockholm'],
    ['Helsinki', 'FI', 60.1699, 24.9384, 'Europe/Helsinki'],
    ['Athens', 'GR', 37.9838, 23.7275, 'Europe/Athens'],
    ['Bucharest', 'RO', 44.4268, 26.1025, 'Europe/Bucharest'],
    ['Sarajevo', 'BA', 43.8563, 18.4131, 'Europe/Sarajevo'],
    ['Kyiv', 'UA', 50.4501, 30.5234, 'Europe/Kyiv'],
    ['Chisinau', 'MD', 47.0105, 28.8638, 'Europe/Chisinau'],
    ['Nicosia', 'CY', 35.1856, 33.3823, 'Asia/Nicosia'],
    ['Beirut', 'LB', 33.8938, 35.5018, 'Asia/Beirut'],
    ['Gaza', 'PS', 31.5017, 34.4668, 'Asia/Gaza'],
    ['Cairo', 'EG', 30.0444, 31.2357, 'Africa/Cairo'],
    ['Casablanca', 'MA', 33.5731, -7.5898, 'Africa/Casablanca'],
    ['New York', 'US', 40.7128, -74.006, 'America/New_York'],
    ['Chicago', 'US', 41.8781, -87.6298, 'America/Chicago'],
    ['Dearborn', 'US', 42.3223, -83.1763, 'America/Detroit'],
    ['Denver', 'US', 39.7392, -104.9903, 'America/Denver'],
    ['Los Angeles', 'US', 34.0522, -118.2437, 'America/Los_Angeles'],
    ['Anchorage', 'US', 61.2181, -149.9003, 'America/Anchorage'],
    ['Toronto', 'CA', 43.6532, -79.3832, 'America/Toronto'],
    ['Edmonton', 'CA', 53.5461, -113.4938, 'America/Edmonton'],
    ['Halifax', 'CA', 44.6488, -63.5752, 'America/Halifax'],
    ["St John's", 'CA', 47.5615, -52.7126, 'America/St_Johns'],
    ['Havana', 'CU', 23.1136, -82.3666, 'America/Havana'],
    ['Santiago', 'CL', -33.4489, -70.6693, 'America/Santiago'],
    ['Sydney', 'AU', -33.8688, 151.2093, 'Australia/Sydney'],
    ['Melbourne', 'AU', -37.8136, 144.9631, 'Australia/Melbourne'],
    ['Adelaide', 'AU', -34.9285, 138.6007, 'Australia/Adelaide'],
    ['Hobart', 'AU', -42.8821, 147.3272, 'Australia/Hobart'],
    ['Lord Howe Island', 'AU', -31.5553, 159.0821, 'Australia/Lord_Howe'],
    ['Auckland', 'NZ', -36.8485, 174.7633, 'Pacific/Auckland'],
    ['Chatham Islands', 'NZ', -43.9535, -176.5597, 'Pacific/Chatham'],
];

const PRAYERS = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const localMinutes = (d, tz) => { const p = getZonedParts(d, tz); return p.hour * 60 + p.minute; };
const cityResults = [];

for (const [city, cc, lat, lng, tz] of CITIES) {
    process.env.TZ = tz; // the phone's timezone
    const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    // Engines may report a legacy alias (e.g. Europe/Kiev for Europe/Kyiv); accept it if equivalent.
    const equivalent = deviceTz === tz || [0, 90, 180, 270].every((d) => {
        const t = new Date(Date.UTC(YEARS[0], 0, 1) + d * DAY);
        return getOffsetMs(t, deviceTz) === getOffsetMs(t, tz);
    });
    if (!equivalent) { fail(`[B] ${city}: could not emulate device timezone ${tz} (got ${deviceTz})`); continue; }
    const methodKey = recommendMethodKey(cc);
    const transitions = transitionsByZone.get(tz) || findTransitions(tz);
    if (!transitions.length) fail(`[B] ${city}: no DST transitions found for ${tz} — city not actually tested`);
    let checks = 0;
    const startFailures = failures;

    const calc = (date) => calculateDayWithNeighbours({ latitude: lat, longitude: lng, date, timezone: tz, methodKey, school: 0 });

    for (const tr of transitions) {
        const deltaMin = (tr.after - tr.before) / MIN;

        // 1. Notification loop exactly as the app does it, starting 3 days before
        //    the change at several times of day (incl. just after midnight).
        for (const startHour of [0.5, 3, 12, 23.5]) {
            const nowLocal = new Date(tr.at.getTime() - 3 * DAY);
            nowLocal.setHours(Math.floor(startHour), (startHour % 1) * 60, 0, 0);
            const days = [];
            for (let k = 0; k < 7; k++) {
                const date = new Date(nowLocal);
                date.setHours(12, 0, 0, 0);
                date.setDate(date.getDate() + k);
                days.push(calc(date));
            }
            for (let k = 1; k < days.length; k++) {
                const a = days[k - 1];
                const b = days[k];
                checks++;
                const expected = ymdInZone(new Date(Date.parse(`${a.date}T12:00:00Z`) + DAY), 'UTC');
                if (b.date !== expected) fail(`[B] ${city}: day after ${a.date} is ${b.date} (expected ${expected})`);
                const offA = getOffsetMs(a.instants.Dhuhr, tz);
                const offB = getOffsetMs(b.instants.Dhuhr, tz);
                for (const p of PRAYERS) {
                    const step = (b.instants[p] - a.instants[p]) / MIN - 24 * 60; // drift in absolute time
                    // Real day-to-day change: ~1-2 min at mid latitudes, ~5-6 min inside the
                    // Arctic near the equinox. Any DST leak is ≥30 min (Lord Howe), so these
                    // tolerances still catch it.
                    const polar = Math.abs(lat) >= 60;
                    const tol = polar ? 15 : ((p === 'Fajr' || p === 'Isha') ? 8 : 4);
                    if (Math.abs(step) > tol) fail(`[B] ${city} ${p}: ${a.date}→${b.date} moved ${step.toFixed(1)} min in absolute time (DST leak?)`);
                    const wallJump = localMinutes(b.instants[p], tz) - localMinutes(a.instants[p], tz);
                    const expectedJump = (offB - offA) / MIN;
                    let rel = wallJump - expectedJump;
                    if (rel > 720) rel -= 1440;
                    if (rel < -720) rel += 1440;
                    if (Math.abs(rel) > tol) fail(`[B] ${city} ${p}: wall clock ${a.timings[p]}→${b.timings[p]} on ${b.date}, expected shift ${expectedJump} min`);
                }
            }
            // HH:MM in cache → same instants (cached path on transition days)
            for (const d of days) {
                checks++;
                const noon = zonedTimeToUtc(...d.date.split('-').map(Number), 12, 0, tz);
                const reparsed = buildDayInstants(d.timings, tz, noon);
                for (const p of PRAYERS) {
                    if (formatHHMM(d.instants[p], tz) !== d.timings[p]) fail(`[B] ${city} ${p} ${d.date}: HH:MM ${d.timings[p]} ≠ instant`);
                    const diff = Math.abs(reparsed[p] - d.instants[p]);
                    if (diff !== 0 && diff !== Math.abs(deltaMin) * MIN) fail(`[B] ${city} ${p} ${d.date}: cached "${d.timings[p]}" re-read ${diff / MIN} min off`);
                }
            }
        }

        // 2. Next-prayer status every 10 min through the transition's local day ±6h.
        for (let t = tr.at.getTime() - 30 * HOUR; t <= tr.at.getTime() + 30 * HOUR; t += 10 * MIN) {
            const now = new Date(t);
            const today = calc(now);
            // Step by civil day from local noon — adding 24h to a late-evening
            // time skips a day across a spring-forward night.
            const [ty, tm, td] = today.date.split('-').map(Number);
            const yesterday = calc(zonedTimeToUtc(ty, tm, td - 1, 12, 0, tz));
            const tomorrow = calc(zonedTimeToUtc(ty, tm, td + 1, 12, 0, tz));
            const truth = [yesterday, today, tomorrow]
                .flatMap((d) => ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'].map((p) => ({ p, at: d.instants[p] })))
                .filter((x) => x.at > now)
                .sort((x, y) => x.at - y.at)[0];
            const status = getPrayerStatus({
                timings: today.timings, timezone: tz, instants: today.instants,
                nextFajrAt: today.nextFajrAt, previousIshaAt: today.previousIshaAt, now,
            });
            checks++;
            if (!status.next || status.next.name !== truth.p || Math.abs(status.next.at - truth.at) > MIN) {
                fail(`[B] ${city} at ${formatHHMM(now, tz)} ${ymdInZone(now, tz)}: next ${status.next?.name} ${status.next && formatHHMM(status.next.at, tz)}, truth ${truth.p} ${formatHHMM(truth.at, tz)}`);
            }
            // Stale data from yesterday, projected onto today: never an hour off.
            const projected = projectInstantsToDay(yesterday.instants, tz, now);
            for (const p of PRAYERS) {
                const err = Math.abs(projected[p] - today.instants[p]) / MIN;
                if (err > 8) fail(`[B] ${city} ${p}: yesterday's time projected to ${ymdInZone(now, tz)} is ${err.toFixed(0)} min off`);
            }
        }
    }
    cityResults.push({ city, tz, methodKey, transitions: transitions.length, checks, ok: failures === startFailures });
}

console.log(`\nB. ${CITIES.length} cities (phone timezone emulated per city)\n`);
for (const r of cityResults) {
    console.log(`  ${r.ok ? '✓' : '✗'} ${r.city.padEnd(17)} ${r.tz.padEnd(21)} ${r.methodKey.padEnd(13)} ${String(r.transitions).padStart(2)} transitions, ${r.checks} checks`);
}

if (failed.length) {
    console.log('\nFailures (first 40):');
    for (const f of failed) console.log('  ✗ ' + f);
}
console.log(failures ? `\n${failures} DST check(s) FAILED\n` : '\nAll DST checks passed\n');
process.exit(failures ? 1 : 0);
