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
    if (name === './PrayerTimeService' || name === './src/services/PrayerTimeService') return PrayerTimeServiceModule;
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
    London: { lat: 51.5074, lng: -0.1278, tz: 'Europe/London', method: 'MOONSIGHTING', defaultSchool: 0, place: 'London, GB' },
    Karachi: { lat: 24.8607, lng: 67.0011, tz: 'Asia/Karachi', method: 'KARACHI', defaultSchool: 1, place: 'Karachi, PK' },
    'New York': { lat: 40.7128, lng: -74.006, tz: 'America/New_York', method: 'ISNA', defaultSchool: 0, place: 'New York, US' },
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

/** "Fajr Prayer" / "Fajr Reminder" / "Sunrise", from the notification's data (not its wording). */
const notifLabel = (n) => {
    const { prayer, notifType } = n.content.data || {};
    if (notifType === 'sunrise') return 'Sunrise';
    const name = { fajr: 'Fajr', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' }[prayer];
    return `${name} ${notifType === 'reminder' ? 'Reminder' : 'Prayer'}`;
};

/** "7:24 am" at the city's local time, worked out independently of the app's formatter. */
const clock12 = (t, tz) => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new RealDate(t));
    const h = Number(parts.find((x) => x.type === 'hour').value);
    const m = parts.find((x) => x.type === 'minute').value;
    return `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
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
    // Sunrise: one per day at the exact sunrise time, always the beep (system) sound
    const sunriseAt = new Set(truth.map((d) => d.instants.Sunrise.getTime()));
    const sunriseNotifs = Notifications.scheduled.filter((n) => n.content.data.notifType === 'sunrise');
    ok(sunriseNotifs.length >= 5, `${label}: only ${sunriseNotifs.length} Sunrise notifications booked`);
    for (const n of sunriseNotifs) {
        const t = new RealDate(n.trigger.date).getTime();
        ok(sunriseAt.has(t), `${label}: Sunrise notification at ${new RealDate(t).toISOString()} is not at sunrise`);
        ok(!isAthan(n) && n.content.sound === true, `${label}: Sunrise notification must use the beep sound (sound=${n.content.sound})`);
        // Wording requested by the client: "Sunrise at 7:24 am" / "🕌 View prayer times in London, GB"
        ok(n.content.title === `Sunrise at ${clock12(t, city.tz)}`, `${label}: Sunrise title "${n.content.title}", expected "Sunrise at ${clock12(t, city.tz)}"`);
        ok(n.content.body === `🕌 View prayer times in ${city.place}`, `${label}: Sunrise text "${n.content.body}", expected "🕌 View prayer times in ${city.place}"`);
        if (globalThis.__platform === 'android') ok(n.trigger.channelId === 'ajr_beep_v6', `${label}: Sunrise on channel ${n.trigger.channelId}, expected the beep channel`);
    }
    if (mode === 'beep') for (const n of Notifications.scheduled) ok(!isAthan(n) && n.content.sound === true, `${label}: beep uses the athan sound`);
    if (mode === 'athan') ok(starts.every(isAthan), `${label}: athan-mode prayer notification without athan sound`);
    if (globalThis.__platform === 'android') {
        ok(Notifications.channels.get('ajr_athan_v6')?.sound === 'azan_android.mp3', `${label}: athan channel sound`);
        ok(Notifications.channels.has('ajr_beep_v6') && Notifications.channels.get('ajr_beep_v6').sound === undefined, `${label}: beep channel must use the system sound`);
    }
    return { starts: starts.length, reminders: reminders.length + sunriseNotifs.length };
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
        const WIDGET_ITEMS = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
        const all = truth.flatMap((d) => WIDGET_ITEMS.map((p) => ({ p, at: d.instants[p].getTime() }))).sort((a, b) => a.at - b.at);
        const schedule = payload.nextSalah.schedule || [];
        ok(schedule.length >= 30, `${label}: widget schedule has only ${schedule.length} entries (need ~7 days)`);
        ok(schedule.every((x) => KOTLIN_ISO.test(x.targetDateString)), `${label}: schedule dates not in the format the Android widget parses`);
        ok(schedule.every((x, i) => i === 0 || RealDate.parse(x.targetDateString) > RealDate.parse(schedule[i - 1].targetDateString)), `${label}: schedule not strictly in time order`);
        ok(schedule.some((x) => x.name === 'Sunrise'), `${label}: Sunrise missing from the widget's "next" list`);
        ok(schedule.every((x, i) => x.name !== 'Sunrise' || (schedule[i - 1]?.name ?? 'Fajr') === 'Fajr'), `${label}: Sunrise not right after Fajr in the widget list`);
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

// ─────────────────────────────────────────────────────────────
// 4. Notifications are never lost (app start, return to the app, offline)
// ─────────────────────────────────────────────────────────────
console.log('\n4. Prayer notifications stay booked through everyday use\n');
{
    const queued = () => Notifications.scheduled.filter((n) => n.content.data?.type === 'prayer');
    const upcoming = (ms = 864e5) => queued().filter((n) => {
        const t = new RealDate(n.trigger.date).getTime();
        return t > FAKE_NOW && t <= FAKE_NOW + ms;
    });
    const duplicates = () => {
        const keys = queued().map((n) => `${n.content.title}@${new RealDate(n.trigger.date).getTime()}`);
        return keys.length - new Set(keys).size;
    };
    const realGetInfo = FirebaseStub.getOnboardingInfo;
    const offline = () => { FirebaseStub.getOnboardingInfo = async () => { throw new Error('unavailable'); }; };
    const online = () => { FirebaseStub.getOnboardingInfo = realGetInfo; };
    const signedIn = () => { auth.currentUser = { uid: 'user-a' }; };

    // The app's real start-up routine (App.js → bootstrapNotifications), run as
    // the phone does on launch and on every return to the app.
    const { waitForAuthRestored } = await import(`${SRC}services/startupRoute.js`);
    let authRestore = null; // { user, delayMs }: Firebase still restoring the sign-in
    const authFacade = {
        get currentUser() { return auth.currentUser; },
        onAuthStateChanged(cb) {
            if (authRestore) {
                const { user, delayMs } = authRestore;
                const timer = setTimeout(() => { auth.currentUser = user; authRestore = null; cb(user); }, delayMs);
                return () => clearTimeout(timer);
            }
            cb(auth.currentUser);
            return () => { };
        },
    };
    const appOpen = await (async () => {
        const { readFileSync } = await import('node:fs');
        const app = readFileSync(new URL('../../App.js', import.meta.url), 'utf8');
        const body = app.slice(app.indexOf('async function bootstrapNotifications'), app.indexOf('export default function App'));
        const factory = new Function('NotificationService', 'FirebaseService', 'StorageService', 'require', 'auth', 'waitForAuthRestored', 'HijriCorrection',
            `${body}\nreturn bootstrapNotifications;`);
        // Islamic-date correction (remote config): none here; verify-seasons tests it
        const hijriCorrection = { ready: async () => { }, refresh: async () => { } };
        return factory(NS, FirebaseStub, SS, globalThis.require, () => authFacade, waitForAuthRestored, hijriCorrection);
    })();
    /** Open the app while Firebase is still restoring the sign-in. */
    const openBeforeSignIn = async () => {
        auth.currentUser = null;
        authRestore = { user: { uid: 'user-a' }, delayMs: 30 };
        await appOpen();
        await new Promise((r) => setTimeout(r, 40));
        signedIn();
    };

    const city = CITIES.London;
    process.env.TZ = city.tz;
    globalThis.__platform = 'ios';
    const setupLondon = async () => {
        resetDevice();
        online(); signedIn();
        FAKE_NOW = RealDate.parse('2026-11-14T21:30:00Z'); // evening before the client's report
        account.onboarding = null;
        setPrayerSettings('athan');
        await SS.saveLocation(city.lat, city.lng);
        await NS.resyncPrayerNotifications(); // e.g. Home screen sync
    };
    const named = [];
    const scenario = async (title, fn) => {
        await setupLondon();
        const before = upcoming().length;
        const result = await fn();
        const after = upcoming().length;
        // 5 prayers + 5 reminders + Sunrise
        const pass = before === 11 && after === 11 && duplicates() === 0 && (result?.extra ?? true);
        ok(pass, `${title}: next 24 h had ${before} → ${after} notifications (expected 11), ${duplicates()} duplicates`);
        named.push(`${pass ? '✓' : '✗'} ${title}`);
    };

    await scenario('London, app reopened while offline', async () => { offline(); await appOpen(); online(); });
    await scenario('London, app opened before sign-in is restored', openBeforeSignIn);
    await scenario('London, account read without prayer settings', async () => {
        const saved = account.onboarding.prayer; account.onboarding.prayer = undefined;
        await appOpen(); account.onboarding.prayer = saved;
    });
    await scenario('London, app start + Home screen + settings change at the same moment', async () => {
        await Promise.all([appOpen(), NS.resyncPrayerNotifications(), PTS.applySettingsChange(), NS.resyncPrayerNotifications()]);
    });
    await scenario('London, prayer times cannot be calculated (no location)', async () => {
        await store.delete('@ajr_user_location');
        await appOpen();
    });
    await scenario('London, Asr changed to Hanafi offline', async () => {
        offline();
        await SS.saveSchoolPreference(1);
        await PTS.applySettingsChange();
        online();
        const asr = upcoming().find((n) => n.content.title.includes('Asr Prayer'));
        const truth = (await PTS.getPrayerTimesForDate(city.lat, city.lng, new Date(FAKE_NOW + 864e5 / 2))).instants.Asr;
        return { extra: !!asr && Math.abs(new RealDate(asr.trigger.date) - truth) < 1000 };
    });
    {
        // Turning a prayer off on the Notifications screen takes effect even offline
        await setupLondon();
        offline();
        const p = { enabled: true, soundMode: 'athan', reminderEnabled: true };
        await NS.schedulePrayerNotifications({ fajr: { ...p, enabled: false }, dhuhr: p, asr: p, maghrib: p, isha: p });
        await appOpen(); // later app open, still offline: uses the saved choices
        online();
        const fajr = upcoming().filter((n) => n.content.title.includes('Fajr'));
        const pass = fajr.length === 0 && upcoming().length === 9;
        ok(pass, `Fajr turned off offline: ${fajr.length} Fajr notifications left, ${upcoming().length} in next 24 h (expected 0 and 9: 4 prayers, 4 reminders, Sunrise)`);
        named.push(`${pass ? '✓' : '✗'} London, a prayer turned off while offline stays off`);
    }
    {
        // Sign-out stops the account's notifications; another account never inherits them
        await setupLondon();
        await NS.clearPrayerNotificationsForSignOut?.(); // (missing before the fix)
        auth.currentUser = null;
        offline();
        await appOpen();
        const afterSignOut = queued().length;
        await appOpen();
        auth.currentUser = { uid: 'user-b' };
        await appOpen();
        online(); signedIn();
        const pass = afterSignOut === 0 && queued().length === 0;
        ok(pass, `sign-out: ${afterSignOut} prayer notifications left after sign-out, ${queued().length} after another account opened the app offline (expected 0, 0)`);
        named.push(`${pass ? '✓' : '✗'} Sign-out removes prayer notifications; another account never gets them`);
    }
    for (const line of named) console.log(`  ${line}`);

    // ── A week of real use around the world ──────────────────────────────
    // Every 10 minutes: each prayer start and each "20 minutes left" reminder
    // in the next 24 h must be booked at its exact time. The app is opened
    // 1–4 times a day at random moments, in random conditions.
    const WORLD = [
        ['London', 51.5074, -0.1278, 'Europe/London'],
        ['Birmingham', 52.4862, -1.8904, 'Europe/London'],
        ['Paris', 48.8566, 2.3522, 'Europe/Paris'],
        ['Oslo', 59.9139, 10.7522, 'Europe/Oslo'],
        ['Istanbul', 41.0082, 28.9784, 'Europe/Istanbul'],
        ['Cairo', 30.0444, 31.2357, 'Africa/Cairo'],
        ['Casablanca', 33.5731, -7.5898, 'Africa/Casablanca'],
        ['Johannesburg', -26.2041, 28.0473, 'Africa/Johannesburg'],
        ['Makkah', 21.3891, 39.8579, 'Asia/Riyadh'],
        ['Dubai', 25.2048, 55.2708, 'Asia/Dubai'],
        ['Tehran', 35.6892, 51.389, 'Asia/Tehran'],
        ['Karachi', 24.8607, 67.0011, 'Asia/Karachi'],
        ['Delhi', 28.6139, 77.209, 'Asia/Kolkata'],
        ['Dhaka', 23.8103, 90.4125, 'Asia/Dhaka'],
        ['Kuala Lumpur', 3.139, 101.6869, 'Asia/Kuala_Lumpur'],
        ['Jakarta', -6.2088, 106.8456, 'Asia/Jakarta'],
        ['Sydney', -33.8688, 151.2093, 'Australia/Sydney'],
        ['Auckland', -36.8485, 174.7633, 'Pacific/Auckland'],
        ['New York', 40.7128, -74.006, 'America/New_York'],
        ['Toronto', 43.6532, -79.3832, 'America/Toronto'],
        ['Los Angeles', 34.0522, -118.2437, 'America/Los_Angeles'],
        ['São Paulo', -23.5505, -46.6333, 'America/Sao_Paulo'],
    ];
    // Windows: the client's report date, and weeks containing clock changes
    // (US 14 Mar, Europe 28 Mar, Sydney/Auckland 4 Apr 2027)
    const WINDOWS = ['2026-11-13T00:00:00Z', '2027-03-10T00:00:00Z', '2027-03-25T00:00:00Z', '2027-04-01T00:00:00Z'];
    const ENDS = { Fajr: 'Sunrise', Dhuhr: 'Asr', Asr: 'Maghrib', Maghrib: 'Isha' };
    let seed = 20261115;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

    const KEYS = { Fajr: 'fajr', Dhuhr: 'dhuhr', Asr: 'asr', Maghrib: 'maghrib', Isha: 'isha' };
    const MODES = ['athan', 'beep', 'vibration', 'silent'];
    const randomPrefs = () => {
        const prefs = {};
        for (const k of Object.values(KEYS)) {
            prefs[k] = { enabled: rand() < 0.6, reminderEnabled: rand() < 0.5, soundMode: MODES[Math.floor(rand() * MODES.length)] };
        }
        // Sunrise: never chosen (follows the prayers), or switched on / off
        const r = rand();
        prefs.sunrise = r < 0.3 ? {} : { enabled: r < 0.7 };
        return prefs;
    };
    /** What the user chose must decide each notification's sound (and Android channel). */
    const soundProblem = (n, prefs) => {
        const key = n.content.data.prayer;
        const mode = key === 'sunrise' ? 'beep' : prefs[key].soundMode;
        const isStart = n.content.data.notifType === 'start' || key === 'sunrise';
        const effective = isStart ? mode : (mode === 'silent' || mode === 'vibration' ? mode : 'alerts');
        const sound = n.content.sound;
        const soundOk = effective === 'athan' ? typeof sound === 'string' && sound.startsWith('azan')
            : effective === 'vibration' || effective === 'silent' ? sound === false
                : sound === true;
        const channelOk = globalThis.__platform !== 'android' || n.trigger.channelId === `ajr_${effective}_v6`;
        return soundOk && channelOk ? null : `"${n.content.title}" sound=${sound} channel=${n.trigger.channelId} but ${key} is set to ${mode}`;
    };

    const runWorld = async ({ randomChoices }) => {
        let stepsChecked = 0;
        let eventsChecked = 0;
        let opens = 0;
        let changes = 0;
        let worldFailures = 0;
        let offChecked = 0;
        for (const [name, lat, lng, tz] of WORLD) {
            for (const windowStart of WINDOWS) {
                process.env.TZ = tz;
                globalThis.__platform = rand() < 0.5 ? 'ios' : 'android';
                resetDevice();
                online(); signedIn();
                FAKE_NOW = RealDate.parse(windowStart);
                account.onboarding = null;
                setPrayerSettings('athan');
                let prefs = { fajr: {}, dhuhr: {}, asr: {}, maghrib: {}, isha: {} };
                for (const k of Object.keys(prefs)) prefs[k] = { ...account.onboarding.prayer[k] };
                if (randomChoices) {
                    prefs = randomPrefs();
                    account.onboarding.prayer = { ...prefs, soundMode: prefs.fajr.soundMode };
                }
                await SS.saveLocation(lat, lng);

                // Every possible notification for the whole window (+ margin)
                const candidates = [];
                for (let k = -1; k < 10; k++) {
                    const d = new Date(FAKE_NOW); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + k);
                    const day = await PTS.getPrayerTimesForDate(lat, lng, d);
                    for (const p of PRAYERS) {
                        const start = day.instants[p].getTime();
                        candidates.push({ t: start, title: `${p} Prayer`, key: KEYS[p], type: 'start' });
                        if (p === 'Fajr') candidates.push({ t: day.instants.Sunrise.getTime(), title: 'Sunrise', key: 'sunrise', type: 'sunrise' });
                        const end = ENDS[p] ? day.instants[ENDS[p]].getTime() : day.nextFajrAt && new RealDate(day.nextFajrAt).getTime();
                        if (end && end - 20 * 60e3 > start) candidates.push({ t: end - 20 * 60e3, title: `${p} Reminder`, key: KEYS[p], type: 'reminder' });
                    }
                }
                const wanted = (c) => c.key === 'sunrise'
                    ? NS.isSunriseOn(prefs)
                    : prefs[c.key].enabled && (c.type === 'start' || prefs[c.key].reminderEnabled);

                await appOpen(); // first open (onboarding)
                const endAt = FAKE_NOW + 7 * 864e5;
                let nextOpenAt = FAKE_NOW + (2 + rand() * 20) * 3600e3;
                let firstProblem = null;
                const problem = (msg) => { if (!firstProblem) firstProblem = `${msg} (at ${new RealDate(FAKE_NOW).toISOString()})`; };
                for (; FAKE_NOW < endAt; FAKE_NOW += 10 * 60e3) {
                    // Delivered notifications leave the queue
                    for (let i = Notifications.scheduled.length - 1; i >= 0; i--) {
                        if (new RealDate(Notifications.scheduled[i].trigger.date).getTime() <= FAKE_NOW) Notifications.scheduled.splice(i, 1);
                    }
                    if (FAKE_NOW >= nextOpenAt) {
                        opens++;
                        const r = rand();
                        if (r < 0.25) { offline(); await appOpen(); online(); }                     // no internet
                        else if (r < 0.45) await openBeforeSignIn();                                // cold launch
                        else if (r < 0.65) await Promise.all([appOpen(), NS.resyncPrayerNotifications()]); // + Home screen sync
                        else await appOpen();
                        if (randomChoices && rand() < 0.35) {
                            // User changes their choices on the Notifications screen (sometimes offline)
                            changes++;
                            prefs = randomPrefs();
                            account.onboarding.prayer = { ...prefs, soundMode: prefs.fajr.soundMode }; // Firestore applies it locally at once
                            const wasOffline = rand() < 0.4;
                            if (wasOffline) offline();
                            await NS.schedulePrayerNotifications({ ...prefs });
                            if (wasOffline) online();
                        }
                        nextOpenAt = FAKE_NOW + (4 + rand() * 20) * 3600e3; // 1–4 opens a day, sometimes a gap
                    }
                    stepsChecked++;
                    const inWindow = (t) => t > FAKE_NOW && t <= FAKE_NOW + 864e5;
                    const upcomingQueued = queued().filter((n) => inWindow(new RealDate(n.trigger.date).getTime()));
                    const booked = new Map(upcomingQueued.map((n) => [`${notifLabel(n)}@${new RealDate(n.trigger.date).getTime()}`, n]));
                    const allowed = new Set();
                    for (const c of candidates) {
                        if (!inWindow(c.t)) continue;
                        const id = `${c.title}@${c.t}`;
                        if (wanted(c)) {
                            allowed.add(id);
                            eventsChecked++;
                            if (!booked.has(id)) problem(`${c.title} at ${new RealDate(c.t).toISOString()} is on but not booked`);
                        } else {
                            offChecked++;
                        }
                    }
                    for (const [id, n] of booked) {
                        if (!allowed.has(id)) problem(`${id} is booked but ${n.content.data.prayer} ${n.content.data.notifType === 'start' ? 'notifications are' : 'reminder is'} off (or not at a prayer time)`);
                        else {
                            const sp = soundProblem(n, prefs); if (sp) problem(sp);
                            if (n.content.data.notifType === 'sunrise') {
                                const want = `Sunrise at ${clock12(new RealDate(n.trigger.date).getTime(), tz)}`;
                                if (n.content.title !== want || !n.content.body.startsWith('🕌 View prayer times')) problem(`Sunrise reads "${n.content.title} / ${n.content.body}", expected "${want} / 🕌 View prayer times…"`);
                            }
                        }
                    }
                    // iOS keeps at most 64 pending: ≤ 61 prayer + 2 repeating ring reminders + 1 White Days
                    if (queued().length > 61 || Notifications.scheduled.length > 64 || duplicates() > 0) {
                        problem(`${queued().length} queued, ${duplicates()} duplicates`);
                    }
                }
                if (firstProblem) worldFailures++;
                ok(!firstProblem, `${name} (${windowStart.slice(0, 10)}${randomChoices ? ', random choices' : ''}): ${firstProblem}`);
            }
        }
        online(); signedIn();
        return { stepsChecked, eventsChecked, opens, changes, worldFailures, offChecked };
    };

    {
        const r = await runWorld({ randomChoices: false });
        console.log(`  · All prayers on — ${WORLD.length} cities × ${WINDOWS.length} weeks, ${r.opens} app opens (offline, before sign-in, simultaneous): ` +
            `${r.eventsChecked} upcoming notifications checked at ${r.stepsChecked} moments${r.worldFailures ? `, ${r.worldFailures} weeks with a problem` : ', none missing or late'}`);
    }
    {
        const r = await runWorld({ randomChoices: true });
        console.log(`  · Random choices — same cities and weeks, each prayer on/off, reminder on/off, athan/beep/vibrate/silent, ` +
            `changed ${r.changes} times on the Notifications screen (some offline): ${r.eventsChecked} switched-on notifications checked booked, ` +
            `${r.offChecked} switched-off ones checked not booked${r.worldFailures ? `, ${r.worldFailures} weeks with a problem` : ', every one right, with the chosen sound'}`);
    }
}

// ─────────────────────────────────────────────────────────────
// 5. Warning when the phone's settings block prayer notifications
// ─────────────────────────────────────────────────────────────
console.log('\n5. Warning when phone settings block prayer notifications\n');
{
    const lines = [];
    const expectWarning = async (title, platform, setup, reason) => {
        resetDevice();
        globalThis.__platform = platform;
        Object.assign(Notifications.permission, { status: 'granted', ios: { allowsAlert: true } });
        await NS.setupChannels();
        await setup();
        const problem = await NS.getDeliveryProblem();
        const pass = (problem?.reason ?? null) === reason;
        ok(pass, `${title}: got ${problem?.reason ?? 'no warning'}, expected ${reason ?? 'no warning'}`);
        lines.push(`${pass ? '✓' : '✗'} ${title} → ${reason ? `"${problem?.title}"` : 'no warning'}`);
        return problem;
    };
    const prayers = (overrides = {}) => {
        const p = { enabled: true, soundMode: 'athan', reminderEnabled: true };
        return { fajr: p, dhuhr: p, asr: p, maghrib: p, isha: p, ...overrides };
    };
    const save = (settings) => SS.savePrayerNotificationSettings(settings, 'user-a');
    const blockChannel = (id) => Notifications.channels.set(id, { ...Notifications.channels.get(id), importance: Notifications.AndroidImportance.NONE });
    const off = { enabled: false, soundMode: 'athan', reminderEnabled: false };

    await expectWarning('Everything allowed (iPhone)', 'ios', () => save(prayers()), null);
    await expectWarning('Everything allowed (Android)', 'android', () => save(prayers()), null);
    await expectWarning('Notifications off for AJR (iPhone)', 'ios', async () => { await save(prayers()); Notifications.permission.status = 'denied'; }, 'off');
    await expectWarning('Notifications off for AJR (Android)', 'android', async () => { await save(prayers()); Notifications.permission.status = 'denied'; }, 'off');
    await expectWarning('Never asked for permission', 'ios', async () => { await save(prayers()); Notifications.permission.status = 'undetermined'; }, 'not-asked');
    await expectWarning('iPhone: allowed but Lock Screen, Centre and Banners off', 'ios', async () => { await save(prayers()); Notifications.permission.ios.allowsAlert = false; }, 'hidden');
    {
        const p = await expectWarning('Android: "Athan Alert" category turned off', 'android', async () => { await save(prayers()); blockChannel('ajr_athan_v6'); }, 'category-off');
        ok(!!p?.message.includes('Athan Alert'), `category warning names the category: ${p?.message}`);
    }
    await expectWarning('Android: reminder category off while reminders are on', 'android', async () => { await save(prayers()); blockChannel('ajr_alerts_v6'); }, 'category-off');
    await expectWarning('Android: reminder category off but no reminders chosen', 'android', async () => {
        const p = { enabled: true, soundMode: 'athan', reminderEnabled: false };
        await save({ fajr: p, dhuhr: p, asr: p, maghrib: p, isha: p }); blockChannel('ajr_alerts_v6');
    }, null);
    await expectWarning('Android: beep category off but every prayer uses athan and Sunrise is off', 'android', async () => {
        await save(prayers({ sunrise: { enabled: false } })); blockChannel('ajr_beep_v6');
    }, null);
    {
        const p = await expectWarning('Android: beep category off while Sunrise is on', 'android', async () => { await save(prayers()); blockChannel('ajr_beep_v6'); }, 'category-off');
        ok(!!p?.message.includes('Prayer Beep'), `Sunrise warning names the beep category: ${p?.message}`);
    }
    await expectWarning('All prayers switched off (nothing to warn about)', 'ios', async () => {
        await save({ fajr: off, dhuhr: off, asr: off, maghrib: off, isha: off }); Notifications.permission.status = 'denied';
    }, null);
    await expectWarning('Notification choices not set up yet', 'ios', async () => { Notifications.permission.status = 'denied'; }, null);
    Object.assign(Notifications.permission, { status: 'granted', ios: { allowsAlert: true } });
    for (const line of lines) console.log(`  ${line}`);
}

// ─────────────────────────────────────────────────────────────
// 6. Sunrise as "next" (Home and Prayer Times) and how far ahead is booked
// ─────────────────────────────────────────────────────────────
console.log('\n6. Sunrise shown as next after Fajr; booking horizon\n');
{
    const { readFileSync } = await import('node:fs');
    for (const [file, label] of [['screens/HomeScreen.js', 'Home "Upcoming" card'], ['screens/MyHub/PrayerTimesScreen.js', 'Prayer Times countdown']]) {
        const src = readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8');
        ok(/getStatusForData\(prayerData, (new Date\(\)|now), \{ includeSunrise: true \}\)/.test(src), `${label} must include Sunrise as next`);
        console.log(`  ✓ ${label} uses Fajr → Sunrise → Dhuhr`);
    }
    {
        // Home card wording: "Upcoming : Sunrise" but "Upcoming Prayer : Dhuhr"
        const home = readFileSync(new URL('../../src/screens/HomeScreen.js', import.meta.url), 'utf8');
        ok(home.includes("{displayData.nextPrayer === 'Sunrise' ? 'Upcoming' : 'Upcoming Prayer'} : {displayData.nextPrayer}"),
            'Home card must say "Upcoming" for Sunrise and "Upcoming Prayer" for prayers');
        console.log('  ✓ Home card says "Upcoming : Sunrise" and "Upcoming Prayer : <prayer>"');
    }
    {
        // Widgets use the same wording rule: "Next" for Sunrise, "Next Prayer" / "Next Salah" for prayers
        const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
        const swift = read('targets/widget/AJRWidgetViews.swift');
        const swiftLabels = swift.match(/Text\(data\.name == "Sunrise" \? "Next" : "Next Prayer"\)/g) || [];
        ok(swiftLabels.length === 2 && !/Text\("Next( Prayer)?"\)/.test(swift), `iPhone widgets: ${swiftLabels.length} of 2 labels follow the Sunrise rule`);
        const layouts = ['widget_next_salah_small', 'widget_next_salah_medium', 'widget_combined_medium', 'widget_combined_large'];
        for (const l of layouts) {
            const xml = read(`targets/android-widget/res/layout/${l}.xml`);
            ok(/android:id="@\+id\/salah_label"\s+android:text="Next Salah"/.test(xml), `Android ${l}: label needs id salah_label (default "Next Salah")`);
        }
        for (const [f, n] of [['NextSalahWidgetProvider.kt', 1], ['CombinedWidgetProvider.kt', 2]]) {
            const kt = read(`targets/android-widget/src/com/my/AJR/android/widget/${f}`);
            const names = (kt.match(/setTextViewText\(R\.id\.salah_name,/g) || []).length;
            const labels = (kt.match(/setTextViewText\(R\.id\.salah_label, if \(data\.nextSalah\.name == "Sunrise"\) "Next" else "Next Salah"\)/g) || []).length;
            ok(names === n && labels === n, `Android ${f}: ${labels} of ${names} name updates also set the label`);
        }
        console.log('  ✓ Widgets say "Next" for Sunrise and "Next Prayer" (iPhone) / "Next Salah" (Android) for prayers');
    }

    const ORDER = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
    let moments = 0;
    const places = [['London', 51.5074, -0.1278, 'Europe/London'], ['Makkah', 21.3891, 39.8579, 'Asia/Riyadh'], ['Sydney', -33.8688, 151.2093, 'Australia/Sydney'], ['New York', 40.7128, -74.006, 'America/New_York']];
    for (const [name, lat, lng, tz] of places) {
        process.env.TZ = tz;
        resetDevice();
        FAKE_NOW = RealDate.parse('2026-11-19T00:00:00Z');
        const d = new Date(FAKE_NOW); d.setHours(12, 0, 0, 0);
        const day = await PTS.getPrayerTimesForDate(lat, lng, d);
        const prayerData = { timings: day.timings, timezone: day.timezone, instants: day.instants, nextFajrAt: day.nextFajrAt, previousIshaAt: day.previousIshaAt };
        const seq = [...ORDER.map((p) => ({ p, at: day.instants[p].getTime() })), { p: 'Fajr', at: new RealDate(day.nextFajrAt).getTime() }];
        let firstWrong = null;
        // every 5 minutes from today's Fajr until local midnight (the app loads the new day then)
        const midnight = new Date(d); midnight.setHours(24, 0, 0, 0);
        for (let t = day.instants.Fajr.getTime(); t < Math.min(seq[seq.length - 1].at, midnight.getTime()); t += 5 * 60e3) {
            FAKE_NOW = t; moments++;
            const { next, current } = PTS.getStatusForData(prayerData, new Date(t), { includeSunrise: true });
            const expected = seq.find((x) => x.at > t);
            if ((next?.name !== expected.p || next.at.getTime() !== expected.at) && !firstWrong) {
                firstWrong = `at ${new RealDate(t).toISOString()} next is ${next?.name}, expected ${expected.p}`;
            }
            // Prayer-completion logic is unchanged: Sunrise is never the "current" prayer
            const legacy = PTS.getStatusForData(prayerData, new Date(t));
            if (legacy.current?.name === 'Sunrise' && !firstWrong) firstWrong = 'Sunrise reported as current prayer';
        }
        ok(!firstWrong, `${name}: ${firstWrong}`);
        console.log(`  ${firstWrong ? '✗' : '✓'} ${name}: next is Fajr → Sunrise → Dhuhr → Asr → Maghrib → Isha → next Fajr at every 5-minute step until midnight`);
    }

    // Booking horizon with everything on (the iPhone keeps 64 pending notifications)
    process.env.TZ = 'Europe/London';
    resetDevice();
    auth.currentUser = { uid: 'user-a' };
    FAKE_NOW = RealDate.parse('2026-11-19T12:00:00Z');
    account.onboarding = null;
    setPrayerSettings('athan');
    await SS.saveLocation(51.5074, -0.1278);
    await NS.resyncPrayerNotifications();
    const prayerQueued = Notifications.scheduled.filter((n) => n.content.data?.type === 'prayer');
    const lastAt = Math.max(...prayerQueued.map((n) => new RealDate(n.trigger.date).getTime()));
    const daysAhead = (lastAt - FAKE_NOW) / 864e5;
    ok(prayerQueued.length === 61 && daysAhead >= 5, `everything on: ${prayerQueued.length} booked, ${daysAhead.toFixed(1)} days ahead (expected 61, at least 5 days)`);
    console.log(`  ✓ Everything on (London): ${prayerQueued.length} notifications booked, ${daysAhead.toFixed(1)} days ahead (iPhone limit 64 incl. 2 ring reminders and 1 White Days reminder)`);

    // White Days: one reminder, 7 pm the evening before the 13th of the Islamic month
    const { getHijriDate } = await import(new URL('../../src/services/prayer/hijri.js', import.meta.url).href);
    const whiteDays = () => Notifications.scheduled.filter((n) => n.content.data?.type === 'white_days');
    const at = (n) => new RealDate(n.trigger.date);
    {
        const w = whiteDays();
        const when = w[0] && at(w[0]);
        const hijri = when && getHijriDate(when, 'Europe/London');
        ok(w.length === 1 && hijri?.day === 12 && when.getHours() === 19 && when.getTime() > FAKE_NOW,
            `White Days: one reminder at 7 pm on the 12th (got ${w.length}, ${when?.toString().slice(0, 21)}, hijri day ${hijri?.day})`);
        ok(/^🌕 The White Days start tomorrow$/.test(w[0]?.content.title || '') && /13th, 14th and 15th of/.test(w[0]?.content.body || ''), `White Days wording: "${w[0]?.content.title}" / "${w[0]?.content.body}"`);
        console.log(`  ✓ White Days reminder: ${when?.toString().slice(0, 21)} — ${w[0]?.content.body}`);
    }
    ok(Notifications.scheduled.length <= 64, `at most 64 pending in all (got ${Notifications.scheduled.length})`);
    await NS.resyncPrayerNotifications();
    ok(whiteDays().length === 1, `rebooking keeps a single White Days reminder (got ${whiteDays().length})`);
    await NS.setWhiteDaysReminder(false);
    ok(whiteDays().length === 0, 'switching the White Days reminder off removes it');
    await NS.setWhiteDaysReminder(true);
    ok(whiteDays().length === 1, 'switching it back on books it again');
    {
        // From late Sha'ban: Ramadan's White Days are skipped (everyone is fasting)
        FAKE_NOW = RealDate.parse('2027-02-01T12:00:00Z');
        await NS.resyncPrayerNotifications();
        const w = whiteDays();
        const hijri = w[0] && getHijriDate(at(w[0]), 'Europe/London');
        ok(w.length === 1 && hijri.month === 10 && hijri.day === 12, `in Ramadan there is no White Days reminder; the next is 12 Shawwal (got ${hijri ? `${hijri.day} ${hijri.monthName}` : 'none'})`);
    }
    await NS.clearPrayerNotificationsForSignOut();
    ok(whiteDays().length === 0, 'signing out removes the White Days reminder');
    FAKE_NOW = RealDate.parse('2026-11-19T12:00:00Z');
    setPrayerSettings('athan');
    await NS.resyncPrayerNotifications();
    const p = { enabled: true, soundMode: 'athan', reminderEnabled: false };
    await NS.schedulePrayerNotifications({ fajr: p, dhuhr: { ...p, enabled: false }, asr: { ...p, enabled: false }, maghrib: { ...p, enabled: false }, isha: p });
    const fewer = Notifications.scheduled.filter((n) => n.content.data?.type === 'prayer');
    const fewerDays = (Math.max(...fewer.map((n) => new RealDate(n.trigger.date).getTime())) - FAKE_NOW) / 864e5;
    ok(fewerDays >= 7, `fewer prayers on: only ${fewerDays.toFixed(1)} days ahead`);
    console.log(`  ✓ Only Fajr, Isha and Sunrise on: ${fewer.length} booked, ${fewerDays.toFixed(1)} days ahead`);
}

console.log(failures ? `\n${failures} of ${checks} check(s) FAILED\n` : `\nAll ${checks} notification, sync & widget checks passed\n`);
process.exit(failures ? 1 : 0);
