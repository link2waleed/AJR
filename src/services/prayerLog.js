/**
 * Rules for the daily prayer log (users/{uid}/daily-prayers/{YYYY-MM-DD}) when the
 * Prayers ring is ticked on the dashboard, agreed with the AJR team:
 *
 *  1. Ticking Prayers on the dashboard logs all five prayers: the day is completed.
 *  2. Ticking each prayer on Prayer Times counts each one; five = the day is completed.
 *  3. Only some prayers ticked: only those count; the day is not completed.
 *  4. Some ticked on Prayer Times, then Prayers ticked on the dashboard: the ones
 *     already logged stay, the missing ones are added, and the day is completed.
 *
 * The prayers the dashboard tick added are remembered (addedFromDashboard), so taking
 * the tick back removes only those and keeps what the user logged themselves.
 * Plain functions, no Firebase: FirebaseService does the reading and writing.
 */
export const PRAYER_NAMES = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

/** All five prayers of a stored day are logged. */
export const isPrayerDayComplete = (stored) => PRAYER_NAMES.every((p) => stored?.[p] === true);

/** Fields to merge into today's prayer log when Prayers is ticked on the dashboard. */
export const completeFromDashboard = (stored = {}) => {
    const added = PRAYER_NAMES.filter((p) => stored?.[p] !== true);
    const previouslyAdded = Array.isArray(stored?.addedFromDashboard) ? stored.addedFromDashboard : [];
    const update = Object.fromEntries(PRAYER_NAMES.map((p) => [p, true]));
    // Ticking twice keeps the record of what the first tick added
    update.addedFromDashboard = PRAYER_NAMES.filter((p) => added.includes(p) || previouslyAdded.includes(p));
    return { update, added };
};

/** Fields to merge when the dashboard tick is taken back: only the prayers it added are removed. */
export const undoDashboardCompletion = (stored = {}) => {
    const added = Array.isArray(stored?.addedFromDashboard) ? stored.addedFromDashboard.filter((p) => PRAYER_NAMES.includes(p)) : [];
    return { update: Object.fromEntries(added.map((p) => [p, false])), removed: added };
};
