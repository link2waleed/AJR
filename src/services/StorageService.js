import AsyncStorage from '@react-native-async-storage/async-storage';

// Storage keys
const STORAGE_KEYS = {
    LOCATION: '@ajr_user_location',
    PRAYER_TIMES: '@ajr_prayer_times',
    FULL_TIMINGS: '@ajr_full_timings',       // all prayer times (Fajr, Dhuhr, Asr, Maghrib, Isha)
    PERMISSION_STATUS: '@ajr_location_permission',
    LOCATION_ENABLED: '@ajr_location_enabled',
    WEATHER_UNIT: '@ajr_weather_unit',
    LAST_COUNTRY: '@ajr_last_country',       // Track country for region change detection
    DHIKR_OFFSETS: '@ajr_dhikr_offsets',
    SCHOOL_PREFERENCE: '@ajr_school_preference',
    PRAYER_ADJUSTMENTS: '@ajr_prayer_adjustments',
    CALC_METHOD: '@ajr_calc_method',           // 'auto' or a key from services/prayer/methods.js
    HIGH_LAT_RULE: '@ajr_high_latitude_rule',  // 'auto' | 'middleofthenight' | 'seventhofthenight' | 'twilightangle'
    PRAYER_GEO: '@ajr_prayer_geo',             // reverse-geocode cache used to pick the method
    PRAYER_SETTINGS_STAMP: '@ajr_prayer_settings_stamp', // { updatedAt, uid } of the last local change/sync
    PRAYER_NOTIF_SETTINGS: '@ajr_prayer_notification_settings', // { uid, settings } last known per-prayer notification choices
    DAY_SNAPSHOT: '@ajr_prayer_day_snapshot',  // today's full prayer data, shown instantly at launch
    LONDON_TIMETABLE: '@ajr_london_timetable', // official London Unified timetable days already downloaded
};

const LONDON_TIMETABLE_MAX_DAYS = 120;

// London timetable saves run one at a time (see saveLondonTimetableDay)
let londonSaveQueue = Promise.resolve();
const saveLondonTimetableDayNow = async (key, timings) => {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEYS.LONDON_TIMETABLE);
        const all = raw ? JSON.parse(raw) : {};
        all[key] = { timings, savedAt: Date.now() };
        const keys = Object.keys(all);
        if (keys.length > LONDON_TIMETABLE_MAX_DAYS) {
            // Keep the most recently saved days
            keys.sort((a, b) => all[a].savedAt - all[b].savedAt)
                .slice(0, keys.length - LONDON_TIMETABLE_MAX_DAYS)
                .forEach((k) => { delete all[k]; });
        }
        await AsyncStorage.setItem(STORAGE_KEYS.LONDON_TIMETABLE, JSON.stringify(all));
        return true;
    } catch (error) {
        return false;
    }
};

// Helper to create location hash for cache invalidation
const createLocationHash = (latitude, longitude) => {
    // Round to 2 decimal places (~1km precision) for cache purposes
    const roundedLat = Math.round(latitude * 100) / 100;
    const roundedLng = Math.round(longitude * 100) / 100;
    return `${roundedLat},${roundedLng}`;
};

// Helper to get today's date string in device local timezone (NOT UTC)
const getTodayDateString = () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = (today.getMonth() + 1).toString().padStart(2, '0');
    const day = today.getDate().toString().padStart(2, '0');
    return `${year}-${month}-${day}`;
};

/**
 * Get today's date string in a specific IANA timezone.
 * Critical for DST: ensures we use the correct "local day" at the prayer location.
 */
const getDateStringForTimezone = (timezone) => {
    const now = new Date();
    if (timezone && timezone !== 'UTC') {
        try {
            const parts = new Intl.DateTimeFormat('en-US', {
                timeZone: timezone,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).formatToParts(now);
            const year = parts.find(p => p.type === 'year').value;
            const month = parts.find(p => p.type === 'month').value;
            const day = parts.find(p => p.type === 'day').value;
            return `${year}-${month}-${day}`;
        } catch (e) {
            console.warn('StorageService: Invalid timezone for date calc:', timezone);
        }
    }
    return getTodayDateString();
};

/**
 * Get the current timezone abbreviation (e.g., 'BST', 'GMT', 'EDT', 'EST').
 * Used to detect DST transitions — if abbreviation changes, cache must be invalidated.
 */
const getTimezoneAbbr = (timezone) => {
    if (!timezone || timezone === 'UTC') return 'UTC';
    try {
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: timezone,
            timeZoneName: 'short',
        }).formatToParts(new Date());
        return parts.find(p => p.type === 'timeZoneName')?.value || 'UTC';
    } catch (e) {
        return 'UTC';
    }
};

/** Device timezone — cached prayer times are invalid once it changes (travel). */
const getDeviceTz = () => {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch (e) {
        return 'UTC';
    }
};

const StorageService = {

    saveLocation: async (latitude, longitude) => {
        try {
            const locationData = {
                latitude,
                longitude,
                lastUpdated: new Date().toISOString(),
            };
            await AsyncStorage.setItem(
                STORAGE_KEYS.LOCATION,
                JSON.stringify(locationData)
            );
            return true;
        } catch (error) {
            console.error('StorageService: Error saving location:', error);
            return false;
        }
    },

    /**
     * Get stored user location
     * FUTURE: GET from /api/user/location
     */
    getLocation: async () => {
        try {
            const data = await AsyncStorage.getItem(STORAGE_KEYS.LOCATION);
            if (data) {
                return JSON.parse(data);
            }
            return null;
        } catch (error) {
            console.error('StorageService: Error getting location:', error);
            return null;
        }
    },

    /**
     * Save prayer times to storage (cached for one day per location)
     * Includes all display fields for fallback when location is disabled
     * FUTURE: POST to /api/prayer-times/cache
     */
    savePrayerTimes: async (prayerDataToCache, latitude, longitude) => {
        try {
            const timezone = prayerDataToCache.timezone || 'UTC';
            const prayerData = {
                maghrib: prayerDataToCache.maghribTime,
                hijriDate: prayerDataToCache.hijriDate,
                gregorianDate: prayerDataToCache.gregorianDate,
                nextPrayer: prayerDataToCache.nextPrayer,
                nextPrayerTime: prayerDataToCache.nextPrayerTime,
                city: prayerDataToCache.city,
                date: getDateStringForTimezone(timezone),
                locationHash: createLocationHash(latitude, longitude),
                timezone,
                tzAbbr: getTimezoneAbbr(timezone),
                deviceTz: getDeviceTz(),
            };
            await AsyncStorage.setItem(
                STORAGE_KEYS.PRAYER_TIMES,
                JSON.stringify(prayerData)
            );
            return true;
        } catch (error) {
            console.error('StorageService: Error saving prayer times:', error);
            return false;
        }
    },

    /**
     * @param {Object} timings  { Fajr: "05:12", ... }
     * @param {string} date     YYYY-MM-DD in `timezone`
     * @param {string} timezone IANA timezone
     * @param {Object} [extras] { instants, nextFajrAt, previousIshaAt, methodKey } — exact
     *                          instants so consumers never re-derive them from HH:MM
     */
    saveFullTimings: async (timings, date, timezone = 'UTC', extras = {}) => {
        try {
            const tz = timezone || 'UTC';
            const data = {
                timings,
                date: date || getDateStringForTimezone(tz),
                timezone: tz,
                tzAbbr: getTimezoneAbbr(tz),
                deviceTz: getDeviceTz(),
                instants: extras.instants || null,
                nextFajrAt: extras.nextFajrAt || null,
                previousIshaAt: extras.previousIshaAt || null,
                methodKey: extras.methodKey || null,
            };
            console.log(`StorageService: Saving full timings for ${data.date}, tz: ${tz} (${data.tzAbbr})`);
            await AsyncStorage.setItem(STORAGE_KEYS.FULL_TIMINGS, JSON.stringify(data));
            return true;
        } catch (error) {
            console.error('StorageService: Error saving full timings:', error);
            return false;
        }
    },

    getFullTimings: async () => {
        try {
            const raw = await AsyncStorage.getItem(STORAGE_KEYS.FULL_TIMINGS);
            if (!raw) return null;
            const data = JSON.parse(raw);

            const timezone = data.timezone || 'UTC';
            const todayDate = getDateStringForTimezone(timezone);
            const currentTzAbbr = getTimezoneAbbr(timezone);

            // Validate: cached data must be from today
            if (data.date !== todayDate) {
                console.log(`StorageService: Full timings cache stale - cached: ${data.date}, today: ${todayDate}`);
                return null;
            }

            // Validate: DST state must not have changed
            if (data.tzAbbr && data.tzAbbr !== currentTzAbbr) {
                console.log(`StorageService: DST change detected - cached: ${data.tzAbbr}, current: ${currentTzAbbr}. Invalidating.`);
                return null;
            }

            // Validate: device timezone must not have changed (user travelled)
            if (data.deviceTz && data.deviceTz !== getDeviceTz()) {
                console.log(`StorageService: Device timezone changed (${data.deviceTz} → ${getDeviceTz()}). Invalidating.`);
                return null;
            }

            console.log(`StorageService: Retrieved cached timings from ${data.date}, tz: ${timezone} (${currentTzAbbr})`);
            return {
                timings: data.timings,
                timezone,
                instants: data.instants || null,
                nextFajrAt: data.nextFajrAt || null,
                previousIshaAt: data.previousIshaAt || null,
                methodKey: data.methodKey || null,
            };
        } catch (error) {
            console.error('StorageService: Error getting full timings:', error);
            return null;
        }
    },

    /**
     * Today's complete prayer data (as returned by getCompletePrayerData), so
     * the Home screen can show it the moment the app opens. Only returned for
     * the same day, the same place (~1 km), the same DST state and the same
     * phone timezone; a settings change clears it (invalidatePrayerCache).
     */
    saveDaySnapshot: async (data, latitude, longitude) => {
        try {
            const timezone = data.timezone || 'UTC';
            await AsyncStorage.setItem(STORAGE_KEYS.DAY_SNAPSHOT, JSON.stringify({
                data,
                date: getDateStringForTimezone(timezone),
                locationHash: createLocationHash(latitude, longitude),
                timezone,
                tzAbbr: getTimezoneAbbr(timezone),
                deviceTz: getDeviceTz(),
            }));
            return true;
        } catch (error) {
            return false;
        }
    },

    getDaySnapshot: async (latitude, longitude) => {
        try {
            const raw = await AsyncStorage.getItem(STORAGE_KEYS.DAY_SNAPSHOT);
            if (!raw) return null;
            const snap = JSON.parse(raw);
            const timezone = snap.timezone || 'UTC';
            if (snap.date !== getDateStringForTimezone(timezone)) return null;
            if (snap.locationHash !== createLocationHash(latitude, longitude)) return null;
            if (snap.tzAbbr && snap.tzAbbr !== getTimezoneAbbr(timezone)) return null;
            if (snap.deviceTz && snap.deviceTz !== getDeviceTz()) return null;
            return snap.data || null;
        } catch (error) {
            return null;
        }
    },

    /**
     * Official London Unified timetable days already downloaded. A published
     * day never changes, so it is fetched once and kept (last 120 days used).
     * @param {string} key  "YYYY-MM-DD|school"
     */
    getLondonTimetableDay: async (key) => {
        try {
            const raw = await AsyncStorage.getItem(STORAGE_KEYS.LONDON_TIMETABLE);
            return raw ? (JSON.parse(raw)[key]?.timings || null) : null;
        } catch (error) {
            return null;
        }
    },

    saveLondonTimetableDay: (key, timings) => {
        // Saves happen in parallel (yesterday/today/tomorrow); run them one at a
        // time so each read-modify-write sees the previous one.
        londonSaveQueue = londonSaveQueue.then(() => saveLondonTimetableDayNow(key, timings));
        return londonSaveQueue;
    },

    getPrayerTimes: async (latitude, longitude) => {
        try {
            const data = await AsyncStorage.getItem(STORAGE_KEYS.PRAYER_TIMES);
            if (!data) return null;

            const prayerData = JSON.parse(data);
            const timezone = prayerData.timezone || 'UTC';
            const currentDate = getDateStringForTimezone(timezone);
            const currentLocationHash = createLocationHash(latitude, longitude);

            // Validate cache: same day and same location
            if (
                prayerData.date !== currentDate ||
                prayerData.locationHash !== currentLocationHash
            ) {
                console.log(`StorageService: Prayer cache stale - date: ${prayerData.date} vs ${currentDate}`);
                return null;
            }

            // Check for DST transition
            if (prayerData.tzAbbr) {
                const currentTzAbbr = getTimezoneAbbr(timezone);
                if (prayerData.tzAbbr !== currentTzAbbr) {
                    console.log(`StorageService: DST change for ${timezone} - cached: ${prayerData.tzAbbr}, now: ${currentTzAbbr}`);
                    return null;
                }
            }

            if (prayerData.deviceTz && prayerData.deviceTz !== getDeviceTz()) {
                return null;
            }

            return prayerData;
        } catch (error) {
            console.error('StorageService: Error getting prayer times:', error);
            return null;
        }
    },
    getRawPrayerTimes: async () => {
        try {
            const data = await AsyncStorage.getItem(STORAGE_KEYS.PRAYER_TIMES);
            if (!data) return null;
            return JSON.parse(data);
        } catch (error) {
            console.error('StorageService: Error getting raw prayer times:', error);
            return null;
        }
    },

    savePermissionStatus: async (status) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.PERMISSION_STATUS, status);
            return true;
        } catch (error) {
            console.error('StorageService: Error saving permission status:', error);
            return false;
        }
    },


    getPermissionStatus: async () => {
        try {
            const status = await AsyncStorage.getItem(STORAGE_KEYS.PERMISSION_STATUS);
            return status || 'unknown';
        } catch (error) {
            console.error('StorageService: Error getting permission status:', error);
            return 'unknown';
        }
    },


    saveLocationEnabled: async (enabled) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.LOCATION_ENABLED, JSON.stringify(enabled));
            return true;
        } catch (error) {
            console.error('StorageService: Error saving location enabled:', error);
            return false;
        }
    },

    /**
     * Get user preference for location usage
     * Returns true by default if never set (opt-in by default during onboarding)
     */
    getLocationEnabled: async () => {
        try {
            const value = await AsyncStorage.getItem(STORAGE_KEYS.LOCATION_ENABLED);
            if (value === null) {
                return null; // Never set
            }
            return JSON.parse(value);
        } catch (error) {
            console.error('StorageService: Error getting location enabled:', error);
            return null;
        }
    },

    saveWeatherUnit: async (unit) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.WEATHER_UNIT, unit);
            return true;
        } catch (error) {
            console.error('StorageService: Error saving weather unit:', error);
            return false;
        }
    },

    getWeatherUnit: async () => {
        try {
            const unit = await AsyncStorage.getItem(STORAGE_KEYS.WEATHER_UNIT);
            if (unit === 'F' || unit === 'C') {
                return unit;
            }
            return null;
        } catch (error) {
            console.error('StorageService: Error getting weather unit:', error);
            return null;
        }
    },

    // ============ DHIKR OFFSETS ============

    /**
     * Save dhikr offsets
     */
    saveDhikrOffsets: async (offsets) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.DHIKR_OFFSETS, JSON.stringify(offsets));
            return true;
        } catch (error) {
            console.error('StorageService: Error saving dhikr offsets:', error);
            return false;
        }
    },

    /**
     * Get dhikr offsets
     */
    getDhikrOffsets: async () => {
        try {
            const data = await AsyncStorage.getItem(STORAGE_KEYS.DHIKR_OFFSETS);
            return data ? JSON.parse(data) : {};
        } catch (error) {
            console.error('StorageService: Error getting dhikr offsets:', error);
            return {};
        }
    },

    /**
     * Save school preference (0 = Shafi, 1 = Hanafi)
     */
    saveSchoolPreference: async (school) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.SCHOOL_PREFERENCE, JSON.stringify(school));
            return true;
        } catch (error) {
            console.error('StorageService: Error saving school preference:', error);
            return false;
        }
    },

    /**
     * Get the school preference the user explicitly chose.
     * Returns null when never set — PrayerTimeService then uses the regional
     * default (Hanafi in South/Central Asia, Standard elsewhere).
     * Use PrayerTimeService.getCalculationSettings() for the effective value.
     */
    getSchoolPreference: async () => {
        try {
            const data = await AsyncStorage.getItem(STORAGE_KEYS.SCHOOL_PREFERENCE);
            if (data === null) return null;
            const value = JSON.parse(data);
            return value === 0 || value === 1 ? value : null;
        } catch (error) {
            console.error('StorageService: Error getting school preference:', error);
            return null;
        }
    },

    // ============ CALCULATION METHOD ============

    /** 'auto' (default) or a method key from services/prayer/methods.js */
    saveCalculationMethod: async (methodKey) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.CALC_METHOD, methodKey || 'auto');
            return true;
        } catch (error) {
            console.error('StorageService: Error saving calculation method:', error);
            return false;
        }
    },

    getCalculationMethod: async () => {
        try {
            return (await AsyncStorage.getItem(STORAGE_KEYS.CALC_METHOD)) || 'auto';
        } catch (error) {
            console.error('StorageService: Error getting calculation method:', error);
            return 'auto';
        }
    },

    saveHighLatitudeRule: async (rule) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.HIGH_LAT_RULE, rule || 'auto');
            return true;
        } catch (error) {
            console.error('StorageService: Error saving high latitude rule:', error);
            return false;
        }
    },

    getHighLatitudeRule: async () => {
        try {
            return (await AsyncStorage.getItem(STORAGE_KEYS.HIGH_LAT_RULE)) || 'auto';
        } catch (error) {
            console.error('StorageService: Error getting high latitude rule:', error);
            return 'auto';
        }
    },

    /** Reverse-geocode result for a location (~1 km), used to choose the method. */
    savePrayerGeo: async (latitude, longitude, geo) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.PRAYER_GEO, JSON.stringify({
                ...geo,
                locationHash: createLocationHash(latitude, longitude),
                savedAt: new Date().toISOString(),
            }));
            return true;
        } catch (error) {
            console.error('StorageService: Error saving prayer geo:', error);
            return false;
        }
    },

    /** @returns {{ city, country, isoCountryCode, sameLocation: boolean } | null} */
    getPrayerGeo: async (latitude, longitude) => {
        try {
            const raw = await AsyncStorage.getItem(STORAGE_KEYS.PRAYER_GEO);
            if (!raw) return null;
            const data = JSON.parse(raw);
            return { ...data, sameLocation: data.locationHash === createLocationHash(latitude, longitude) };
        } catch (error) {
            return null;
        }
    },

    /** { updatedAt: ms, uid } describing the local prayer calculation settings, or null. */
    getPrayerSettingsStamp: async () => {
        try {
            const raw = await AsyncStorage.getItem(STORAGE_KEYS.PRAYER_SETTINGS_STAMP);
            return raw ? JSON.parse(raw) : null;
        } catch (error) {
            return null;
        }
    },

    savePrayerSettingsStamp: async (stamp) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.PRAYER_SETTINGS_STAMP, JSON.stringify(stamp));
            return true;
        } catch (error) {
            console.error('StorageService: Error saving prayer settings stamp:', error);
            return false;
        }
    },

    /**
     * Last known prayer notification choices (which prayers, sound, reminders),
     * so notifications can be rescheduled offline or before sign-in is restored.
     */
    getPrayerNotificationSettings: async () => {
        try {
            const raw = await AsyncStorage.getItem(STORAGE_KEYS.PRAYER_NOTIF_SETTINGS);
            return raw ? JSON.parse(raw) : null;
        } catch (error) {
            return null;
        }
    },

    savePrayerNotificationSettings: async (settings, uid = null) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.PRAYER_NOTIF_SETTINGS, JSON.stringify({ uid, settings, savedAt: Date.now() }));
            return true;
        } catch (error) {
            console.error('StorageService: Error saving prayer notification settings:', error);
            return false;
        }
    },

    clearPrayerNotificationSettings: async () => {
        try {
            await AsyncStorage.removeItem(STORAGE_KEYS.PRAYER_NOTIF_SETTINGS);
            return true;
        } catch (error) {
            return false;
        }
    },

    /** Raw saved prayer calculation preferences (school may be null = regional default). */
    getPrayerCalculationPrefs: async () => {
        const [school, method, highLatitudeRule, adjustments] = await Promise.all([
            StorageService.getSchoolPreference(),
            StorageService.getCalculationMethod(),
            StorageService.getHighLatitudeRule(),
            StorageService.getPrayerAdjustments(),
        ]);
        return { school, method, highLatitudeRule, adjustments };
    },

    /** Overwrite local prayer calculation preferences (e.g. restored from the account). */
    setPrayerCalculationPrefs: async ({ school, method, highLatitudeRule, adjustments }) => {
        try {
            if (school === 0 || school === 1) {
                await StorageService.saveSchoolPreference(school);
            } else {
                await AsyncStorage.removeItem(STORAGE_KEYS.SCHOOL_PREFERENCE);
            }
            await StorageService.saveCalculationMethod(method || 'auto');
            await StorageService.saveHighLatitudeRule(highLatitudeRule || 'auto');
            if (adjustments && typeof adjustments === 'object') {
                await StorageService.savePrayerAdjustments(adjustments);
            } else {
                await StorageService.clearPrayerAdjustments();
            }
            return true;
        } catch (error) {
            console.error('StorageService: Error restoring prayer calculation prefs:', error);
            return false;
        }
    },

    /** Drop cached prayer times so the next read recalculates with new settings. */
    invalidatePrayerCache: async () => {
        try {
            await AsyncStorage.multiRemove([STORAGE_KEYS.PRAYER_TIMES, STORAGE_KEYS.FULL_TIMINGS, STORAGE_KEYS.DAY_SNAPSHOT]);
            return true;
        } catch (error) {
            console.error('StorageService: Error invalidating prayer cache:', error);
            return false;
        }
    },

    // ============ PRAYER ADJUSTMENTS ============

    /**
     * Save prayer time adjustments (offsets in minutes per prayer)
     * e.g. { fajr: 2, sunrise: 0, dhuhr: -1, asr: 0, maghrib: 3, isha: 0 }
     */
    savePrayerAdjustments: async (adjustments) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.PRAYER_ADJUSTMENTS, JSON.stringify(adjustments));
            console.log('StorageService: Saved prayer adjustments:', adjustments);
            return true;
        } catch (error) {
            console.error('StorageService: Error saving prayer adjustments:', error);
            return false;
        }
    },

    /**
     * Get prayer time adjustments
     * Returns default zeros if none saved
     */
    getPrayerAdjustments: async () => {
        try {
            const data = await AsyncStorage.getItem(STORAGE_KEYS.PRAYER_ADJUSTMENTS);
            if (data) {
                return JSON.parse(data);
            }
            return { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };
        } catch (error) {
            console.error('StorageService: Error getting prayer adjustments:', error);
            return { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 };
        }
    },

    /**
     * Clear prayer adjustments (reset to defaults)
     */
    clearPrayerAdjustments: async () => {
        try {
            await AsyncStorage.removeItem(STORAGE_KEYS.PRAYER_ADJUSTMENTS);
            return true;
        } catch (error) {
            console.error('StorageService: Error clearing prayer adjustments:', error);
            return false;
        }
    },

    // ============ ONBOARDING ============

    /**
     * Save onboarding completion status per user
     */
    setOnboardingCompleted: async (uid, isCompleted) => {
        try {
            if (!uid) return false;
            await AsyncStorage.setItem(`@ajr_onboarding_completed_${uid}`, isCompleted ? 'true' : 'false');
            return true;
        } catch (error) {
            console.error('StorageService: Error saving onboarding status:', error);
            return false;
        }
    },

    /**
     * Get onboarding completion status for a user
     */
    getOnboardingCompleted: async (uid) => {
        try {
            if (!uid) return false;
            const data = await AsyncStorage.getItem(`@ajr_onboarding_completed_${uid}`);
            return data === 'true';
        } catch (error) {
            console.error('StorageService: Error getting onboarding status:', error);
            return false;
        }
    },

    // ============ UTILITIES ============

    /**
     * Clear all stored data (for debugging/reset)
     * FUTURE: DELETE /api/user/data
     */
    clearAll: async () => {
        try {
            await AsyncStorage.multiRemove([
                STORAGE_KEYS.LOCATION,
                STORAGE_KEYS.PRAYER_TIMES,
                STORAGE_KEYS.PERMISSION_STATUS,
                STORAGE_KEYS.LOCATION_ENABLED,
            ]);
            return true;
        } catch (error) {
            console.error('StorageService: Error clearing storage:', error);
            return false;
        }
    },

    /**
     * Save the last country to detect region changes
     */
    saveLastCountry: async (country) => {
        try {
            await AsyncStorage.setItem(STORAGE_KEYS.LAST_COUNTRY, country || '');
            return true;
        } catch (error) {
            console.error('StorageService: Error saving last country:', error);
            return false;
        }
    },

    /**
     * Get the last saved country
     */
    getLastCountry: async () => {
        try {
            const country = await AsyncStorage.getItem(STORAGE_KEYS.LAST_COUNTRY);
            return country || null;
        } catch (error) {
            console.error('StorageService: Error getting last country:', error);
            return null;
        }
    },

    /**
     * Check if country has changed and reset weather unit if it has
     * Returns { countryChanged: boolean, wasManuallySet: boolean }
     */
    checkAndResetWeatherUnitIfCountryChanged: async (currentCountry) => {
        try {
            const lastCountry = await StorageService.getLastCountry();
            
            // Save current country for next check
            await StorageService.saveLastCountry(currentCountry);

            // Check if country actually changed
            const countryChanged = lastCountry && lastCountry !== currentCountry;
            if (!countryChanged) {
                return { countryChanged: false, wasManuallySet: false };
            }

            // If country changed, check if weather unit was manually set
            const weatherUnit = await AsyncStorage.getItem(STORAGE_KEYS.WEATHER_UNIT);
            const wasManuallySet = weatherUnit !== null;

            // Clear the weather unit to reset to auto-detection
            if (wasManuallySet) {
                await AsyncStorage.removeItem(STORAGE_KEYS.WEATHER_UNIT);
            }

            console.log(`StorageService: Country changed from '${lastCountry}' to '${currentCountry}', weather unit reset`);
            return { countryChanged: true, wasManuallySet };
        } catch (error) {
            console.error('StorageService: Error in checkAndResetWeatherUnitIfCountryChanged:', error);
            return { countryChanged: false, wasManuallySet: false };
        }
    },

    saveUserName: async (uid, name) => {
        try {
            if (!uid || !name) return false;
            await AsyncStorage.setItem(`@ajr_user_name_${uid}`, name);
            return true;
        } catch (error) {
            console.error('StorageService: Error saving user name:', error);
            return false;
        }
    },

    getUserName: async (uid) => {
        try {
            if (!uid) return null;
            return await AsyncStorage.getItem(`@ajr_user_name_${uid}`);
        } catch (error) {
            console.error('StorageService: Error getting user name:', error);
            return null;
        }
    },

    // ============ RING REMINDERS ============

    /**
     * Store the date we last celebrated ring completion to avoid repeating
     */
    setRingsCelebratedToday: async (uid, dateString) => {
        try {
            if (!uid || !dateString) return false;
            await AsyncStorage.setItem(`@ajr_rings_celebrated_${uid}`, dateString);
            return true;
        } catch (error) {
            console.error('StorageService: Error saving rings celebrated date:', error);
            return false;
        }
    },

    /**
     * Check if we have already celebrated ring completion today
     */
    hasRingsCelebratedToday: async (uid, dateString) => {
        try {
            if (!uid || !dateString) return false;
            const data = await AsyncStorage.getItem(`@ajr_rings_celebrated_${uid}`);
            return data === dateString;
        } catch (error) {
            console.error('StorageService: Error getting rings celebrated date:', error);
            return false;
        }
    },

    /**
     * Store the date we last celebrated ring halfway completion to avoid repeating
     */
    setRingsHalfwayCelebratedToday: async (uid, dateString) => {
        try {
            if (!uid || !dateString) return false;
            await AsyncStorage.setItem(`@ajr_rings_halfway_celebrated_${uid}`, dateString);
            return true;
        } catch (error) {
            console.error('StorageService: Error saving rings halfway celebrated date:', error);
            return false;
        }
    },

    /**
     * Check if we have already celebrated ring halfway completion today
     */
    hasRingsHalfwayCelebratedToday: async (uid, dateString) => {
        try {
            if (!uid || !dateString) return false;
            const data = await AsyncStorage.getItem(`@ajr_rings_halfway_celebrated_${uid}`);
            return data === dateString;
        } catch (error) {
            console.error('StorageService: Error getting rings halfway celebrated date:', error);
            return false;
        }
    },
};

export default StorageService;
