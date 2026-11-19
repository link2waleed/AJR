#!/usr/bin/env node
/**
 * Start-up speed checks:  npm run verify:launch
 *
 * The Home screen used to show "Loading…" on every fresh launch while the app
 * waited for a GPS fix, then for the London timetable server, before showing
 * anything. These checks run the real PrayerTimeService / LocationService /
 * StorageService code and confirm the app now:
 *   1. shows today's saved prayer data instantly — identical to a fresh
 *      calculation, and only for the same day and place;
 *   2. keeps downloaded London Unified timetable days, so later launches (and
 *      offline use) need no network and give the same official times;
 *   3. starts from the saved location instead of waiting for GPS, takes a
 *      fresh fix in the background, and recalculates only if the phone moved.
 */

import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const SRC = new URL('../../src/', import.meta.url).href;

// ── fake clock ──
const RealDate = Date;
let FAKE_NOW = RealDate.parse('2026-11-19T10:00:00Z');
globalThis.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(FAKE_NOW); }
    static now() { return FAKE_NOW; }
};

const { store } = await import('./harness/stubs/async-storage.mjs');
const { default: FirebaseStub } = await import('./harness/stubs/firebase-service.mjs');
const Location = req('./harness/stubs/expo-location.cjs');
let StorageServiceModule = null;
let PrayerTimeServiceModule = null;
let TimeModule = null;
globalThis.require = (name) => {
    if (name === 'expo-location') return Location;
    if (name === '@react-native-firebase/auth') return { default: () => ({ currentUser: null }) };
    if (name === './StorageService') return StorageServiceModule;
    if (name === './PrayerTimeService') return PrayerTimeServiceModule;
    if (name === './prayer/time') return TimeModule;
    if (name === './FirebaseService') return { default: FirebaseStub };
    throw new Error(`require(${name}) not available in test`);
};

// London timetable server: count requests; switchable offline
const net = { calls: 0, offline: false };
const LONDON_DAY = { fajr: '06:01', sunrise: '07:20', dhuhr: '11:51', asr: '1:49', asr_2: '2:20', magrib: '4:08', isha: '5:41' };
globalThis.fetch = async (url) => {
    net.calls++;
    if (net.offline) throw new Error('offline');
    if (!String(url).includes('londonPrayerTimes')) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ ...LONDON_DAY }) };
};

StorageServiceModule = await import(`${SRC}services/StorageService.js`);
PrayerTimeServiceModule = await import(`${SRC}services/PrayerTimeService.js`);
TimeModule = await import(`${SRC}services/prayer/time.js`);
const SS = StorageServiceModule.default;
const PTS = PrayerTimeServiceModule.default;
const { default: LocationService } = await import(`${SRC}services/LocationService.js`);

const print = console.log.bind(console);
console.log = console.warn = console.error = () => { };
let failures = 0;
let checks = 0;
const ok = (cond, msg) => {
    checks++;
    print(`${cond ? '✓' : '✗'} ${msg}`);
    if (!cond) failures++;
};
const sameDay = (a, b) => !!a && !!b && JSON.stringify(a.timings) === JSON.stringify(b.timings)
    && ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'].every((p) => new RealDate(a.instants[p]).getTime() === new RealDate(b.instants[p]).getTime());

const LONDON = { latitude: 51.5074, longitude: -0.1278 };
const KARACHI = { latitude: 24.8607, longitude: 67.0011 };

// ─────────────────────────────────────────────────────────────
print('\n1. Today\'s prayer times shown instantly at launch\n');
for (const [name, place, tz] of [['London', LONDON, 'Europe/London'], ['Karachi', KARACHI, 'Asia/Karachi']]) {
    process.env.TZ = tz;
    store.clear();
    FAKE_NOW = RealDate.parse('2026-11-19T10:00:00Z');
    await SS.saveLocation(place.latitude, place.longitude);
    ok(await PTS.getSavedDayData(place.latitude, place.longitude) === null, `${name}: first ever launch has nothing saved (calculates as before)`);
    const fresh = await PTS.getCompletePrayerData(place.latitude, place.longitude);
    const saved = await PTS.getSavedDayData(place.latitude, place.longitude);
    ok(sameDay(saved, fresh), `${name}: next launch shows saved times identical to a fresh calculation`);
    const at = new Date(FAKE_NOW + 3 * 3600e3);
    const a = PTS.getStatusForData(saved, at, { includeSunrise: true }).next;
    const b = PTS.getStatusForData(fresh, at, { includeSunrise: true }).next;
    ok(a?.name === b?.name && a?.at.getTime() === b?.at.getTime(), `${name}: "Upcoming" from saved data matches the fresh calculation (${a?.name})`);
    ok(saved?.city && saved?.hijriDate, `${name}: city and Hijri date are shown instantly too (${saved?.city}, ${saved?.hijriDate})`);
    ok(await PTS.getSavedDayData(place.latitude + 0.05, place.longitude) === null, `${name}: not used 5 km away (recalculated for the new place)`);
    FAKE_NOW += 24 * 3600e3;
    ok(await PTS.getSavedDayData(place.latitude, place.longitude) === null, `${name}: not used the next day`);
    FAKE_NOW -= 24 * 3600e3;
    await PTS.applySettingsChange().catch(() => { });
    ok(await PTS.getSavedDayData(place.latitude, place.longitude) === null, `${name}: cleared when a prayer setting changes (method, school, adjustments)`);
}

// ─────────────────────────────────────────────────────────────
print('\n2. London Unified timetable kept on the phone\n');
{
    process.env.TZ = 'Europe/London';
    store.clear();
    FAKE_NOW = RealDate.parse('2026-11-19T10:00:00Z');
    await SS.saveLocation(LONDON.latitude, LONDON.longitude);
    await PTS.applySettingsChange().catch(() => { }); // clear in-memory copies
    net.calls = 0;
    const first = await PTS.getPrayerTimesForDate(LONDON.latitude, LONDON.longitude, new Date());
    const firstCalls = net.calls;
    ok(first.source === 'london' && firstCalls === 3, `first time: official timetable downloaded (${firstCalls} days: yesterday, today, tomorrow)`);

    // New launch: in-memory copies gone, saved days remain
    await PTS.applySettingsChange().catch(() => { });
    net.calls = 0;
    const again = await PTS.getPrayerTimesForDate(LONDON.latitude, LONDON.longitude, new Date());
    ok(net.calls === 0 && again.source === 'london' && sameDay(again, first), `later launch: no network needed (${net.calls} requests), same official times`);

    await PTS.applySettingsChange().catch(() => { });
    net.offline = true; net.calls = 0;
    const offline = await PTS.getPrayerTimesForDate(LONDON.latitude, LONDON.longitude, new Date());
    net.offline = false;
    ok(offline.source === 'london' && sameDay(offline, first), 'offline: still the official London times (not the on-device fallback)');

    await PTS.applySettingsChange().catch(() => { });
    await SS.saveSchoolPreference(1);
    net.calls = 0;
    const hanafi = await PTS.getPrayerTimesForDate(LONDON.latitude, LONDON.longitude, new Date());
    ok(net.calls === 3 && hanafi.timings.Asr !== first.timings.Asr, `Hanafi Asr is stored separately (downloaded once: ${net.calls} requests, Asr ${first.timings.Asr} → ${hanafi.timings.Asr})`);
    await SS.saveSchoolPreference(null);
}

// ─────────────────────────────────────────────────────────────
print('\n3. No waiting for GPS at launch\n');
{
    process.env.TZ = 'Europe/London';
    store.clear();
    await SS.saveLocation(LONDON.latitude, LONDON.longitude);
    Location.__gps.coords = { latitude: LONDON.latitude + 0.002, longitude: LONDON.longitude }; // ~200 m away
    Location.__gps.delayMs = 400; // a slow fix
    Location.__gps.calls = 0;

    const moves = [];
    const off = LocationService.onSignificantMove((loc) => moves.push(loc));
    const t0 = RealDate.now();
    const loc = await LocationService.getLocationFast();
    const waited = RealDate.now() - t0;
    ok(loc?.latitude === LONDON.latitude && waited < 150, `saved location used at once (${waited} ms, GPS takes ${Location.__gps.delayMs} ms)`);
    await new Promise((r) => setTimeout(r, 500));
    ok(Location.__gps.calls === 1, 'a fresh GPS fix is still taken, in the background');
    ok(moves.length === 0, 'moved 200 m: no recalculation needed (times change by about a second)');

    // Travelled to another city: the background fix triggers a refresh
    FAKE_NOW += 10 * 60e3; // past the 5-minute background-fix interval
    Location.__gps.coords = { latitude: 52.4862, longitude: -1.8904 }; // Birmingham
    await LocationService.getLocationFast();
    await new Promise((r) => setTimeout(r, 500));
    ok(moves.length === 1 && Math.abs(moves[0].latitude - 52.4862) < 1e-6, `moved to Birmingham (${LocationService.distanceKm(LONDON, moves[0] || LONDON).toFixed(0)} km): prayer times and notifications refresh for the new place`);
    const stored = await SS.getLocation();
    ok(Math.abs(stored.latitude - 52.4862) < 1e-6, 'the new location is saved for the next launch');

    // First ever launch: nothing saved, so it waits for a fix as before
    store.clear();
    Location.__gps.delayMs = 50;
    Location.__gps.coords = { ...LONDON };
    const firstRun = await LocationService.getLocationFast();
    ok(firstRun?.latitude === LONDON.latitude, 'first ever launch (nothing saved): waits for GPS as before');
    off();
}

print(failures ? `\n${failures} of ${checks} launch check(s) FAILED\n` : `\nAll ${checks} launch checks passed\n`);
process.exit(failures ? 1 : 0);
