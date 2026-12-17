/**
 * My Ibadah recap: every number on the recap card, Insights and Consistency
 * screens, worked out from the days the app already stores
 * (daily-prayers, daily-quran, daily-dhikr, daily-journals).
 *
 * Pure functions only (no Firebase, no React) so they run in the Node tests.
 * Days are local calendar days keyed "YYYY-MM-DD", like the stored documents.
 */

export const RECAP_ITEMS = ['prayer', 'dhikr', 'quran', 'journal'];
export const ITEM_LABELS = { prayer: 'Prayer', dhikr: 'Dhikr', quran: 'Quran', journal: 'Journaling' };
export const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));

/** A Quran day counts once at least a minute was read (opening a surah starts the timer). */
export const QURAN_ACTIVE_SECONDS = 60;

// ─── dates ───────────────────────────────────────────────────

export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atNoon = (y, m, d) => new Date(y, m, d, 12, 0, 0);
const startOfDay = (d) => atNoon(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => atNoon(d.getFullYear(), d.getMonth(), d.getDate() + n);

/**
 * The days a recap covers.
 * @param {{ period: 'month'|'year', year: number, month?: number (0-11) }} selection
 * @param {Date} today  days after today are left out (a month in progress)
 * @param {Date} [since]  account start: earlier days are left out too
 */
export const getRecapRange = ({ period, year, month = 0 }, today = new Date(), since = null) => {
    const isYear = period === 'year';
    const first = isYear ? atNoon(year, 0, 1) : atNoon(year, month, 1);
    const last = isYear ? atNoon(year, 11, 31) : atNoon(year, month + 1, 0);
    const todayNoon = startOfDay(today);
    let start = first;
    if (since && startOfDay(since) > start && startOfDay(since) <= last) start = startOfDay(since);
    const end = last < todayNoon ? last : todayNoon;

    const keys = [];
    for (let d = start; d <= end; d = addDays(d, 1)) keys.push(ymd(d));

    return {
        period: isYear ? 'year' : 'month',
        year,
        month: isYear ? null : month,
        first: ymd(first),
        last: ymd(last),
        start: ymd(start),
        end: ymd(end),
        keys,
        isPartial: end < last,
        label: isYear ? String(year) : `${MONTH_NAMES[month]} ${year}`,
        unit: isYear ? 'year' : 'month',
    };
};

/**
 * The month the setup screen opens on: this month, so what was just logged is there,
 * except in the first week of a month, when the month that just ended is the recap
 * people come for (and this month has hardly started).
 */
export const defaultRecapMonth = (months, today = new Date()) => {
    if (!months.length) return null;
    const current = months[months.length - 1];
    const previous = months[months.length - 2];
    return today.getDate() <= 7 && previous ? previous : current;
};

// ─── formatting ──────────────────────────────────────────────

export const formatNumber = (n) => String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const formatMinutes = (minutes) => {
    const m = Math.round(minutes || 0);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest ? `${h}h ${rest}m` : `${h}h`;
};

const plural = (n, one, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`;
const joinNames = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

// ─── per-day activity ────────────────────────────────────────

const EMPTY_DAY = { prayers: {}, quranSeconds: 0, quranGoalMinutes: 0, dhikr: {}, journal: { entries: 0, reflections: 0, guided: 0, free: 0 }, marked: {} };

const prayerCount = (day) => PRAYERS.filter((p) => day.prayers?.[p]).length;
const dhikrTotal = (day) => Object.values(day.dhikr || {}).reduce((s, v) => s + (Number(v) || 0), 0);

/** Something was logged in the app (prayers ticked, dhikr counted, reading timed, entry written). */
export const loggedIn = {
    prayer: (day) => prayerCount(day) > 0,
    quran: (day) => (day.quranSeconds || 0) >= QURAN_ACTIVE_SECONDS,
    dhikr: (day) => dhikrTotal(day) > 0,
    journal: (day) => (day.journal?.entries || 0) > 0,
};

/**
 * Rings marked done by hand on the dashboard count the day as active and the ring's
 * goal as completed (streaks, calendar, days with activity), but never add amounts:
 * a marked prayer ring is not five prayers and a marked dhikr ring adds no repetitions.
 */
const markedIn = (item) => (day) => !!day.marked?.[item];
export const activeIn = Object.fromEntries(RECAP_ITEMS.map((item) => [item, (day) => loggedIn[item](day) || markedIn(item)(day)]));
/** Days marked done by hand with nothing logged in the app for that ring. */
const markedOnly = (list, item) => list.filter((d) => markedIn(item)(d) && !loggedIn[item](d)).length;
const markedNote = (count) => (count ? ` Plus ${plural(count, 'day')} marked done on the dashboard.` : '');

/** Longest and trailing run of `true` in a list of booleans. */
const streaks = (flags) => {
    let longest = 0;
    let run = 0;
    for (const f of flags) {
        run = f ? run + 1 : 0;
        if (run > longest) longest = run;
    }
    return { longest, current: run };
};

// ─── the recap ───────────────────────────────────────────────

/**
 * @param {Object<string, Object>} days  stored days by "YYYY-MM-DD" (see EMPTY_DAY for the shape)
 * @param {ReturnType<typeof getRecapRange>} range
 * @param {{ tracked?: string[], show?: string[], today?: Date }} options
 *   tracked: rings the user has turned on (count toward "categories")
 *   show:    rings on the shareable card (the rest stay in private insights)
 */
export const buildRecap = (days, range, { tracked = RECAP_ITEMS, show = RECAP_ITEMS, today = new Date() } = {}) => {
    const list = range.keys.map((key) => ({ key, ...EMPTY_DAY, ...(days?.[key] || {}) }));
    const n = list.length;
    const unit = range.unit;
    const trackedItems = RECAP_ITEMS.filter((i) => tracked.includes(i));
    const categories = trackedItems.length ? trackedItems : RECAP_ITEMS;

    // Prayer
    const byPrayer = PRAYERS.map((name) => ({ name, count: list.filter((d) => d.prayers?.[name]).length }));
    const prayerLogged = byPrayer.reduce((s, p) => s + p.count, 0);
    const fullDayFlags = list.map((d) => prayerCount(d) === PRAYERS.length);
    const everyDay = n > 0 ? byPrayer.filter((p) => p.count === n).map((p) => p.name) : [];
    const sortedPrayers = [...byPrayer].sort((a, b) => a.count - b.count);
    const weakest = sortedPrayers[0];
    const strongest = sortedPrayers[sortedPrayers.length - 1];
    // Ties are named together, in prayer order: "Dhuhr, Asr and Maghrib were…"
    const tiedWith = (count) => byPrayer.filter((p) => p.count === count).map((p) => p.name);
    const topNames = tiedWith(strongest.count);
    const lowNames = tiedWith(weakest.count);
    const growText = (names) => `${joinNames(names)} ${names.length > 1 ? 'are' : 'is'} where this ${unit} had room to grow.`;
    const prayerMarked = markedOnly(list, 'prayer');
    let prayerInsight;
    if (!prayerLogged && prayerMarked) prayerInsight = `Prayer was marked done on ${plural(prayerMarked, 'day')}. Tick each prayer on Prayer Times to see which ones.`;
    else if (!prayerLogged) prayerInsight = `No prayers were logged this ${unit}. Tick them off on Prayer Times to see them here.`;
    else if (everyDay.length === PRAYERS.length) prayerInsight = 'Every prayer was logged every day. Alhamdulillah.';
    else if (everyDay.length) prayerInsight = `${joinNames(everyDay)} ${everyDay.length > 1 ? 'were' : 'was'} logged every day. ${growText(lowNames)}`;
    else if (strongest.count === weakest.count) prayerInsight = `Each prayer was logged on ${plural(weakest.count, 'day')}.`;
    else prayerInsight = `${joinNames(topNames)} ${topNames.length > 1 ? 'were your most consistent prayers' : 'was your most consistent prayer'}. ${growText(lowNames)}`;

    const prayer = {
        logged: prayerLogged,
        possible: n * PRAYERS.length,
        outOf: n,
        fullDays: fullDayFlags.filter(Boolean).length,
        avgPerDay: n ? Math.round((prayerLogged / n) * 10) / 10 : 0,
        longestFullStreak: streaks(fullDayFlags).longest,
        activeDays: list.filter(activeIn.prayer).length,
        markedDays: prayerMarked,
        byPrayer,
        everyDay,
        insight: prayerLogged ? prayerInsight + markedNote(prayerMarked) : prayerInsight,
    };

    // Dhikr
    const dhikrByName = {};
    for (const d of list) {
        for (const [name, count] of Object.entries(d.dhikr || {})) {
            const c = Number(count) || 0;
            if (c > 0) dhikrByName[name] = (dhikrByName[name] || 0) + c;
        }
    }
    const dhikrList = Object.entries(dhikrByName).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    const dhikrTotalAll = dhikrList.reduce((s, x) => s + x.count, 0);
    const dhikrFlags = list.map(activeIn.dhikr);
    const dhikrDays = dhikrFlags.filter(Boolean).length;
    const dhikrCountedDays = list.filter(loggedIn.dhikr).length;
    const dhikrMarked = markedOnly(list, 'dhikr');
    const dhikr = {
        total: dhikrTotalAll,
        activeDays: dhikrDays,
        markedDays: dhikrMarked,
        outOf: n,
        avgPerActiveDay: dhikrCountedDays ? Math.round(dhikrTotalAll / dhikrCountedDays) : 0,
        longestStreak: streaks(dhikrFlags).longest,
        byName: dhikrList,
        insight: dhikrTotalAll
            ? `${dhikrList[0].name} was your most repeated dhikr, ${plural(dhikrList[0].count, 'time')} this ${unit}.${markedNote(dhikrMarked)}`
            : dhikrMarked
                ? `Dhikr was marked done on ${plural(dhikrMarked, 'day')}. Use the Dhikr counter to see your counts here.`
                : `No dhikr was counted this ${unit}. Use the Dhikr counter to see it here.`,
    };

    // Quran
    const quranMinutes = list.reduce((s, d) => s + (d.quranSeconds || 0), 0) / 60;
    const quranFlags = list.map(activeIn.quran);
    const quranDays = quranFlags.filter(Boolean).length;
    const quranTimedDays = list.filter(loggedIn.quran).length;
    const quranMarked = markedOnly(list, 'quran');
    // A ring marked done counts as the goal completed that day
    const goalMetDays = list.filter((d) => (d.quranGoalMinutes > 0 && d.quranSeconds >= d.quranGoalMinutes * 60) || markedIn('quran')(d)).length;
    const quran = {
        minutes: Math.round(quranMinutes),
        activeDays: quranDays,
        markedDays: quranMarked,
        outOf: n,
        goalMetDays,
        avgMinutesPerActiveDay: quranTimedDays ? Math.round(quranMinutes / quranTimedDays) : 0,
        longestStreak: streaks(quranFlags).longest,
        insight: !quranTimedDays && !goalMetDays
            ? (quranMarked
                ? `Quran was marked done on ${plural(quranMarked, 'day')}. Reading time is counted while a surah is open.`
                : `No Quran reading was timed this ${unit}. Reading time is counted while a surah is open.`)
            : goalMetDays
                ? `You stayed consistent with your Quran reading goal for ${plural(goalMetDays, 'day')} this ${unit}.`
                : `You read on ${plural(quranDays, 'day')}, ${formatMinutes(quranMinutes / quranTimedDays)} on average.`,
    };

    // Journal
    const journalFlags = list.map(activeIn.journal);
    const journalDays = journalFlags.filter(Boolean).length;
    const journalMarked = markedOnly(list, 'journal');
    const sumJ = (k) => list.reduce((s, d) => s + (d.journal?.[k] || 0), 0);
    const journal = {
        entries: sumJ('entries'),
        reflections: sumJ('reflections'),
        guided: sumJ('guided'),
        free: sumJ('free'),
        activeDays: journalDays,
        markedDays: journalMarked,
        outOf: n,
        longestStreak: streaks(journalFlags).longest,
    };
    const writtenDays = list.filter(loggedIn.journal).length;
    journal.insight = !journal.entries
        ? (journalMarked ? `Journaling was marked done on ${plural(journalMarked, 'day')}.` : `No journal entries this ${unit}.`)
        : `You wrote on ${plural(writtenDays, 'day')}${journal.reflections ? `, including ${plural(journal.reflections, 'Quran reflection')}` : ''}.${markedNote(journalMarked)}`;

    // Consistency (all tracked rings, whatever is on the card)
    const perDay = list.map((d) => {
        const active = categories.filter((c) => activeIn[c](d));
        return { key: d.key, categories: active.length, items: active };
    });
    const activeFlags = perDay.map((d) => d.categories > 0);
    const daysActive = activeFlags.filter(Boolean).length;
    // Today isn't over: an empty today doesn't break the current streak
    const todayKey = ymd(today);
    const flagsForCurrent = perDay.length && perDay[perDay.length - 1].key === todayKey && !activeFlags[activeFlags.length - 1]
        ? activeFlags.slice(0, -1)
        : activeFlags;
    const { longest, current } = { longest: streaks(activeFlags).longest, current: streaks(flagsForCurrent).current };

    const trend = range.period === 'year' ? monthTrend(perDay) : weekTrend(perDay);
    // Reading time per week (month) or per month (year), for the Quran insights
    const minutesByKey = Object.fromEntries(list.map((d) => [d.key, (d.quranSeconds || 0) / 60]));
    quran.trend = (range.period === 'year' ? monthTrend : weekTrend)(perDay.map((d) => ({ ...d, minutes: minutesByKey[d.key] })))
        .map((b) => ({ label: b.label, minutes: Math.round(b.minutes) }));

    let milestone = null;
    if (prayer.everyDay.length === PRAYERS.length) milestone = 'Every prayer logged, every day';
    else if (prayer.everyDay.length) milestone = `Every ${joinNames(prayer.everyDay)} logged`;
    else if (n > 1 && daysActive === n) milestone = `Active every day this ${unit}`;
    else if (longest >= 7) milestone = `${longest}-day streak`;
    else if (daysActive) milestone = `${plural(daysActive, 'day')} with activity`;

    const consistency = {
        daysActive,
        outOf: n,
        longestStreak: longest,
        currentStreak: current,
        categoryCount: categories.length,
        perDay,
        trend,
        milestone,
    };

    // Shareable card
    const ratio = n ? daysActive / n : 0;
    const cardItems = RECAP_ITEMS.filter((i) => show.includes(i)).map((id) => {
        if (id === 'prayer') return { id, label: ITEM_LABELS[id], value: formatNumber(prayer.logged), caption: prayer.logged === 1 ? 'prayer logged' : 'prayers logged' };
        if (id === 'dhikr') return { id, label: ITEM_LABELS[id], value: formatNumber(dhikr.total), caption: dhikr.total === 1 ? 'repetition' : 'repetitions' };
        if (id === 'quran') return { id, label: ITEM_LABELS[id], value: formatMinutes(quran.minutes), caption: 'spent reading' };
        return { id, label: ITEM_LABELS[id], value: formatNumber(journal.entries), caption: journal.entries === 1 ? 'entry completed' : 'entries completed' };
    });
    const card = {
        titleTop: range.period === 'year' ? 'A Year of' : 'A Month of',
        titleBottom: ratio >= 0.5 ? 'Showing Up' : ratio > 0 ? 'Small Steps' : 'New Beginnings',
        subtitle: range.label,
        items: cardItems,
        daysActive,
        outOf: n,
        // One dot per day (month) or per week (year)
        dots: range.period === 'year' ? weekDots(perDay) : activeFlags,
        dotsLabel: range.period === 'year' ? 'weeks' : 'days',
        blessing: 'May Allah accept your efforts and keep you steadfast.',
    };

    return { range, prayer, dhikr, quran, journal, consistency, card };
};

/** Sunday-to-Saturday weeks of a month: "Wk 1 … Wk 5", active days / days in range. */
const weekTrend = (perDay) => {
    const weeks = [];
    let current = null;
    for (const d of perDay) {
        const [y, m, dd] = d.key.split('-').map(Number);
        const weekday = new Date(y, m - 1, dd, 12).getDay();
        if (!current || weekday === 0) {
            current = { label: `Wk ${weeks.length + 1}`, active: 0, total: 0 };
            weeks.push(current);
        }
        current.total += 1;
        current.minutes = (current.minutes || 0) + (d.minutes || 0);
        if (d.categories > 0) current.active += 1;
    }
    return weeks;
};

const monthTrend = (perDay) => {
    const months = new Map();
    for (const d of perDay) {
        const m = Number(d.key.slice(5, 7)) - 1;
        if (!months.has(m)) months.set(m, { label: MONTH_SHORT[m], active: 0, total: 0 });
        const entry = months.get(m);
        entry.total += 1;
        entry.minutes = (entry.minutes || 0) + (d.minutes || 0);
        if (d.categories > 0) entry.active += 1;
    }
    return [...months.values()];
};

const weekDots = (perDay) => weekTrend(perDay).map((w) => w.active > 0);

/**
 * Turn the stored Firestore documents of one day into the shape buildRecap reads.
 * Unknown/extra fields (streak, timestamps…) are ignored.
 */
export const normalizeStoredDay = ({ prayers, quran, dhikr, journal, rings } = {}) => {
    const day = { prayers: {}, quranSeconds: 0, quranGoalMinutes: 0, dhikr: {}, journal: { entries: 0, reflections: 0, guided: 0, free: 0 }, marked: {} };
    if (rings) {
        day.marked = {
            prayer: rings.prayers === true,
            quran: rings.quran === true,
            dhikr: rings.dhikr === true,
            journal: rings.journaling === true,
        };
    }
    if (prayers) for (const p of PRAYERS) day.prayers[p] = prayers[p] === true;
    if (quran) {
        day.quranSeconds = Number(quran.actualSecondsDay) || Math.round((Number(quran.actualMinutesDay) || 0) * 60);
        day.quranGoalMinutes = Number(quran.goalMinutes) || 0;
    }
    if (dhikr) {
        const skip = new Set(['streak', 'streakUpdatedAt', 'lastUpdated', 'date', 'updatedAt']);
        for (const [k, v] of Object.entries(dhikr)) {
            if (!skip.has(k) && typeof v === 'number' && v > 0) day.dhikr[k] = v;
        }
    }
    if (journal && Array.isArray(journal.entries)) {
        const entries = journal.entries.filter((e) => e && !e.isArchived);
        day.journal = {
            entries: entries.length,
            reflections: entries.filter((e) => e.mode === 'Quran Reflection').length,
            guided: entries.filter((e) => e.mode === 'Guided').length,
            free: entries.filter((e) => e.mode !== 'Guided' && e.mode !== 'Quran Reflection').length,
        };
    }
    return day;
};
