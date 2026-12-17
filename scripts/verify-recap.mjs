#!/usr/bin/env node
/**
 * My Ibadah recap checks:  npm run verify:recap
 *
 * Runs the real src/services/recap/recapStats.js on made-up months of stored
 * days and checks every number the recap screens show.
 */
process.env.TZ = 'Europe/London'; // a timezone with a clock change in the test months

import { readFileSync } from 'node:fs';
const { getRecapRange, buildRecap, normalizeStoredDay, formatMinutes, formatNumber, defaultRecapMonth } = await import('../src/services/recap/recapStats.js');

let failures = 0;
let checks = 0;
const ok = (cond, msg, detail) => {
    checks++;
    console.log(`${cond ? '✓' : '✗'} ${msg}${!cond && detail !== undefined ? `  (got ${JSON.stringify(detail)})` : ''}`);
    if (!cond) failures++;
};
const section = (t) => console.log(`\n${t}\n`);
const TODAY = new Date(2026, 11, 14, 10); // 14 Dec 2026

section('Date ranges');
const nov = getRecapRange({ period: 'month', year: 2026, month: 10 }, TODAY);
ok(nov.keys.length === 30 && nov.keys[0] === '2026-11-01' && nov.keys[29] === '2026-11-30' && !nov.isPartial, 'a finished month covers all its days', nov.keys.length);
ok(nov.label === 'November 2026', 'labelled "November 2026"', nov.label);
const oct = getRecapRange({ period: 'month', year: 2026, month: 9 }, TODAY);
ok(oct.keys.length === 31 && new Set(oct.keys).size === 31, 'the month the clocks change still has 31 distinct days', oct.keys.length);
const dec = getRecapRange({ period: 'month', year: 2026, month: 11 }, TODAY);
ok(dec.keys.length === 14 && dec.isPartial && dec.end === '2026-12-14', 'the current month stops at today', dec.keys.length);
const since = getRecapRange({ period: 'month', year: 2026, month: 10 }, TODAY, new Date(2026, 10, 20, 18));
ok(since.keys.length === 11 && since.start === '2026-11-20', 'days before the account existed are left out', since.keys.length);
const year = getRecapRange({ period: 'year', year: 2026 }, TODAY);
ok(year.keys.length === 348 && year.label === '2026', 'this year runs from 1 January to today', year.keys.length);
const fullYear = getRecapRange({ period: 'year', year: 2025 }, TODAY);
ok(fullYear.keys.length === 365 && !fullYear.isPartial, 'a past year has all 365 days', fullYear.keys.length);

section('Prayer');
// November: Asr and Maghrib every day, Fajr on 24 days, Dhuhr and Isha on 29
const days = {};
nov.keys.forEach((key, i) => {
    days[key] = {
        prayers: { Fajr: i % 5 !== 0, Dhuhr: i !== 3, Asr: true, Maghrib: true, Isha: i !== 17 },
        quranSeconds: i < 20 ? 25 * 60 : (i === 25 ? 20 : 0), // 20 reading days; 20 s doesn't count
        quranGoalMinutes: 20,
        dhikr: i % 2 === 0 ? { SubhanAllah: 200, Alhamdulillah: 100 } : {},
        journal: i % 3 === 0 ? { entries: 1, reflections: i === 0 ? 1 : 0, guided: 0, free: 1 } : { entries: 0, reflections: 0, guided: 0, free: 0 },
    };
});
const r = buildRecap(days, nov, { today: TODAY });
const by = Object.fromEntries(r.prayer.byPrayer.map((p) => [p.name, p.count]));
ok(by.Fajr === 24 && by.Dhuhr === 29 && by.Asr === 30 && by.Maghrib === 30 && by.Isha === 29, 'counts each prayer out of the days in the month', by);
ok(r.prayer.logged === 142 && r.prayer.outOf === 30, '142 prayers logged out of 30 days (as in the design)', r.prayer.logged);
ok(r.prayer.fullDays === 22, 'days with all five', r.prayer.fullDays);
ok(r.prayer.avgPerDay === 4.7, 'average per day 4.7', r.prayer.avgPerDay);
ok(r.prayer.longestFullStreak === 4, 'longest run of full days', r.prayer.longestFullStreak);
ok(r.prayer.insight === 'Asr and Maghrib were logged every day. Fajr is where this month had room to grow.', 'insight names the perfect prayers and the one to grow', r.prayer.insight);

section('Quran, Dhikr, Journal');
ok(r.quran.minutes === 500 && r.quran.activeDays === 20, 'reading time adds up; under a minute is not a reading day', [r.quran.minutes, r.quran.activeDays]);
ok(r.quran.goalMetDays === 20 && r.quran.longestStreak === 20, 'goal-met days and reading streak', [r.quran.goalMetDays, r.quran.longestStreak]);
ok(r.quran.trend.map((w) => w.minutes).join() === '175,175,150,0,0', 'reading time per week for the Quran insights', r.quran.trend);
ok(r.dhikr.total === 4500 && r.dhikr.byName[0].name === 'SubhanAllah' && r.dhikr.activeDays === 15, 'dhikr totals, top dhikr and days', [r.dhikr.total, r.dhikr.activeDays]);
ok(r.journal.entries === 10 && r.journal.reflections === 1 && r.journal.activeDays === 10, 'journal entries, days and Quran reflections', r.journal);
ok(/including 1 Quran reflection\./.test(r.journal.insight), 'journal insight mentions reflections', r.journal.insight);

section('Consistency');
ok(r.consistency.daysActive === 30 && r.consistency.longestStreak === 30, 'every day had some activity', r.consistency.daysActive);
const trend = r.consistency.trend.map((w) => `${w.active}/${w.total}`).join(' ');
ok(trend === '7/7 7/7 7/7 7/7 2/2', 'November weeks run Sunday to Saturday: Wk 1–4 full, Wk 5 two days', trend);
ok(r.consistency.milestone === 'Every Asr and Maghrib logged', 'milestone like the design', r.consistency.milestone);
const day14 = r.consistency.perDay.find((d) => d.key === '2026-11-14');
ok(day14.categories === 2 && day14.items.join() === 'prayer,quran', 'calendar day shows how many rings had activity', day14);

const gaps = {};
['2026-12-01', '2026-12-02', '2026-12-05', '2026-12-11', '2026-12-12', '2026-12-13'].forEach((k) => { gaps[k] = { prayers: { Fajr: true } }; });
const decR = buildRecap(gaps, dec, { today: TODAY });
ok(decR.consistency.longestStreak === 3 && decR.consistency.currentStreak === 3, 'an empty today does not break the current streak', [decR.consistency.longestStreak, decR.consistency.currentStreak]);
ok(decR.consistency.daysActive === 6 && decR.card.outOf === 14, 'days active out of days so far', [decR.consistency.daysActive, decR.card.outOf]);
ok(decR.card.titleBottom === 'Small Steps', 'title stays encouraging when under half the days were active', decR.card.titleBottom);

const onlyPrayer = buildRecap(days, nov, { tracked: ['prayer'], today: TODAY });
ok(onlyPrayer.consistency.categoryCount === 1 && onlyPrayer.consistency.perDay.every((d) => d.categories <= 1), 'only the rings the user tracks count as categories');

section('Shareable card');
ok(r.card.titleTop === 'A Month of' && r.card.titleBottom === 'Showing Up', 'title "A Month of Showing Up"', r.card);
ok(r.card.items.map((i) => i.id).join() === 'prayer,dhikr,quran,journal', 'all four items by default, in design order');
ok(r.card.items.find((i) => i.id === 'quran').value === '8h 20m', 'Quran shows reading time (pages are not tracked)', r.card.items.find((i) => i.id === 'quran').value);
const hidden = buildRecap(days, nov, { show: ['prayer', 'quran'], today: TODAY });
ok(hidden.card.items.map((i) => i.id).join() === 'prayer,quran', 'switched-off items leave the card');
ok(hidden.dhikr.total === 4500 && hidden.journal.entries === 10, '… but stay in the private insights');
ok(r.card.dots.length === 30 && r.card.dots.every(Boolean), 'one dot per day of the month');
const yr = buildRecap({}, year, { today: TODAY });
ok(yr.card.dots.length === 51 && yr.card.titleTop === 'A Year of' && yr.card.titleBottom === 'New Beginnings', 'yearly card: one dot per week, gentle title when empty', [yr.card.dots.length, yr.card.titleBottom]);
ok(yr.consistency.trend.length === 12 && yr.consistency.trend[11].total === 14, 'yearly trend is month by month', yr.consistency.trend.length);
ok(yr.prayer.insight.startsWith('No prayers were logged this year'), 'empty insights say what to do', yr.prayer.insight);

section('Reading stored documents');
const stored = normalizeStoredDay({
    prayers: { date: '2026-11-02', Fajr: true, Dhuhr: false, Asr: true, Maghrib: true, Isha: 'yes', updatedAt: {} },
    quran: { actualSecondsDay: 754, actualMinutesDay: 12.5, goalMinutes: 10, lastUpdated: {} },
    dhikr: { SubhanAllah: 33, Alhamdulillah: 0, streak: 4, streakUpdatedAt: {}, lastUpdated: {} },
    journal: { streak: 2, entries: [{ mode: 'Guided' }, { mode: 'Quran Reflection' }, { mode: 'Free Write' }, { mode: 'Guided', isArchived: true }] },
});
ok(Object.values(stored.prayers).filter(Boolean).length === 3, 'only real ticks count as prayers', stored.prayers);
ok(stored.quranSeconds === 754 && stored.quranGoalMinutes === 10, 'reading seconds and goal', stored);
ok(JSON.stringify(stored.dhikr) === '{"SubhanAllah":33}', 'dhikr counts without streak or timestamp fields', stored.dhikr);
ok(stored.journal.entries === 3 && stored.journal.guided === 1 && stored.journal.reflections === 1 && stored.journal.free === 1, 'journal entries by kind, archived ones left out', stored.journal);
ok(formatMinutes(45) === '45m' && formatMinutes(580) === '9h 40m' && formatMinutes(120) === '2h', 'time formatting');
ok(formatNumber(4850) === '4,850' && formatNumber(1234567) === '1,234,567', 'number formatting');

section('Rings marked done by hand on the dashboard (daily-rings)');
{
    const today = new Date(2026, 11, 15, 12);
    const range = getRecapRange({ period: 'month', year: 2026, month: 11 }, today);
    const stored = {
        // Ticked every ring by hand, logged nothing in the app
        '2026-12-10': { rings: { prayers: true, quran: true, dhikr: true, journaling: true } },
        // Prayer ring ticked by hand AND two prayers really ticked on Prayer Times
        '2026-12-11': { rings: { prayers: true }, prayers: { Fajr: true, Dhuhr: true } },
        // Dhikr really counted, nothing marked
        '2026-12-12': { dhikr: { SubhanAllah: 33 } },
        // Ticked then un-ticked: not marked
        '2026-12-13': { rings: { prayers: false, quran: false, dhikr: false, journaling: false } },
    };
    const days = Object.fromEntries(Object.entries(stored).map(([k, v]) => [k, normalizeStoredDay(v)]));
    const r = buildRecap(days, range, { today });
    ok(normalizeStoredDay({ rings: { prayers: true, journaling: true } }).marked.journal === true, 'the journaling ring maps to the journal item');
    ok(r.consistency.daysActive === 3, `a day with only hand-ticked rings counts as active (3 days; got ${r.consistency.daysActive})`);
    ok(r.consistency.perDay.find((d) => d.key === '2026-12-10')?.categories === 4, 'all four rings ticked by hand = 4 of 4 on the calendar');
    ok(r.consistency.perDay.find((d) => d.key === '2026-12-13')?.categories === 0, 'a ring ticked then un-ticked does not count');
    ok(r.prayer.logged === 2 && r.dhikr.total === 33 && r.quran.minutes === 0 && r.journal.entries === 0,
        `amounts are only what was really logged: 2 prayers, 33 dhikr, 0m, 0 entries (got ${r.prayer.logged}, ${r.dhikr.total}, ${r.quran.minutes}m, ${r.journal.entries})`);
    ok(r.prayer.fullDays === 0, 'a hand-ticked prayer ring is not counted as "all five prayers"');
    ok(r.prayer.activeDays === 2 && r.prayer.markedDays === 1, `prayer: active on 2 days, 1 of them only marked (got ${r.prayer.activeDays}, ${r.prayer.markedDays})`);
    ok(r.dhikr.avgPerActiveDay === 33, `dhikr average uses counted days only, not marked ones (33; got ${r.dhikr.avgPerActiveDay})`);
    ok(r.quran.goalMetDays === 1, 'a Quran ring marked done counts as the reading goal completed');
    ok(/Plus 1 day marked done on the dashboard\./.test(r.prayer.insight), `insights say it plainly: "${r.prayer.insight}"`);
    ok(r.quran.insight === 'You stayed consistent with your Quran reading goal for 1 day this month.', `a Quran ring marked done counts toward the reading goal message ("${r.quran.insight}")`);
    ok(/Journaling was marked done on 1 day/.test(r.journal.insight), 'a ring only ever marked by hand says so, instead of "nothing logged"');
    ok(r.card.items.find((i) => i.id === 'prayer').value === '2', 'the card shows real amounts (2 prayers)');
    ok(r.card.daysActive === 3, 'the card\'s days with activity include hand-ticked days');

    const streak = getRecapRange({ period: 'month', year: 2026, month: 11 }, new Date(2026, 11, 3, 12));
    const marked = (k) => [k, normalizeStoredDay({ rings: { dhikr: true } })];
    const s3 = buildRecap(Object.fromEntries(['2026-12-01', '2026-12-02', '2026-12-03'].map(marked)), streak, { today: new Date(2026, 11, 3, 12) });
    ok(s3.consistency.currentStreak === 3, `three days ticked by hand make a 3-day streak (got ${s3.consistency.currentStreak})`);
}

const fbSource = readFileSync(new URL('../src/services/FirebaseService.js', import.meta.url), 'utf8');
const toggle = fbSource.slice(fbSource.indexOf('static async updateActivityCompletion'), fbSource.indexOf('static async getActivityProgress'));
ok(/collection\('daily-rings'\)\.doc\(this\.getLocalDateKey\(\)\)/.test(toggle), 'ticking a ring by hand also saves it in daily-rings/{today} (FirebaseService.updateActivityCompletion)');
const reset = fbSource.slice(fbSource.indexOf('static async resetActivityProgress'), fbSource.indexOf('static async resetActivityProgress') + 2500);
ok(/collection\('daily-rings'\)/.test(reset), 'changing activities clears today\'s hand ticks in daily-rings too');

section('Prayer logging rules (agreed with the AJR team)');
{
    const { completeFromDashboard, undoDashboardCompletion, isPrayerDayComplete } = await import('../src/services/prayerLog.js');
    const merge = (stored, { update }) => ({ ...stored, ...update });
    // 1. Prayers ticked on the dashboard, nothing logged before
    const day1 = merge({}, completeFromDashboard({}));
    // 2. All five ticked one by one on Prayer Times
    const day2 = { Fajr: true, Dhuhr: true, Asr: true, Maghrib: true, Isha: true };
    // 3. Only Fajr, Dhuhr and Asr
    const day3 = { Fajr: true, Dhuhr: true, Asr: true, Maghrib: false, Isha: false };
    // 4. Fajr and Dhuhr on Prayer Times, then Prayers ticked on the dashboard
    const before4 = { Fajr: true, Dhuhr: true };
    const step4 = completeFromDashboard(before4);
    const day4 = merge(before4, step4);

    ok(isPrayerDayComplete(day1), 'rule 1: ticking Prayers on the dashboard logs all five prayers');
    ok(isPrayerDayComplete(day2) && !isPrayerDayComplete(day3), 'rules 2–3: five ticked = completed; three ticked = not completed');
    ok(isPrayerDayComplete(day4) && step4.added.join() === 'Asr,Maghrib,Isha', `rule 4: Fajr and Dhuhr kept, Asr, Maghrib and Isha added (added: ${step4.added.join(', ')})`);

    const today = new Date(2026, 11, 4, 12);
    const range = getRecapRange({ period: 'month', year: 2026, month: 11 }, today);
    const days = Object.fromEntries([day1, day2, day3, day4].map((prayers, i) => [`2026-12-0${i + 1}`, normalizeStoredDay({ prayers })]));
    const r = buildRecap(days, range, { today });
    ok(r.prayer.logged === 18, `prayers logged add up 5 + 5 + 3 + 5 = 18 (got ${r.prayer.logged})`);
    ok(r.prayer.fullDays === 3, `3 days completed: rules 1, 2 and 4, not the 3-prayer day (got ${r.prayer.fullDays})`);
    ok(r.prayer.longestFullStreak === 2, `the 3-prayer day breaks the completed-day streak: longest 2 (got ${r.prayer.longestFullStreak})`);

    const undone = merge(day4, undoDashboardCompletion(day4));
    ok(undone.Fajr && undone.Dhuhr && !undone.Asr && !undone.Maghrib && !undone.Isha, 'taking the dashboard tick back keeps Fajr and Dhuhr, removes only what it added');
    const twice = completeFromDashboard(day4);
    ok(twice.added.length === 0 && twice.update.addedFromDashboard.join() === 'Asr,Maghrib,Isha', 'ticking twice still remembers what the first tick added');
    ok(!isPrayerDayComplete({ ...day1, Isha: false }), 'un-ticking one prayer on Prayer Times after a dashboard tick: the day is no longer completed');

    const fb = readFileSync(new URL('../src/services/FirebaseService.js', import.meta.url), 'utf8');
    const toggleFn = fb.slice(fb.indexOf('static async updateActivityCompletion'), fb.indexOf('static async getActivityProgress'));
    ok(/activity === 'prayers' \? this\.logPrayersFromDashboard\(/.test(toggleFn), 'the dashboard Prayers tick writes the prayers to daily-prayers (FirebaseService.updateActivityCompletion)');
    const saveFn = fb.slice(fb.indexOf('static async savePrayerCompletion'), fb.indexOf('static async getPrayerCompletion'));
    ok(/isPrayerDayComplete\(prayerCompletion\)/.test(saveFn) && /'activityProgress\.prayers': false/.test(saveFn), 'un-ticking a prayer on Prayer Times clears the dashboard Prayers tick');
}

section('Prayer insight with ties');
{
    const today = new Date(2026, 11, 17, 12);
    const range = getRecapRange({ period: 'month', year: 2026, month: 11 }, today);
    const r = buildRecap({
        '2026-12-15': normalizeStoredDay({ prayers: { Dhuhr: true } }),
        '2026-12-16': normalizeStoredDay({ prayers: { Fajr: true, Dhuhr: true, Asr: true, Maghrib: true, Isha: true } }),
        '2026-12-17': normalizeStoredDay({ prayers: { Asr: true, Maghrib: true } }),
    }, range, { today });
    ok(r.prayer.insight === 'Dhuhr, Asr and Maghrib were your most consistent prayers. Fajr and Isha are where this month had room to grow.', `tied prayers are named together ("${r.prayer.insight}")`);
}

section('Wording agreed with the AJR team');
{
    const today = new Date(2026, 11, 31, 12);
    const range = getRecapRange({ period: 'month', year: 2026, month: 11 }, today);
    const days = {};
    for (let d = 1; d <= 17; d++) days[`2026-12-${String(d).padStart(2, '0')}`] = normalizeStoredDay({ quran: { actualSecondsDay: 1200, goalMinutes: 15 } });
    const r = buildRecap(days, range, { today });
    ok(r.quran.insight === 'You stayed consistent with your Quran reading goal for 17 days this month.', `Quran message: "${r.quran.insight}"`);
    const src = (f) => readFileSync(new URL(`../src/screens/MyHub/${f}`, import.meta.url), 'utf8');
    ok(src('MyClubScreen.js').includes("title: 'My AJR Insights'"), 'My Hub button says "My AJR Insights"');
    const setup = src('Recap/MyIbadahScreen.js');
    ok(setup.includes('title="My AJR Highlights"') && setup.includes('subtitle="Your worship, at a glance."') && !setup.includes('<AjrMark'), 'setup screen: "My AJR Highlights / Your worship, at a glance.", no logo on the right');
    ok(src('Recap/RecapInsightsScreen.js').includes("'day completed' : 'days completed'"), 'Prayer insights say "1 day completed"');
}

section('Which month the setup screen opens on');
{
    const months = [{ month: 9 }, { month: 10 }, { month: 11 }]; // Oct, Nov, Dec 2026
    ok(defaultRecapMonth(months, new Date(2026, 11, 15, 12)).month === 11, 'mid-month: this month, so what was just logged is in it');
    ok(defaultRecapMonth(months, new Date(2026, 11, 3, 12)).month === 10, 'first week of a month: the month that just ended');
    ok(defaultRecapMonth(months.slice(2), new Date(2026, 11, 3, 12)).month === 11, 'a new account (only this month) opens on this month');
}

section('Singular wording');
{
    const range = getRecapRange({ period: 'month', year: 2026, month: 11 }, new Date(2026, 11, 15, 12));
    const one = buildRecap({ '2026-12-15': normalizeStoredDay({ prayers: { Dhuhr: true }, dhikr: { SubhanAllah: 1 } }) }, range, { today: new Date(2026, 11, 15, 12) });
    const caption = (id) => one.card.items.find((i) => i.id === id)?.caption;
    ok(caption('prayer') === 'prayer logged' && caption('dhikr') === 'repetition', `"1 prayer logged", "1 repetition" (got "${caption('prayer')}", "${caption('dhikr')}")`);
}

console.log(failures ? `\n${failures} of ${checks} recap check(s) FAILED\n` : `\nAll ${checks} recap checks passed\n`);
process.exit(failures ? 1 : 0);
