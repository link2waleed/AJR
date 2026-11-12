#!/usr/bin/env node
/**
 * End-to-end checks of prayer notifications and settings sync, running the
 * real NotificationService / PrayerTimeService / StorageService code in Node
 * with stubbed React Native modules (see ./harness).
 *
 *   npm run verify:prayer-notifications
 *
 * 1. Notifications (fake clock, phone timezone emulated), for Android and iOS,
 *    Standard / Hanafi / regional-default Asr, "athan" and "beep" sounds:
 *    - the athan sound is used ONLY for the five prayer start times
 *    - nothing plays the athan near sunrise; reminders never play it
 *    - every prayer notification fires at that prayer's exact time
 *    - Asr follows the chosen school
 *    - "beep" never uses the athan file or channel
 *    Scenarios include the days around UK and US clock changes.
 *
 * 2. Account sync of Asr school / method / adjustments:
 *    restore on a new phone, newest change wins, account switch, bad data.
 *
 * 3. Home-screen widgets: the payload WidgetService hands to the native
 *    widgets, replayed with the widgets' own rule ("first schedule entry after
 *    now", as in targets/widget/widgets.swift and WidgetData.kt) every 10 min
 *    for 6 days across clock changes — must always show the right prayer and
 *    time. Also the background (push-triggered) refresh on a later day.
 */

import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const SRC = new URL('../../src/', import.meta.url).href;

// ── fake clock ──
const RealDate = Date;
let FAKE_NOW = RealDate.now();
globalThis.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(FAKE_NOW); }
    static now() { return FAKE_NOW; }
};

// ── stubs reachable from the services' lazy require() calls ──
const Notifications = await import('./harness/stubs/expo-notifications.mjs');
const { account } = await import('./harness/stubs/firebase-service.mjs');
const { store } = await import('./harness/stubs/async-storage.mjs');
const auth = { currentUser: { uid: 'user-a' } };
let NotificationServiceModule = null;
let StorageServiceModule = null;
let PrayerTimeServiceModule = null;
let TimeModule = null;
globalThis.require = (name) => {
    if (name === 'expo-location') return req('./harness/stubs/expo-location.cjs');
    if (name === '@react-native-firebase/auth') return { default: () => auth };
    if (name === './FirebaseService') return { default: FirebaseStub };
    if (name === './NotificationService') return NotificationServiceModule;
    if (name === './StorageService') return StorageServiceModule;
    if (name === './PrayerTimeService') return PrayerTimeServiceModule;
    if (name === './prayer/time') return TimeModule;
    throw new Error(`require(${name}) not available in test`);
};
globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) }); // London proxy unreachable

const { default: FirebaseStub } = await import('./harness/stubs/firebase-service.mjs');
NotificationServiceModule = await import(`${SRC}services/NotificationService.js`);
const NS = NotificationServiceModule.default;
StorageServiceModule = await import(`${SRC}services/StorageService.js`);
PrayerTimeServiceModule = await import(`${SRC}services/PrayerTimeService.js`);
TimeModule = await import(`${SRC}services/prayer/time.js`);
const SS = StorageServiceModule.default;
const PTS = PrayerTimeServiceModule.default;
const { default: WidgetService } = await import(`${SRC}services/WidgetService.js`);
const { widgetPayloads } = await import('./harness/stubs/react-native.mjs');
const { calculateDay } = await import(`${SRC}services/prayer/calculator.js`);

let failures = 0;
let checks = 0;
const ok = (cond, msg) => {
    checks++;
    if (!cond) { failures++; if (failures <= 30) console.log(`  ✗ ${msg}`); }
};

const CITIES = {
    London: { lat: 51.5074, lng: -0.1278, tz: 'Europe/London', method: 'MOONSIGHTING', defaultSchool: 0 },
    Karachi: { lat: 24.8607, lng: 67.0011, tz: 'Asia/Karachi', method: 'KARACHI', defaultSchool: 1 },
    'New York': { lat: 40.7128, lng: -74.006, tz: 'America/New_York', method: 'ISNA', defaultSchool: 0 },
};
const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

const resetDevice = () => {
    store.clear();
    Notifications.scheduled.length = 0;
    Notifications.channels.clear();
    account.saves.length = 0;
};

const setPrayerSettings = (mode) => {
    const p = { enabled: true, soundMode: mode, reminderEnabled: true };
    account.onboarding = { ...(account.onboarding || {}), prayer: { fajr: p, dhuhr: p, asr: p, maghrib: p, isha: p, soundMode: mode } };
};

/** Expected prayer instants for the days around "now". */
const groundTruth = (city, school, method = city.method, adjustments = {}) => {
    const days = [];
    for (let k = -1; k < 8; k++) {
        const d = new Date(FAKE_NOW);
        d.setHours(12, 0, 0, 0);
        d.setDate(d.getDate() + k);
        days.push(calculateDay({ latitude: city.lat, longitude: city.lng, date: d, timezone: city.tz, methodKey: method, school, adjustments }));
    }
    return days;
};

const isAthan = (n) =>
    (typeof n.content.sound === 'string' && n.content.sound.startsWith('azan')) ||
    (n.trigger.channelId || '').startsWith('ajr_athan');

function checkSchedule(label, city, school, mode, { method, adjustments } = {}) {
    const truth = groundTruth(city, school, method, adjustments);
    const other = groundTruth(city, school === 1 ? 0 : 1, method, adjustments);
    const prayerAt = new Map();
    for (const d of truth) for (const p of PRAYERS) prayerAt.set(d.instants[p].getTime(), p);
    const sunrises = truth.map((d) => d.instants.Sunrise.getTime());
    const otherAsr = new Set(other.map((d) => d.instants.Asr.getTime()));

    const starts = Notifications.scheduled.filter((n) => n.content.data.notifType === 'start');
    const reminders = Notifications.scheduled.filter((n) => n.content.data.notifType === 'reminder');
    ok(starts.length >= 25, `${label}: only ${starts.length} prayer notifications over 6 days`);

    for (const n of Notifications.scheduled) {
        const t = new RealDate(n.trigger.date).getTime();
        const when = new RealDate(t).toISOString();
        if (isAthan(n)) {
            ok(n.content.data.notifType === 'start' && prayerAt.has(t), `${label}: athan at ${when} is not a prayer start ("${n.content.title}")`);
            ok(sunrises.every((s) => Math.abs(s - t) > 15 * 60e3), `${label}: athan within 15 min of sunrise at ${when}`);
        }
        if (n.content.data.notifType === 'start') {
            const name = prayerAt.get(t);
            ok(!!name && n.content.title.includes(name), `${label}: "${n.content.title}" at ${when} is not at that prayer's time`);
            if (n.content.title.includes('Asr')) ok(!otherAsr.has(t), `${label}: Asr at ${when} uses the other school's time`);
        }
    }
    for (const n of reminders) ok(!isAthan(n), `${label}: reminder "${n.content.title}" plays the athan`);
    if (mode === 'beep') for (const n of Notifications.scheduled) ok(!isAthan(n) && n.content.sound === true, `${label}: beep uses the athan sound`);
    if (mode === 'athan') ok(starts.every(isAthan), `${label}: athan-mode prayer notification without athan sound`);
    if (globalThis.__platform === 'android') {
        ok(Notifications.channels.get('ajr_athan_v6')?.sound === 'azan_android.mp3', `${label}: athan channel sound`);
        ok(Notifications.channels.has('ajr_beep_v6') && Notifications.channels.get('ajr_beep_v6').sound === undefined, `${label}: beep channel must use the system sound`);
    }
    return { starts: starts.length, reminders: reminders.length };
}

// ─────────────────────────────────────────────────────────────
// 1. Notifications
// ─────────────────────────────────────────────────────────────
console.log('\n1. Prayer notifications\n');
const SCENARIOS = [
    ['London', '2027-03-26T20:00:00Z', 'two days before UK clocks go forward'],
    ['London', '2027-10-29T05:00:00Z', 'two days before UK clocks go back'],
    ['New York', '2026-10-30T22:30:00Z', 'two days before US clocks go back'],
    ['New York', '2027-03-12T10:00:00Z', 'two days before US clocks go forward'],
    ['Karachi', '2026-11-13T03:00:00Z', 'no DST, Hanafi region'],
];
for (const [cityName, nowIso, note] of SCENARIOS) {
    const city = CITIES[cityName];
    process.env.TZ = city.tz; // the phone's timezone
    let total = 0;
    for (const platform of ['android', 'ios']) {
        for (const school of [0, 1, null]) {
            for (const mode of ['athan', 'beep']) {
                resetDevice();
                FAKE_NOW = RealDate.parse(nowIso);
                globalThis.__platform = platform;
                account.onboarding = null;
                setPrayerSettings(mode);
                await SS.saveLocation(city.lat, city.lng);
                if (school !== null) await SS.saveSchoolPreference(school);
                await NS.resyncPrayerNotifications();
                const effectiveSchool = school ?? city.defaultSchool;
                const r = checkSchedule(`${cityName}/${platform}/${school === null ? 'default' : school ? 'Hanafi' : 'Standard'}/${mode}`, city, effectiveSchool, mode);
                total += r.starts + r.reminders;
            }
        }
    }
    console.log(`  · ${cityName.padEnd(9)} ${note}: ${total} notifications checked`);
}

// ─────────────────────────────────────────────────────────────
// 2. Settings sync with the account
// ─────────────────────────────────────────────────────────────
console.log('\n2. Prayer settings sync with the account\n');
{
    const city = CITIES.London;
    process.env.TZ = city.tz;
    globalThis.__platform = 'android';
    FAKE_NOW = RealDate.parse('2026-11-12T10:00:00Z');
    const T0 = FAKE_NOW - 86400e3;

    // a) New phone / reinstall: account settings are restored and used for notifications
    resetDevice();
    auth.currentUser = { uid: 'user-a' };
    account.onboarding = null;
    setPrayerSettings('athan');
    account.onboarding.prayerCalculation = { school: 1, method: 'MWL', highLatitudeRule: 'seventhofthenight', adjustments: { fajr: 2, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 }, updatedAt: T0 };
    await SS.saveLocation(city.lat, city.lng);
    let changes = 0;
    const unsubscribe = PTS.onSettingsChanged(() => changes++);
    await NS.resyncPrayerNotifications();
    const prefs = await SS.getPrayerCalculationPrefs();
    ok(prefs.school === 1 && prefs.method === 'MWL' && prefs.highLatitudeRule === 'seventhofthenight' && prefs.adjustments.fajr === 2,
        `new phone restores account settings (got ${JSON.stringify(prefs)})`);
    ok(changes === 1, 'listeners (Home screen) notified when settings are restored');
    checkSchedule('restored settings', city, 1, 'athan', { method: 'MWL', adjustments: { fajr: 2 } });
    console.log('  · new phone restores Hanafi, method and adjustments from the account');

    // b) Change on this phone → saved to the account with a newer timestamp
    FAKE_NOW += 60e3;
    await SS.saveSchoolPreference(0);
    await PTS.applySettingsChange();
    const saved = account.onboarding.prayerCalculation;
    ok(saved.school === 0 && saved.method === 'MWL' && saved.updatedAt > T0, `local change saved to account (got ${JSON.stringify(saved)})`);
    ok(changes === 2, 'listeners notified on local change');
    checkSchedule('after local change', city, 0, 'athan', { method: 'MWL', adjustments: { fajr: 2 } });
    console.log('  · a change on the phone is saved to the account and rescheduled');

    // c) Older account data never overwrites a newer local change
    account.onboarding.prayerCalculation = { ...saved, school: 1, updatedAt: T0 - 1 };
    await NS.resyncPrayerNotifications();
    ok((await SS.getSchoolPreference()) === 0, 'older account settings do not overwrite newer local ones');
    ok(account.onboarding.prayerCalculation.school === 0, 'newer local settings pushed over older account data');
    console.log('  · newest change wins (older account data is replaced, not applied)');

    // d) Change made on another phone (newer) is picked up
    FAKE_NOW += 60e3;
    account.onboarding.prayerCalculation = { ...account.onboarding.prayerCalculation, school: 1, method: 'auto', updatedAt: FAKE_NOW };
    await NS.resyncPrayerNotifications();
    ok((await SS.getSchoolPreference()) === 1 && (await SS.getCalculationMethod()) === 'auto', 'newer change from another phone is applied');
    console.log('  · a newer change from another phone is applied here');

    // e) Different account signs in on this phone: that account's settings win
    auth.currentUser = { uid: 'user-b' };
    account.onboarding.prayerCalculation = { school: 0, method: 'ISNA', highLatitudeRule: 'auto', adjustments: {}, updatedAt: T0 - 5000 };
    await NS.resyncPrayerNotifications();
    ok((await SS.getSchoolPreference()) === 0 && (await SS.getCalculationMethod()) === 'ISNA', 'switching account loads that account\'s settings even if older');
    console.log('  · signing in with another account loads that account\'s settings');

    // f) Existing user who set Hanafi before this feature (no sync stamp, account empty) → backed up
    resetDevice();
    auth.currentUser = { uid: 'user-c' };
    account.onboarding = null;
    setPrayerSettings('athan');
    await SS.saveLocation(city.lat, city.lng);
    await SS.saveSchoolPreference(1);
    await NS.resyncPrayerNotifications();
    ok(account.onboarding.prayerCalculation?.school === 1, 'existing local Hanafi choice is backed up to the account');
    console.log('  · existing users\' saved choices are backed up on first run');

    // g) Untouched defaults are not written to the account
    resetDevice();
    auth.currentUser = { uid: 'user-d' };
    account.onboarding = null;
    setPrayerSettings('athan');
    await SS.saveLocation(city.lat, city.lng);
    await NS.resyncPrayerNotifications();
    ok(!account.onboarding.prayerCalculation, 'defaults are not written to the account');

    // h) Bad account data is sanitised
    resetDevice();
    auth.currentUser = { uid: 'user-e' };
    account.onboarding = null;
    setPrayerSettings('athan');
    account.onboarding.prayerCalculation = { school: 7, method: 'NOT_A_METHOD', highLatitudeRule: 'weird', adjustments: { fajr: 999, isha: 'x' }, updatedAt: T0 };
    await SS.saveLocation(city.lat, city.lng);
    await NS.resyncPrayerNotifications();
    const bad = await SS.getPrayerCalculationPrefs();
    ok(bad.school === null && bad.method === 'auto' && bad.highLatitudeRule === 'auto' && bad.adjustments.fajr === 60 && bad.adjustments.isha === 0,
        `invalid account data is sanitised (got ${JSON.stringify(bad)})`);
    console.log('  · invalid account data is rejected/clamped');

    // i) Signed out: nothing is read or written
    resetDevice();
    auth.currentUser = null;
    const r = await PTS.syncSettingsFromAccount({ prayerCalculation: { school: 1, method: 'MWL', updatedAt: T0 } });
    ok(!r.changed && (await SS.getSchoolPreference()) === null, 'no sync when signed out');
    unsubscribe();
}

// ─────────────────────────────────────────────────────────────
// 3. Home-screen widgets
// ─────────────────────────────────────────────────────────────
console.log('\n3. Home-screen widgets\n');
{
    const KOTLIN_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/; // WidgetData.kt parse pattern
    /** The widgets' own rule: first schedule entry strictly after `t`. */
    const widgetShows = (payload, t) => (payload.nextSalah.schedule || []).find((x) => RealDate.parse(x.targetDateString) > t);

    const replay = (label, payload, city, school, fromMs, hours) => {
        const truth = groundTruth(city, school);
        const all = truth.flatMap((d) => PRAYERS.map((p) => ({ p, at: d.instants[p].getTime() }))).sort((a, b) => a.at - b.at);
        const schedule = payload.nextSalah.schedule || [];
        ok(schedule.length >= 30, `${label}: widget schedule has only ${schedule.length} entries (need ~7 days)`);
        ok(schedule.every((x) => KOTLIN_ISO.test(x.targetDateString)), `${label}: schedule dates not in the format the Android widget parses`);
        ok(schedule.every((x, i) => i === 0 || RealDate.parse(x.targetDateString) > RealDate.parse(schedule[i - 1].targetDateString)), `${label}: schedule not strictly in time order`);
        ok(schedule.every((x) => !/sunrise/i.test(x.name)), `${label}: Sunrise listed as a salah`);
        let steps = 0;
        for (let t = fromMs; t < fromMs + hours * 3600e3; t += 10 * 60e3) {
            const shown = widgetShows(payload, t);
            const expected = all.find((x) => x.at > t);
            steps++;
            const expectedTime = TimeModule.formatHHMM(new RealDate(expected.at), city.tz);
            if (!shown || shown.name !== expected.p || RealDate.parse(shown.targetDateString) !== expected.at || shown.timeString !== expectedTime) {
                ok(false, `${label} at ${new RealDate(t).toISOString()}: widget shows ${shown?.name} ${shown?.timeString}, expected ${expected.p} ${expectedTime}`);
                return steps;
            }
        }
        ok(true, label);
        return steps;
    };

    const WIDGET_SCENARIOS = [
        ['London', '2027-03-26T20:00:00Z', 'across UK clocks going forward'],
        ['London', '2027-10-29T05:00:00Z', 'across UK clocks going back'],
        ['New York', '2027-03-12T10:00:00Z', 'across US clocks going forward'],
        ['Karachi', '2026-11-13T03:00:00Z', 'Hanafi region'],
    ];
    for (const [cityName, nowIso, note] of WIDGET_SCENARIOS) {
        const city = CITIES[cityName];
        process.env.TZ = city.tz;
        let steps = 0;
        for (const platform of ['android']) {
            for (const school of [0, 1, null]) {
                resetDevice();
                widgetPayloads.length = 0;
                FAKE_NOW = RealDate.parse(nowIso);
                globalThis.__platform = platform;
                auth.currentUser = { uid: 'widget-user' };
                account.onboarding = null;
                setPrayerSettings('athan');
                await SS.saveLocation(city.lat, city.lng);
                if (school !== null) await SS.saveSchoolPreference(school);
                const effective = school ?? city.defaultSchool;
                const label = `${cityName}/${school === null ? 'default' : school ? 'Hanafi' : 'Standard'}`;

                // Foreground: what HomeScreen sends (today's timings + timezone)
                const today = await PTS.getCompletePrayerData(city.lat, city.lng);
                await WidgetService.updateWidgetData({
                    nextSalah: { name: today.nextPrayer, timeString: today.nextPrayerTime },
                    prayerTimings: today.timings,
                    timezone: today.timezone,
                });
                const payload = widgetPayloads.at(-1);
                ok(!!payload, `${label}: no widget payload written`);
                if (payload) steps += replay(`${label} (app open)`, payload, city, effective, FAKE_NOW, 6 * 24);

                // Background refresh two days later (push-triggered), cache expired
                FAKE_NOW += 2 * 86400e3;
                widgetPayloads.length = 0;
                await WidgetService.updateWidgetDataFromFirestore();
                const bg = widgetPayloads.at(-1);
                ok(!!bg && (bg.nextSalah.schedule || []).length >= 30, `${label}: background refresh on a later day lost the prayer schedule`);
                if (bg) steps += replay(`${label} (background, +2 days)`, bg, city, effective, FAKE_NOW, 24);
            }
        }
        console.log(`  · ${cityName.padEnd(9)} ${note}: widget replayed at ${steps} moments`);
    }
}

console.log(failures ? `\n${failures} of ${checks} check(s) FAILED\n` : `\nAll ${checks} notification, sync & widget checks passed\n`);
process.exit(failures ? 1 : 0);
