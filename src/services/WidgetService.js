/**
 * WidgetService.js
 * Bridge between React Native app and iOS/Android home screen widgets.
 *
 * Collects widget-relevant data from existing services, serialises it
 * into a JSON payload, writes it to shared storage, and requests widget updates.
 *
 * Flow: RN App → WidgetService → Shared Storage → iOS WidgetKit / Android AppWidget
 */

import { Platform, NativeModules, AppState } from 'react-native';
import FirebaseService from './FirebaseService';

const APP_GROUP = 'group.team886wd44fqb.ajr.app';
const WIDGET_DATA_KEY = 'ajr_widget_data';

// ── Circle Widget Caching (Quota Protection) ──
let cachedCircleData = { hasCircles: false, name: '', percentage: 0, otherCirclesCount: 0 };
let lastCircleFetchTimestamp = 0;
let lastUserPercentages = { salah: -1, quran: -1, dhikr: -1, journal: -1 };

// Invalidate cache when app is foregrounded so widgets get fresh group data
if (Platform.OS === 'ios' || Platform.OS === 'android') {
    AppState.addEventListener('change', (nextAppState) => {
        if (nextAppState === 'active') {
            lastCircleFetchTimestamp = 0;
        }
    });
}

/**
 * Lazy-load ExtensionStorage to avoid crashes on Android or when
 * the native module is not yet available.
 */
let _storage = null;
function getStorage() {
    if (_storage) return _storage;
    try {
        const { ExtensionStorage } = require('@bacons/apple-targets');
        _storage = new ExtensionStorage(APP_GROUP);
        return _storage;
    } catch (e) {
        console.warn('WidgetService: ExtensionStorage not available', e.message);
        return null;
    }
}

function reloadWidgets() {
    if (Platform.OS === 'ios') {
        try {
            const { ExtensionStorage } = require('@bacons/apple-targets');
            ExtensionStorage.reloadWidget();
        } catch (e) {
            console.warn('WidgetService: Could not reload iOS widgets', e.message);
        }
    } else if (Platform.OS === 'android') {
        try {
            const { AJRWidgetBridge } = NativeModules;
            if (AJRWidgetBridge) {
                AJRWidgetBridge.reloadWidgets();
            }
        } catch (e) {
            console.warn('WidgetService: Could not reload Android widgets', e.message);
        }
    }
}

/**
 * Format seconds remaining into a human-readable string.
 * Examples: "2h 15m", "45m", "3m"
 */
function formatTimeRemaining(totalSeconds) {
    if (totalSeconds <= 0) return '—';
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    if (hours > 0) {
        return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
}

const WidgetService = {
    /**
     * Force invalidates the circle data cache so the next widget update
     * fetches fresh statistics (e.g. after creating a circle or toggling progress).
     */
    invalidateCircleCache() {
        lastCircleFetchTimestamp = 0;
    },

    /**
     * Fetches circle data safely protecting Firestore Quotas.
     */
    async getCircleWidgetData() {
        const now = Date.now();
        // Return cache if it's less than 5 minutes old
        if (now - lastCircleFetchTimestamp < 5 * 60 * 1000) {
            return cachedCircleData;
        }

        try {
            const circles = await FirebaseService.getUserCircles();
            if (circles && circles.length > 0) {
                const primaryCircle = circles[0];
                const averages = await FirebaseService.getCircleMemberRingAverages(primaryCircle.id);
                cachedCircleData = {
                    hasCircles: true,
                    name: primaryCircle.name,
                    percentage: averages.overall || 0,
                    otherCirclesCount: circles.length - 1
                };
            } else {
                cachedCircleData = { hasCircles: false, name: '', percentage: 0, otherCirclesCount: 0 };
            }
            lastCircleFetchTimestamp = now;
        } catch (e) {
            console.warn('WidgetService: Failed to fetch circle data', e);
        }
        return cachedCircleData;
    },

    /**
     * Main entry point. Collects all relevant data and pushes it to the
     * widget extension via the shared App Group UserDefaults (iOS) or
     * SharedPreferences (Android).
     *
     * @param {Object} params
     * @param {Object} params.prayerStats      - { completed, total }
     * @param {Object} params.quranStats       - { seconds, goalMinutes }
     * @param {Object} params.dhikrStats       - { totalCompleted, totalGoal }
     * @param {Object} params.journalStats     - { completedToday }
     * @param {Object} params.activityCompletion - { prayers, quran, dhikr, journaling }
     * @param {Object} params.selectedActivities - { prayers, quran, dhikr, journaling }
     * @param {Object} params.nextSalah        - { name, timeString } (from PrayerTimeService)
     * @param {Object} params.prayerTimings    - full timings object with Fajr, Dhuhr, etc.
     * @param {string} params.timezone         - IANA timezone
     */
    async updateWidgetData({
        prayerStats = { completed: 0, total: 5 },
        quranStats = { seconds: 0, goalMinutes: 15 },
        dhikrStats = { totalCompleted: 0, totalGoal: 0 },
        journalStats = { completedToday: false },
        activityCompletion = {},
        selectedActivities = {},
        nextSalah = null,
        prayerTimings = null,
        timezone = null,
    } = {}) {
        // Support both iOS and Android
        if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;

        try {
            // ── Salah ring percentage ──
            const salahPct = activityCompletion.prayers
                ? 100
                : Math.min(Math.round((prayerStats.completed / (prayerStats.total || 5)) * 100), 100);

            // ── Quran ring percentage ──
            const quranGoalSec = (quranStats.goalMinutes || 15) * 60;
            const quranPct = activityCompletion.quran
                ? 100
                : (quranGoalSec > 0
                    ? Math.min(Math.round((quranStats.seconds / quranGoalSec) * 100), 100)
                    : 0);

            // ── Dhikr ring percentage ──
            const dhikrPct = activityCompletion.dhikr
                ? 100
                : (dhikrStats.totalGoal > 0
                    ? Math.min(Math.round((dhikrStats.totalCompleted / dhikrStats.totalGoal) * 100), 100)
                    : 0);

            // ── Journal ring percentage ──
            const journalPct = activityCompletion.journaling
                ? 100
                : (journalStats && journalStats.completedToday ? 100 : 0);

            // ── Overall progress (only selected activities) ──
            let totalPct = 0;
            let count = 0;
            if (selectedActivities.prayers) { totalPct += salahPct; count++; }
            if (selectedActivities.quran) { totalPct += quranPct; count++; }
            if (selectedActivities.dhikr) { totalPct += dhikrPct; count++; }
            if (selectedActivities.journaling) { totalPct += journalPct; count++; }
            const overallProgress = count > 0 ? Math.round(totalPct / count) : 0;

            // ── Next Salah calculation & Schedule ──
            let nextSalahData = { name: '—', timeRemaining: '—', timeString: '—', targetDateString: null, schedule: [] };
            if (prayerTimings && timezone) {
                try {
                    // Sunrise is shown as "next" between Fajr and Dhuhr
                    const PRAYERS = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
                    const now = new Date();
                    const PrayerTimeService = require('./PrayerTimeService').default;
                    const { buildDayInstants, projectInstantsToDay } = require('./prayer/time');
                    // Fallback without location: anchor HH:MM to today once, then shift by whole days (DST-safe)
                    const fallbackToday = buildDayInstants(prayerTimings, timezone, now);
                    const StorageService = require('./StorageService').default;
                    const location = await StorageService.getLocation();
                    const hasLocation = Number.isFinite(location?.latitude) && Number.isFinite(location?.longitude);
                    const settings = hasLocation
                        ? await PrayerTimeService.getCalculationSettings(location.latitude, location.longitude).catch(() => null)
                        : null;

                    // Exact instants for today and the next 7 days, so the widget
                    // stays correct across midnight, DST changes and seasonal drift,
                    // and always has a "next" prayer for 7 full days without the app.
                    const schedule = [];
                    for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
                        const date = new Date();
                        date.setHours(12, 0, 0, 0);
                        date.setDate(date.getDate() + dayOffset);

                        let instants = null;
                        let dayTimezone = timezone;
                        if (hasLocation) {
                            try {
                                const day = await PrayerTimeService.getPrayerTimesForDate(
                                    location.latitude, location.longitude, date, settings ? { settings } : {}
                                );
                                instants = day.instants;
                                dayTimezone = day.timezone;
                            } catch (e) { /* fall back below */ }
                        }
                        if (!instants) instants = projectInstantsToDay(fallbackToday, timezone, date);

                        PRAYERS.forEach((prayerName) => {
                            const at = instants[prayerName];
                            if (!at || at.getTime() <= now.getTime()) return;
                            schedule.push({
                                name: prayerName,
                                timeString: PrayerTimeService.formatHHMM(at, dayTimezone),
                                targetDateString: at.toISOString(),
                                targetDateMs: at.getTime(),
                            });
                        });
                    }

                    schedule.sort((a, b) => a.targetDateMs - b.targetDateMs);
                    const uniqueSchedule = schedule.filter(
                        (item, i) => i === 0 || item.targetDateString !== schedule[i - 1].targetDateString
                    );

                    if (uniqueSchedule.length > 0) {
                        const next = uniqueSchedule[0];
                        let diffMinutes = Math.floor((next.targetDateMs - now.getTime()) / 60000);
                        let timeRemaining = formatTimeRemaining(diffMinutes * 60);

                        nextSalahData = {
                            name: next.name,
                            timeRemaining,
                            timeString: next.timeString,
                            targetDateString: next.targetDateString,
                            schedule: uniqueSchedule.map(s => ({
                                name: s.name,
                                timeString: s.timeString,
                                targetDateString: s.targetDateString
                            }))
                        };
                    }
                } catch (e) {
                    console.warn('WidgetService: Error calculating widget schedule', e);
                }
            } else if (nextSalah && nextSalah.name) {
                // Fallback if timings/timezone not available
                nextSalahData = {
                    name: nextSalah.name,
                    timeRemaining: '—',
                    timeString: nextSalah.timeString || '—',
                    targetDateString: null,
                    schedule: []
                };
            }

            // Invalidate circle cache if user's own progress has changed
            const percentagesChanged = 
                lastUserPercentages.salah !== salahPct ||
                lastUserPercentages.quran !== quranPct ||
                lastUserPercentages.dhikr !== dhikrPct ||
                lastUserPercentages.journal !== journalPct;
            
            if (percentagesChanged) {
                lastCircleFetchTimestamp = 0;
                lastUserPercentages = { salah: salahPct, quran: quranPct, dhikr: dhikrPct, journal: journalPct };
            }

            const circleData = await this.getCircleWidgetData();

            const payload = {
                salah: { percentage: salahPct, completed: prayerStats.completed, total: prayerStats.total || 5, isActive: !!selectedActivities.prayers },
                quran: { percentage: quranPct, isActive: !!selectedActivities.quran },
                dhikr: { percentage: dhikrPct, isActive: !!selectedActivities.dhikr },
                journal: { percentage: journalPct, isActive: !!selectedActivities.journaling },
                hasJournalActive: !!selectedActivities.journaling,
                overallProgress,
                nextSalah: nextSalahData,
                circleData: {
                    hasCircles: circleData.hasCircles || false,
                    name: circleData.name || '',
                    percentage: circleData.percentage || 0,
                    otherCirclesCount: circleData.otherCirclesCount || 0
                },
                lastUpdated: new Date().toISOString(),
            };

            const payloadJson = JSON.stringify(payload);

            if (Platform.OS === 'ios') {
                const storage = getStorage();
                if (storage) {
                    storage.set(WIDGET_DATA_KEY, payloadJson);
                    reloadWidgets();
                    console.log('WidgetService: iOS widget data updated', payloadJson);
                }
            } else if (Platform.OS === 'android') {
                try {
                    const { AJRWidgetBridge } = NativeModules;
                    if (AJRWidgetBridge) {
                        AJRWidgetBridge.setWidgetData(payloadJson);
                        console.log('WidgetService: Android widget data updated', payloadJson);
                    }
                } catch (e) {
                    console.warn('WidgetService: Failed to update Android widgets', e.message);
                }
            }
        } catch (error) {
            console.error('WidgetService: Error updating widget data', error);
        }
    },

    /**
     * Updates widget data by fetching all statistics directly from Firestore.
     * Useful for background fetches or silent push notification handlers.
     */
    async updateWidgetDataFromFirestore() {
        try {
            const currentUser = require('@react-native-firebase/auth').default().currentUser;
            if (!currentUser) {
                console.log('WidgetService: No authenticated user, skipping background update');
                return;
            }

            this.invalidateCircleCache();

            // Load onboarding info (selectedActivities, goals)
            const info = await FirebaseService.getOnboardingInfo();
            const selectedActivities = info?.selectedActivities || {};
            const quranGoalMinutes = info?.quran?.minutesDay || 15;
            let quranSeconds = info?.quran?.actualSecondsDay || 0;
            const dhikrGoals = info?.dikar || [];
            const dhikrTotalGoal = dhikrGoals.reduce((sum, item) => sum + (item.counter || 0), 0);

            // Load activity progress
            const activityCompletion = await FirebaseService.getActivityProgress();

            // Get today's local date key
            const todayStr = FirebaseService.getLocalDateKey();

            // Fetch stats using FirebaseService helpers
            let prayerCompletedCount = 0;
            try {
                const prayerCompletionData = await FirebaseService.getPrayerCompletion();
                prayerCompletedCount = Object.values(prayerCompletionData).filter(v => v === true).length;
            } catch (e) {
                console.warn('WidgetService: Error fetching prayer progress for background:', e);
            }

            try {
                const dailyReadingTime = await FirebaseService.getDailyReadingTime();
                if (dailyReadingTime > 0) {
                    quranSeconds = dailyReadingTime;
                }
            } catch (e) {
                console.warn('WidgetService: Error fetching quran reading time for background:', e);
            }

            let dhikrTotalCompleted = 0;
            try {
                const dhikrProgressData = await FirebaseService.getDhikrProgress();
                dhikrTotalCompleted = Object.values(dhikrProgressData).reduce((sum, val) => sum + (val || 0), 0);
            } catch (e) {
                console.warn('WidgetService: Error fetching dhikr progress for background:', e);
            }

            let journalCompletedToday = false;
            try {
                const journalStatsResult = await FirebaseService.getJournalStats();
                journalCompletedToday = journalStatsResult.completedToday;
            } catch (e) {
                console.warn('WidgetService: Error fetching journal stats for background:', e);
            }

            // Fetch cached timings and next salah
            let prayerTimings = null;
            let timezone = null;
            let nextSalah = null;
            try {
                const StorageService = require('./StorageService').default;
                const PrayerTimeService = require('./PrayerTimeService').default;
                // Calculate fresh on the device (works offline, any day). The cache
                // only holds today's times, so relying on it alone would blank the
                // widget's schedule when this runs on a later day.
                const location = await StorageService.getLocation();
                if (location?.latitude && location?.longitude) {
                    const prayerData = await PrayerTimeService.getCompletePrayerData(
                        location.latitude, location.longitude
                    );
                    if (prayerData?.timings && prayerData?.timezone) {
                        prayerTimings = prayerData.timings;
                        timezone = prayerData.timezone;
                        nextSalah = { name: prayerData.nextPrayer, timeString: prayerData.nextPrayerTime };
                    }
                }
                if (!prayerTimings) {
                    const fullData = await StorageService.getFullTimings();
                    if (fullData?.timings && fullData?.timezone) {
                        prayerTimings = fullData.timings;
                        timezone = fullData.timezone;
                    }
                }
            } catch (e) {
                console.warn('WidgetService: Error calculating next salah in background', e);
            }

            await this.updateWidgetData({
                prayerStats: { completed: prayerCompletedCount, total: 5 },
                quranStats: { seconds: quranSeconds, goalMinutes: quranGoalMinutes },
                dhikrStats: { totalCompleted: dhikrTotalCompleted, totalGoal: dhikrTotalGoal },
                journalStats: { completedToday: journalCompletedToday },
                activityCompletion,
                selectedActivities,
                nextSalah,
                prayerTimings,
                timezone,
            });

            console.log('WidgetService: Widget updated successfully from Firestore in background');
        } catch (error) {
            console.error('WidgetService: Failed to update widget data from Firestore', error);
        }
    },

    /**
     * Force a widget reload without writing new data.
     * Useful when you know the underlying data has changed
     * but don't have all the parameters handy.
     */
    reload() {
        if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
        reloadWidgets();
    },
};

export default WidgetService;
