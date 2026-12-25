#!/usr/bin/env node
/**
 * Ramadan / Eid / White Days checks:  npm run verify:seasons
 *
 * src/services/islamicSeasons.js decides the Home banner, the seasonal pop-ups,
 * the Ramadan journal prompt and the White Days reminders from the Hijri date
 * (Umm al-Qura). Ramadan 1448 = 8 Feb – 8 Mar 2027 (29 days).
 */
process.env.TZ = 'Europe/London';

import { readFileSync } from 'node:fs';

const S = await import('../src/services/islamicSeasons.js');
const prompts = JSON.parse(readFileSync(new URL('../src/data/ramadanJournalPrompts.json', import.meta.url), 'utf8'));
const challenges = JSON.parse(readFileSync(new URL('../src/data/ramadanChallenges.json', import.meta.url), 'utf8'));

let failures = 0;
let checks = 0;
const ok = (cond, msg) => {
    checks++;
    console.log(`${cond ? '✓' : '✗'} ${msg}`);
    if (!cond) failures++;
};
const day = (iso, hh = 12) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d, hh);
};

console.log('\nContent\n');
ok(prompts.length === 30 && prompts.every((p, i) => p.day === i + 1 && p.title && p.prompt), '30 Ramadan journal prompts, one per day');
ok(challenges.length === 30 && challenges.every((c, i) => c.day === i + 1 && c.title && c.action), '30 Ramadan daily challenges, one per day');
ok(prompts[0].title === 'Start With Intention' && prompts[29].title === 'Did You Find What You Came Looking For?', 'prompts match the AJR sheet (day 1 and day 30)');

console.log('\nBanner\n');
ok(S.getBanner(day('2027-02-07')) === null, "30 Sha'ban: no banner");
ok(S.getBanner(day('2027-02-08'))?.title === 'Ramadan Mubarak', '1 Ramadan (8 Feb 2027): "Ramadan Mubarak"');
ok(S.getBanner(day('2027-03-08'))?.id === 'ramadan', 'last day of Ramadan: still "Ramadan Mubarak"');
ok(['2027-03-09', '2027-03-10', '2027-03-11'].every((d) => S.getBanner(day(d))?.title === 'Eid Mubarak'), '1–3 Shawwal: "Eid Mubarak"');
ok(S.getBanner(day('2027-03-12')) === null, '4 Shawwal: banner gone');
ok(['2027-05-16', '2027-05-17', '2027-05-18'].every((d) => S.getBanner(day(d))?.id === 'eid-adha'), '10–12 Dhul Hijjah: "Eid Mubarak" (Eid al-Adha)');
ok(S.getBanner(day('2027-05-15')) === null && S.getBanner(day('2027-05-19')) === null, '9 and 13 Dhul Hijjah: no banner');
ok(S.getBanner(day('2027-02-08', 0)) && S.getBanner(day('2027-02-08', 23)), 'the banner is there all day (midnight to late evening)');

console.log('\nPop-ups\n');
ok(S.getPopup(day('2027-02-08'))?.id === 'ramadan-welcome', '1 Ramadan: welcome pop-up');
ok(S.getPopup(day('2027-02-26'))?.id === 'last-ten-nights', '19 Ramadan (26 Feb 2027): "The Last Ten Nights" pop-up');
ok(S.getPopup(day('2027-02-09')) === null && S.getPopup(day('2027-02-27')) === null, 'no pop-up on other Ramadan days');
ok(S.getPopup(day('2027-02-08', 8))?.key === S.getPopup(day('2027-02-08', 22))?.key, 'same key all day, so it shows once');
ok(S.getPopup(day('2026-12-21'))?.id === 'white-days' && S.getPopup(day('2026-12-21')).monthName === 'Rajab', '12 Rajab (21 Dec 2026): White Days pop-up');
{
    const p = S.getPopup(day('2026-12-21'));
    ok(p.startsOn.getDate() === 22 && p.startsOn.getMonth() === 11, `the White Days pop-up counts from tomorrow, 13 Rajab = 22 Dec (got ${p.startsOn.toDateString()})`);
}
ok(S.getPopup(day('2027-02-19')) === null, '12 Ramadan: no White Days pop-up (everyone is fasting)');
ok(S.getPopup(day('2027-05-18'))?.id !== 'white-days', '12 Dhul Hijjah: no White Days pop-up (13th is a day of Tashreeq)');

console.log('\nJournal prompt\n');
ok(S.getRamadanPrompt(day('2027-02-08'))?.title === 'Start With Intention', '1 Ramadan: "Start With Intention"');
ok(S.getRamadanPrompt(day('2027-02-25'))?.day === 18 && /Du.a List/.test(S.getRamadanPrompt(day('2027-02-25')).title), "18 Ramadan: the last-ten-nights Du'a list prompt");
ok(S.getRamadanPrompt(day('2027-03-09')) === null && S.getRamadanPrompt(day('2026-12-17')) === null, 'outside Ramadan: no Ramadan prompt (daily themes as usual)');
ok(/Du.a List/.test(S.DUA_LIST_PROMPT.title), "the pop-up's \"Create My Dua List\" opens the Du'a list prompt");

console.log('\nWhite Days reminders\n');
const reminders = S.upcomingWhiteDaysReminders(new Date(2027, 0, 1, 9), { days: 200 });
const months = reminders.map((r) => r.hijri.month);
ok(reminders.length > 0 && reminders.every((r) => r.hijri.day === 12 && r.at.getHours() === 19), 'each reminder: 7 pm on the 12th (the evening before the 13th)');
ok(!months.includes(S.RAMADAN) && !months.includes(S.DHUL_HIJJAH), 'none in Ramadan or Dhul Hijjah');
ok(months.includes(8) && months.includes(10), "Sha'ban and Shawwal have one");
const fromEvening = S.upcomingWhiteDaysReminders(new Date(2026, 11, 21, 19, 30), { days: 40 });
ok(fromEvening[0]?.hijri.month === 8, "after 7 pm on the 12th, the next one is next month's");

console.log('\nDaily Ramadan Challenge\n');
{
    const c1 = S.getRamadanChallenge(day('2027-02-08'));
    const c5 = S.getRamadanChallenge(day('2027-02-12'));
    ok(c1?.title === 'Begin With Bismillah' && c1.key === '1448-01', `1 Ramadan: "Begin With Bismillah", key 1448-01 (got ${c1?.title}, ${c1?.key})`);
    ok(c5?.day === 5 && c5.key === '1448-05', '5 Ramadan: day 5, key 1448-05 (the same in every Circle)');
    ok(S.getRamadanChallenge(day('2027-03-09')) === null && S.getRamadanChallenge(day('2026-12-19')) === null, 'outside Ramadan: none (the Weekly Challenge shows)');
    const circle = readFileSync(new URL('../src/screens/MyCircle/CircleDetailScreen.js', import.meta.url), 'utf8');
    const at = (t) => circle.indexOf(t);
    ok(at('<RamadanChallengeCard') > at('{/* Stats Row */}') && at('<RamadanChallengeCard') < at('{/* AJR Rings */}'), 'Circles: the daily challenge sits near the top, under Members / Day Streak');
    ok(circle.includes('{currentChallenge && !ramadanChallenge && ('), 'Circles: the Weekly Challenge is hidden during Ramadan');
}

console.log('\nRegion offset (moon sighting a day apart)\n');
ok(S.getSeason(day('2027-02-08'), { hijriOffset: -1 }).id === null && S.getSeason(day('2027-02-09'), { hijriOffset: -1 }).ramadanDay === 1, 'hijriOffset -1 starts Ramadan a day later');

console.log('\nWired into the app\n');
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const home = src('screens/HomeScreen.js');
const bannerAt = home.indexOf('<SeasonalBanner');
ok(bannerAt > home.indexOf('styles.locationRight') && bannerAt < home.indexOf('style={styles.nextPrayerCard}'), 'Home: banner sits between the date card and the next-prayer card');
{
    const banner = src('components/seasonal/SeasonalBanner.js');
    ok(/<SeasonalBanner[^>]*isEvening=\{isEvening\}/.test(home) && !/ImageBackground|backgroundColor|\.jpg/.test(banner),
        'Home: the greeting is part of the background (no box) and follows the day / evening theme');
    const font = banner.match(/fontFamily: '([^']+)'/)[1];
    const app = readFileSync(new URL('../App.js', import.meta.url), 'utf8');
    ok(app.split(font).length - 1 >= 2, `Home: the greeting's font (${font}) is loaded at startup`);
}
ok(home.includes('<SeasonalPopup') && /useSeasonal\(\{ blocked: softUpdateVisible \}\)/.test(home), 'Home: pop-ups wait while the update prompt is showing');
{
    // Home renders twice (evening image / day gradient): both must include the pop-ups
    const evening = home.slice(home.indexOf('if (isEvening) {'), home.indexOf('return (', home.indexOf('if (isEvening) {') + 40) + 1);
    const eveningReturn = home.slice(home.indexOf('if (isEvening) {'));
    const branches = eveningReturn.split('{renderOverlays()}').length - 1;
    const overlays = home.slice(home.indexOf('const renderOverlays'), home.indexOf('// Render with dark background'));
    ok(overlays.includes('<SeasonalPopup') && overlays.includes('<SoftUpdateModal') && branches === 2 && evening.length > 0,
        `Home: the seasonal pop-ups (and update prompt) show in both the evening and day themes (found in ${branches} of 2)`);
}
const journal = src('screens/MyHub/AddJournalEntryScreen.js');
ok(journal.includes('getRamadanPrompt(seasonNow())') && journal.includes('route?.params?.prompt'), 'Journal: Ramadan prompt of the day, and the prompt passed by the pop-up');
ok(src('screens/NotificationsScreen.js').includes('<WhiteDaysCard'), 'Notifications settings: White Days on/off');

console.log('\nSaudi moon-sighting correction (remote config hijriCorrection)\n');
{
    const H = await import('../src/services/prayer/hijri.js');
    const { store } = await import('@react-native-async-storage/async-storage');
    const hd = (iso) => H.getHijriDate(day(iso));
    const label = (h) => `${h.day} ${h.monthName}`;

    // App services the correction refreshes, reached through lazy require()
    const calls = { prayer: 0, notifications: 0, fetch: 0 };
    let remote = null;
    globalThis.require = (path) => {
        if (path.endsWith('PrayerTimeService')) return { default: { refreshForCalendarChange: async () => { calls.prayer++; } } };
        if (path.endsWith('NotificationService')) return { default: { resyncPrayerNotifications: async () => { calls.notifications++; } } };
        if (path.endsWith('UpdateService')) return { default: { fetchRemoteConfig: async () => { calls.fetch++; return remote; } } };
        throw new Error(`unexpected require ${path}`);
    };
    globalThis.__DEV__ = false;

    ok(label(hd('2027-02-08')) === '1 Ramadan' && H.getHijriCorrection().length === 0, 'no correction: Umm al-Qura, 8 Feb 2027 = 1 Ramadan');

    // Saudi Arabia announces Ramadan on Tue 9 Feb instead of Mon 8 Feb
    H.setHijriCorrection({ days: -1, from: '2027-02-08' });
    ok(label(hd('2027-02-07')) === "30 Sha'ban" && label(hd('2027-02-08')) === "30 Sha'ban" && label(hd('2027-02-09')) === '1 Ramadan',
        '-1 from 8 Feb: 7 Feb unchanged, 8 Feb = 30 Sha\'ban, 9 Feb = 1 Ramadan');
    ok(S.getBanner(day('2027-02-08')) === null && S.getPopup(day('2027-02-08')) === null, '8 Feb: no Ramadan banner or pop-up yet');
    ok(S.getBanner(day('2027-02-09'))?.id === 'ramadan' && S.getPopup(day('2027-02-09'))?.id === 'ramadan-welcome', '9 Feb: Ramadan banner and Day 1 pop-up');
    ok(S.getRamadanPrompt(day('2027-02-09'))?.day === 1 && S.getRamadanChallenge(day('2027-02-09'))?.day === 1, '9 Feb: journal prompt and daily challenge for Day 1');
    ok(S.getPopup(day('2027-02-27'))?.id === 'last-ten-nights', 'Day 19 pop-up moves a day too (27 Feb)');
    ok(S.getBanner(day('2027-03-09'))?.id === 'ramadan' && S.getBanner(day('2027-03-10'))?.id === 'eid-fitr', 'Ramadan completed to 30 days: Eid banner from 10 Mar');

    // White Days a day earlier
    H.setHijriCorrection([{ days: 1, from: '2027-01-01', until: '2027-01-31' }]);
    const wd = S.getPopup(day('2027-01-19'));
    ok(wd?.id === 'white-days' && wd.startsOn.getDate() === 20 && S.getPopup(day('2027-01-20')) === null, '+1 in January: White Days pop-up on 19 Jan for 20–22 Jan (not 20 Jan)');
    const rem = S.upcomingWhiteDaysReminders(day('2027-01-01'))[0]?.at;
    ok(rem?.getDate() === 19 && rem.getMonth() === 0 && rem.getHours() === 19, '+1: White Days notification at 7 pm on 19 Jan');
    ok(label(hd('2027-02-01')) === label((H.setHijriCorrection([]), hd('2027-02-01'))), '`until` is respected: 1 Feb is not shifted');

    // Bad values never shift the calendar
    ok(H.parseHijriCorrection({ days: 5 }).length === 0 && H.parseHijriCorrection({ days: 0 }).length === 0
        && H.parseHijriCorrection({ days: 1.5 }).length === 0 && H.parseHijriCorrection({ days: -1, from: '9 Feb' }).length === 0
        && H.parseHijriCorrection({ days: 1, from: '2027-03-01', until: '2027-02-01' }).length === 0
        && H.parseHijriCorrection('oops').length === 0 && H.parseHijriCorrection(null).length === 0,
        'invalid corrections are ignored (days 5 / 0 / 1.5, bad dates, from after until, wrong type)');
    ok(H.parseHijriCorrection({ days: '-1' })[0]?.days === -1 && H.parseHijriCorrection([{ days: 1 }, { days: -1, from: '2027-05-01' }]).length === 2,
        'a quoted number and a list of corrections are accepted');

    // The service: saved copy, remote config, refreshing the app
    H.setHijriCorrection([]);
    store.set('hijri.correction', JSON.stringify([{ days: -1, from: '2027-02-08', until: null }]));
    const { default: HC } = await import('../src/services/hijriCorrection.js');
    const { onSeasonPreviewChange } = await import('../src/components/seasonal/seasonClock.js');
    let seasonEvents = 0;
    onSeasonPreviewChange(() => { seasonEvents++; });
    await HC.ready();
    ok(label(hd('2027-02-08')) === "30 Sha'ban" && calls.prayer === 1 && seasonEvents === 1, 'at launch the correction saved on the phone is used (works offline) and screens recalculate');

    remote = { softUpdate: { enabled: false }, hijriCorrection: { days: -1, from: '2027-02-08' } };
    await HC.refresh(); await HC.settled();
    ok(calls.fetch === 1 && calls.notifications === 0 && calls.prayer === 1, 'same correction downloaded: nothing rescheduled');
    await HC.refresh(); await HC.settled();
    ok(calls.fetch === 1, 'the config is downloaded at most every hour');
    ok((await import('../src/services/hijriCorrection.js')).REFRESH_INTERVAL_MS === 60 * 60 * 1000, 'an open app rechecks the config after an hour (returning to it)');

    remote = { hijriCorrection: { days: 1, from: '2027-01-01', until: '2027-01-31' } };
    await HC.refresh({ force: true }); await HC.settled();
    ok(label(hd('2027-01-19')) === "12 Sha'ban" && JSON.parse(store.get('hijri.correction'))[0].days === 1, 'new correction downloaded: used and saved on the phone');
    ok(calls.prayer === 2 && calls.notifications === 1 && seasonEvents === 2, '...and Home/Prayer Times data, season screens and notifications are refreshed');

    remote = null; // offline / download failed
    await HC.refresh({ force: true }); await HC.settled();
    ok(label(hd('2027-01-19')) === "12 Sha'ban" && calls.notifications === 1, 'download fails: the saved correction stays');

    remote = { softUpdate: { enabled: false } };
    await HC.refresh({ force: true }); await HC.settled();
    ok(H.getHijriCorrection().length === 0 && label(hd('2027-01-19')) === "11 Sha'ban" && calls.notifications === 2, 'field removed from the config: back to Umm al-Qura everywhere');

    const app = src('../App.js');
    ok(/HijriCorrection\.ready\(\);/.test(app) && app.indexOf('await HijriCorrection.refresh()') > -1
        && app.indexOf('await HijriCorrection.refresh()') < app.indexOf('await NotificationService.resyncPrayerNotifications()'),
        'App: saved correction loaded at start; refreshed before notifications are booked');
    ok(src('components/seasonal/useSeasonal.js').includes('onSeasonPreviewChange(() => setDate(today()))'), 'Home banner and pop-ups recalculate when the correction changes');
    ok(src('screens/MyCircle/CircleDetailScreen.js').includes('onSeasonPreviewChange'), 'Daily Ramadan Challenge recalculates when the correction changes');
}

console.log(failures ? `\n${failures} of ${checks} season check(s) FAILED\n` : `\nAll ${checks} Ramadan & White Days checks passed\n`);
process.exit(failures ? 1 : 0);
