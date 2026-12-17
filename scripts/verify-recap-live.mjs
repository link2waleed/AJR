#!/usr/bin/env node
/**
 * Recap stays up to date (part of npm run verify:recap):
 *   node --import ./scripts/ui-harness/register.mjs scripts/verify-recap-live.mjs
 *
 * Runs the real useRecap hook (src/services/recap/useRecap.js) against an
 * in-memory Firestore with live listeners, and plays what a user does:
 * open the recap, tick a prayer / count dhikr elsewhere in the app, come back.
 *
 * AJR_RECAP_HOOK=<path> runs the same checks against another hook file.
 */
process.env.TZ = 'Europe/London';

import { renderHook } from './ui-harness/fake-react.mjs';
import { setAuthUser, firebaseUser, firestoreDb, setFirestoreDoc, failFirestoreListeners, setAppState } from './ui-harness/stubs.mjs';

// Fake clock: "now" is whatever the test says
const RealDate = Date;
let now = new RealDate(2026, 11, 15, 10, 0, 0).getTime();
globalThis.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(now); }
    static now() { return now; }
};

const hookPath = process.env.AJR_RECAP_HOOK || new URL('../src/services/recap/useRecap.js', import.meta.url).href;
const { useRecap } = await import(hookPath);

let failures = 0;
let checks = 0;
const ok = (cond, msg) => {
    checks++;
    console.log(`${cond ? '✓' : '✗'} ${msg}`);
    if (!cond) failures++;
};
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };

const UID = 'u1';
await setAuthUser({ uid: UID, displayName: 'Waleed Ahmad', metadata: { creationTime: 'Thu, 02 Apr 2026 09:00:00 GMT' } });
firebaseUser.onboarding = { selectedActivities: { prayers: true, dhikr: true, quran: true, journaling: true } };
const day = (kind, key) => `users/${UID}/daily-${kind}/${key}`;
await setFirestoreDoc(day('prayers', '2026-12-01'), { date: '2026-12-01', Fajr: true, Dhuhr: true, Asr: false, Maghrib: false, Isha: false });
await setFirestoreDoc(day('dhikr', '2026-12-02'), { SubhanAllah: 33, streak: 4 });

const DECEMBER = { period: 'month', year: 2026, month: 11 };

console.log('\n── Recap open while the user logs elsewhere in the app');
{
    const view = renderHook(() => useRecap(DECEMBER));
    await settle();
    const first = view.current.recap;
    ok(!view.current.loading && first, 'the December recap loads');
    ok(first?.prayer.logged === 2 && first?.dhikr.total === 33, `it shows what was stored (2 prayers, 33 dhikr; got ${first?.prayer.logged}, ${first?.dhikr.total})`);

    // The user goes to Prayer Times and ticks Fajr today (FirebaseService.savePrayerCompletion)
    await setFirestoreDoc(day('prayers', '2026-12-15'), { date: '2026-12-15', Fajr: true, Dhuhr: false, Asr: false, Maghrib: false, Isha: false });
    await settle();
    ok(view.current.recap?.prayer.logged === 3, `a prayer ticked today shows up without reopening (3; got ${view.current.recap?.prayer.logged})`);

    // …and counts dhikr (FirebaseService.saveDhikrProgress)
    await setFirestoreDoc(day('dhikr', '2026-12-15'), { Alhamdulillah: 10 });
    await settle();
    ok(view.current.recap?.dhikr.total === 43, `dhikr counted today shows up without reopening (43; got ${view.current.recap?.dhikr.total})`);
    ok(view.current.recap?.consistency.daysActive === 3, `today counts as an active day (3 days; got ${view.current.recap?.consistency.daysActive})`);

    view.unmount();
    ok(firestoreDb.listeners.size === 0, 'closing the screen stops its listeners');
}

console.log('\n── Recap reopened straight after logging');
{
    const first = renderHook(() => useRecap(DECEMBER));
    await settle();
    first.unmount();
    await setFirestoreDoc(day('prayers', '2026-12-15'), { Dhuhr: true });
    const again = renderHook(() => useRecap(DECEMBER));
    await settle();
    ok(again.current.recap?.prayer.logged === 4, `reopening within a minute shows the new log, not a cached copy (4; got ${again.current.recap?.prayer.logged})`);
    again.unmount();
}

console.log('\n── Every recap screen agrees (setup, card, insights, consistency)');
{
    const screens = [renderHook(() => useRecap(DECEMBER)), renderHook(() => useRecap(DECEMBER, ['prayer'])), renderHook(() => useRecap(DECEMBER))];
    await settle();
    await setFirestoreDoc(day('prayers', '2026-12-15'), { Asr: true });
    await settle();
    ok(screens.every((s) => s.current.recap?.prayer.logged === 5), `all open screens update together (5; got ${screens.map((s) => s.current.recap?.prayer.logged).join(', ')})`);
    screens.forEach((s) => s.unmount());
}

console.log('\n── A new day');
{
    const view = renderHook(() => useRecap(DECEMBER));
    await settle();
    ok(view.current.recap?.range.end === '2026-12-15', `the range runs to today (got ${view.current.recap?.range.end})`);
    // The phone sleeps overnight; the user opens the app the next morning with the recap still open
    now = new RealDate(2026, 11, 16, 8, 0, 0).getTime();
    await setAppState('background');
    await setAppState('active');
    await settle();
    ok(view.current.recap?.range.end === '2026-12-16', `back in the foreground on a new day, the range includes it (got ${view.current.recap?.range.end})`);
    await setFirestoreDoc(day('prayers', '2026-12-16'), { Fajr: true });
    await settle();
    ok(view.current.recap?.prayer.logged === 6, `and a prayer logged on the new day counts (6; got ${view.current.recap?.prayer.logged})`);
    view.unmount();
}

console.log('\n── A ring ticked by hand on the dashboard');
{
    const view = renderHook(() => useRecap(DECEMBER));
    await settle();
    const before = view.current.recap?.consistency.daysActive;
    const prayersBefore = view.current.recap?.prayer.logged;
    // Home → tap the Journal ring (FirebaseService.updateActivityCompletion writes daily-rings/{today})
    await setFirestoreDoc(day('rings', '2026-12-14'), { journaling: true });
    await settle();
    ok(view.current.recap?.consistency.daysActive === before + 1, `the day counts as active straight away (${before + 1}; got ${view.current.recap?.consistency.daysActive})`);
    await setFirestoreDoc(day('rings', '2026-12-14'), { prayers: true });
    await settle();
    ok(view.current.recap?.prayer.logged === prayersBefore, `ticking the prayer ring adds no prayers (still ${prayersBefore}; got ${view.current.recap?.prayer.logged})`);
    await setFirestoreDoc(day('rings', '2026-12-14'), { journaling: false, prayers: false });
    await settle();
    ok(view.current.recap?.consistency.daysActive === before, `un-ticking takes it back out (${before}; got ${view.current.recap?.consistency.daysActive})`);
    view.unmount();
}

console.log('\n── Connection problems');
{
    const view = renderHook(() => useRecap(DECEMBER));
    await settle();
    failFirestoreListeners(new Error('unavailable'));
    await settle();
    ok(view.current.recap?.prayer.logged === 6 && !view.current.error, 'a listener error after loading keeps the recap on screen');
    view.unmount();
    ok(firestoreDb.listeners.size === 0, 'no listeners left behind');
}

console.log(failures ? `\n${failures} of ${checks} live recap check(s) FAILED\n` : `\nAll ${checks} live recap checks passed\n`);
process.exit(failures ? 1 : 0);
