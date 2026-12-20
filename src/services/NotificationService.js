import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import PrayerTimeService from './PrayerTimeService';
import { buildDayInstants, projectInstantsToDay, formatHHMM } from './prayer/time';
import StorageService from './StorageService';
import FirebaseService from './FirebaseService';
import messaging from '@react-native-firebase/messaging';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { upcomingWhiteDaysReminders } from './islamicSeasons';

// ─── Sound file names (must match files bundled via app.json expo-notifications plugin) ──
// Android: file lives in android/app/src/main/res/raw/  — SoundResolver strips extension
// iOS:     file lives in the app bundle root (copied by expo-notifications config plugin)
const ANDROID_SOUND = 'azan_android.mp3';
const IOS_SOUND = 'azan_ios.wav';

// ─── Android Notification Channels ───────────────────────────────────────────
// IMPORTANT: Android does NOT allow modifying a channel's sound after creation,
// and deleting + recreating a channel with the SAME id restores its old
// settings (sound included). The only way to change a sound is a new id, so
// bump the version suffix whenever a channel's sound changes.
//   v6: "beep" and reminders use the system notification sound (v5 "beep"
//       played the full athan file).
const CHANNEL_VERSION = 'v6';

const CHANNELS = {
    athan: {
        id: `ajr_athan_${CHANNEL_VERSION}`,
        name: 'Athan Alert',
        description: 'Full Athan call to prayer notification',
        importance: Notifications.AndroidImportance.MAX,
        sound: ANDROID_SOUND,
        vibrationPattern: [0, 250, 250, 250],
        enableVibrate: true,
    },
    beep: {
        id: `ajr_beep_${CHANNEL_VERSION}`,
        name: 'Prayer Beep',
        description: 'Short beep notification for prayer',
        importance: Notifications.AndroidImportance.HIGH,
        sound: undefined, // system notification sound — never the athan
        vibrationPattern: [0, 150],
        enableVibrate: true,
    },
    vibration: {
        id: `ajr_vibration_${CHANNEL_VERSION}`,
        name: 'Prayer Vibration',
        description: 'Vibration-only prayer notification',
        importance: Notifications.AndroidImportance.HIGH,
        sound: null,
        vibrationPattern: [0, 400, 200, 400, 200, 400],
        enableVibrate: true,
    },
    silent: {
        id: `ajr_silent_${CHANNEL_VERSION}`,
        name: 'Silent Prayer Alert',
        description: 'Silent visual-only prayer notification',
        importance: Notifications.AndroidImportance.LOW,
        sound: null,
        vibrationPattern: null,
        enableVibrate: false,
    },
    alerts: {
        id: `ajr_alerts_${CHANNEL_VERSION}`,
        name: 'General Alerts',
        description: 'General application alerts and notifications',
        importance: Notifications.AndroidImportance.HIGH,
        sound: undefined,
        vibrationPattern: [0, 250, 250, 250],
        enableVibrate: true,
    },
};

// Previous channel IDs that should be cleaned up
const OLD_CHANNEL_IDS = [
    'ajr_athan_v5', 'ajr_beep_v5', 'ajr_vibration_v5', 'ajr_silent_v5', 'ajr_alerts_v5',
    'ajr_athan', 'ajr_beep', 'ajr_vibration', 'ajr_silent',
    'ajr_athan_v4', 'ajr_beep_v4', 'ajr_vibration_v4', 'ajr_silent_v4', 'ajr_alerts_v4',
    'ajr_athan_v3', 'ajr_beep_v3', 'ajr_vibration_v3', 'ajr_silent_v3', 'ajr_alerts_v3',
];

const PRAYER_LABELS = {
    fajr: 'Fajr',
    dhuhr: 'Dhuhr',
    asr: 'Asr',
    maghrib: 'Maghrib',
    isha: 'Isha',
};

// Ordered list used for "next prayer" 20-min reminder lookups
const PRAYER_ORDER = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

/** Signed-in user's id, or null (also null for a moment at launch, before sign-in is restored). */
const currentUid = () => {
    try {
        return require('@react-native-firebase/auth').default().currentUser?.uid ?? null;
    } catch (e) {
        return null;
    }
};

// iOS keeps at most 64 pending notifications per app: 2 are the repeating ring
// reminders and 1 is the next White Days reminder, leaving 61 for prayers.
const PRAYER_NOTIFICATION_LIMIT = 61;
const WHITE_DAYS_KEY = 'notifications.whiteDaysEnabled';
const WHITE_DAYS_TYPE = 'white_days';
const fmtShortDay = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * Is the Sunrise notification on? An explicit choice wins; until the user
 * sets it, it is on whenever any prayer notification is on.
 */
const isSunriseOn = (settings) => {
    if (typeof settings?.sunrise?.enabled === 'boolean') return settings.sunrise.enabled;
    return ['fajr', 'dhuhr', 'duhur', 'asr', 'maghrib', 'isha'].some((k) => settings?.[k]?.enabled);
};

/** "7:24 am" — a time at the prayer location, 12-hour, as shown in the Sunrise notification. */
const format12h = (date, timeZone) => {
    const [h, m] = formatHHMM(date, timeZone).split(':').map(Number);
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

/** "London, GB" (or "London", or null) for the Sunrise notification. */
const placeLabel = (settings) => {
    const city = settings?.city && settings.city !== 'Unknown' ? settings.city : null;
    if (!city) return null;
    return settings.countryCode ? `${city}, ${settings.countryCode}` : city;
};

/** Account `prayer` object (onboarding-info) → per-prayer notification settings. */
const normalizePrayerSettings = (prayer) => {
    if (!prayer) return null;
    const { fajr, dhuhr, asr, maghrib, isha, soundMode } = prayer;
    const globalSoundMode = soundMode || 'athan';
    const parsePrayer = (val) => {
        if (val && typeof val === 'object') {
            return {
                enabled: val.enabled ?? false,
                soundMode: val.soundMode || globalSoundMode,
                reminderEnabled: val.reminderEnabled ?? false,
            };
        }
        return { enabled: val ?? false, soundMode: globalSoundMode, reminderEnabled: false };
    };
    return {
        fajr: parsePrayer(fajr),
        dhuhr: parsePrayer(dhuhr),
        asr: parsePrayer(asr),
        maghrib: parsePrayer(maghrib),
        isha: parsePrayer(isha),
        // Sunrise: on/off only (always the beep sound); unset = follows the prayers
        sunrise: typeof prayer.sunrise?.enabled === 'boolean' ? { enabled: prayer.sunrise.enabled } : undefined,
        soundMode: globalSoundMode,
    };
};

// ─── Foreground handler — show notifications even when app is open ─────────────
Notifications.setNotificationHandler({
    handleNotification: async () => {
        console.log('[NOTIFICATION] Foreground notification received');
        return {
            shouldShowBanner: true, // banner on screen
            shouldShowList: true,   // and kept in Notification Centre
            shouldPlaySound: true,
            shouldSetBadge: false,
        };
    },
});

// ─── NotificationService ──────────────────────────────────────────────────────
const NotificationService = {
    isSunriseOn,
    _ringReminderLock: Promise.resolve(),
    _prayerQueue: Promise.resolve(),
    _queuedResync: null,

    /**
     * Register for push notifications and save the token to Firestore.
     * Should be called on app boot after authentication.
     */
    async registerForPushNotifications() {
        try {
            const granted = await this.requestPermissions();
            if (!granted) {
                console.log('[NOTIFICATION] Push permission not granted, skipping token registration');
                return null;
            }

            // Register for Firebase Cloud Messaging
            const authStatus = await messaging().requestPermission();
            const enabled =
                authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
                authStatus === messaging.AuthorizationStatus.PROVISIONAL;

            if (!enabled) {
                console.log('[NOTIFICATION] FCM permission not granted');
                return null;
            }



            // Get the native FCM token
            const token = await messaging().getToken();

            if (token) {
                console.log('[NOTIFICATION] FCM token:', token);
                await FirebaseService.saveFCMToken(token);
                return token;
            }
        } catch (err) {
            // Ignore the APNS token error on iOS simulators so it doesn't show a red screen
            if (err.message && err.message.includes('No APNS token specified')) {
                console.log('[NOTIFICATION] Skipping FCM token fetch on Simulator without APNS support.');
            } else {
                console.error('[NOTIFICATION] registerForPushNotifications error:', err);
            }
        }
        return null;
    },


    /**
     * Keep this device's FCM token saved on the signed-in user, so circle
     * nudges and join requests reach it:
     *  - on every sign-in (and on launch once auth is restored)
     *  - whenever Firebase rotates the token
     * Call once at app start; returns a cleanup function.
     */
    startPushTokenSync() {
        const auth = require('@react-native-firebase/auth').default;
        const unsubscribeAuth = auth().onAuthStateChanged((user) => {
            if (user) this.registerForPushNotifications();
        });
        let unsubscribeRefresh = () => {};
        try {
            unsubscribeRefresh = messaging().onTokenRefresh((token) => {
                console.log('[NOTIFICATION] FCM token refreshed');
                FirebaseService.saveFCMToken(token);
            });
        } catch (err) {
            console.warn('[NOTIFICATION] onTokenRefresh unavailable:', err?.message);
        }
        return () => {
            unsubscribeAuth();
            unsubscribeRefresh();
        };
    },

    /**
     * Android: show Circle pushes (join requests, nudges) that arrive while the app
     * is open. Android hands those to the app instead of showing them, so without
     * this they were dropped. iPhone shows them itself (through the handler above),
     * so this does nothing there. Call once at app start; returns a cleanup function.
     */
    startForegroundPushDisplay() {
        if (Platform.OS !== 'android') return () => {};
        try {
            return messaging().onMessage((remoteMessage) =>
                this.showForegroundPush(remoteMessage).catch((err) =>
                    console.warn('[NOTIFICATION] Could not show push:', err?.message)));
        } catch (err) {
            console.warn('[NOTIFICATION] onMessage unavailable:', err?.message);
            return () => {};
        }
    },

    /** Show one FCM message now, on the General Alerts channel. Silent (data-only) messages are skipped. */
    async showForegroundPush(remoteMessage) {
        const { title, body } = remoteMessage?.notification || {};
        if (!title && !body) return null;
        return Notifications.scheduleNotificationAsync({
            content: { title: title || '', body: body || '', data: remoteMessage.data || {}, sound: 'default' },
            trigger: { channelId: CHANNELS.alerts.id }, // no time: shown immediately
        });
    },

    /** Remove this device's token from the account (call before signing out). */
    async unregisterPushToken() {
        try {
            const token = await messaging().getToken();
            if (token) await FirebaseService.removeFCMToken(token);
        } catch (err) {
            console.warn('[NOTIFICATION] Could not unregister push token:', err?.message);
        }
    },

    /**
     * Request notification permissions.
     * Returns true if granted.
     */
    async requestPermissions() {
        try {
            const { status: existing } = await Notifications.getPermissionsAsync();
            console.log(`[NOTIFICATION] Current permission status: ${existing}`);
            if (existing === 'granted') {
                console.log('[NOTIFICATION] Permission already granted');
                return true;
            }

            const { status } = await Notifications.requestPermissionsAsync({
                ios: {
                    allowAlert: true,
                    allowBadge: false,
                    allowSound: true,
                },
            });
            console.log(`[NOTIFICATION] Permission request result: ${status}`);
            if (status !== 'granted') {
                console.warn('[NOTIFICATION] Permission was not granted:', status);
            }
            return status === 'granted';
        } catch (err) {
            console.error('[NOTIFICATION] requestPermissions error:', err);
            return false;
        }
    },

    /**
     * Create Android notification channels.
     */
    async setupChannels() {
        if (Platform.OS !== 'android') {
            console.log('[NOTIFICATION] Platform is not Android, skipping channel setup');
            return;
        }
        try {
            // 1. Clean up any old version channels first
            for (const oldId of OLD_CHANNEL_IDS) {
                try {
                    await Notifications.deleteNotificationChannelAsync(oldId);
                    console.log(`[NOTIFICATION] Cleaned up old channel ${oldId}`);
                } catch (_) { /* channel didn't exist — fine */ }
            }

            // 2. Create current-version channels. (Deleting and recreating the same
            //    id would NOT refresh the sound — Android restores old settings.)
            for (const [key, ch] of Object.entries(CHANNELS)) {

                const channelConfig = {
                    name: ch.name,
                    description: ch.description,
                    importance: ch.importance,
                    enableVibrate: ch.enableVibrate,
                    showBadge: false,
                };
                // Explicitly pass sound: null means "no sound", a string means custom sound.
                // Do NOT use undefined — that makes Android fall back to the default system sound.
                if (ch.sound !== undefined) {
                    channelConfig.sound = ch.sound; // null for no-sound, string for custom
                }
                if (ch.vibrationPattern) {
                    channelConfig.vibrationPattern = ch.vibrationPattern;
                }

                console.log(`[NOTIFICATION] Creating channel "${key}" (${ch.id}) with sound=${JSON.stringify(ch.sound)}, vibrate=${ch.enableVibrate}`);
                await Notifications.setNotificationChannelAsync(ch.id, channelConfig);

                // Verify the channel was created correctly
                const created = await Notifications.getNotificationChannelAsync(ch.id);
                console.log(`[NOTIFICATION] Channel "${key}" verified: sound=${created?.sound}, vibrationPattern=${JSON.stringify(created?.vibrationPattern)}`);
            }
        } catch (err) {
            console.error('[NOTIFICATION] setupChannels error:', err);
        }
    },

    /**
     * Cancel all previously scheduled AJR prayer notifications.
     */
    async cancelAllPrayerNotifications() {
        try {
            const scheduled = await Notifications.getAllScheduledNotificationsAsync();
            const prayerNotifs = scheduled.filter(n => n.content?.data?.type === 'prayer');
            console.log(`[NOTIFICATION] Found ${scheduled.length} total scheduled notifications, ${prayerNotifs.length} are prayer notifications`);
            for (const notif of prayerNotifs) {
                await Notifications.cancelScheduledNotificationAsync(notif.identifier);
                console.log(`[NOTIFICATION] Cancelled notification id=${notif.identifier}`);
            }
            console.log(`[NOTIFICATION] Cancelled ${prayerNotifs.length} old prayer notifications`);
        } catch (err) {
            console.error('[NOTIFICATION] cancelAll error:', err);
        }
    },

    /**
     * Schedule a single notification at a future Date.
     * Uses DATE trigger so notifications track real clock time correctly.
     * Skips any notification that is in the past.
     */
    async scheduleAt({ title, body, date, soundMode, data = {} }) {
        const now = new Date();
        const secondsFromNow = Math.floor((date.getTime() - now.getTime()) / 1000);
        const BUFFER_SECONDS = 5;

        if (secondsFromNow < BUFFER_SECONDS) {
            console.log(`[NOTIFICATION] Skipping past notification "${title}" (${secondsFromNow}s from now)`);
            return null;
        }

        const channel = CHANNELS[soundMode] ?? CHANNELS.beep;
        const noSound = soundMode === 'vibration' || soundMode === 'silent';
        // Only the "athan" mode plays the athan file; beep/alerts use the
        // system notification sound (no beep file is bundled).
        const isDefaultSound = soundMode !== 'athan' && !noSound;

        // ── Resolve sound per platform ──────────────────────────────────────
        // iOS:     string filename → UNNotificationSound(named:) in native
        //          false           → no sound
        // Android: string filename → SoundResolver finds it in res/raw/
        //          On API 26+ the channel ultimately controls the sound,
        //          but we still set content.sound so pre-26 devices and
        //          the builder's shouldPlaySound() gate work correctly.
        let soundValue;
        if (noSound) {
            soundValue = false;                                     // explicitly no sound
        } else if (isDefaultSound) {
            soundValue = true;                                      // default system notification sound
        } else {
            soundValue = Platform.OS === 'ios' ? IOS_SOUND : ANDROID_SOUND;
        }

        try {
            const notificationContent = {
                title,
                body,
                sound: soundValue,
                data: { ...data, type: 'prayer' },
            };

            // iOS-specific: time-sensitive interruption level
            if (Platform.OS === 'ios') {
                notificationContent.interruptionLevel = 'timeSensitive';
            }

            // On Android, channelId MUST be in the trigger (not content) —
            // the native NotificationScheduler reads it from trigger params.
            const trigger = {
                type: Notifications.SchedulableTriggerInputTypes.DATE,
                date,
            };
            if (Platform.OS === 'android') {
                trigger.channelId = channel.id;
            }

            console.log(
                `[NOTIFICATION] Scheduling "${title}"`,
                JSON.stringify({
                    type: 'DATE',
                    date: date.toISOString(),
                    channelId: channel.id,
                    soundMode,
                    soundValue: typeof soundValue === 'string' ? soundValue : String(soundValue),
                    platform: Platform.OS,
                })
            );

            const id = await Notifications.scheduleNotificationAsync({
                content: notificationContent,
                trigger,
            });

            console.log(
                `[NOTIFICATION] ✅ Scheduled "${title}" at ${date.toISOString()}`,
                `(${Math.round(secondsFromNow / 60)}min, id=${id}, soundMode=${soundMode}, sound=${typeof soundValue === 'string' ? soundValue : String(soundValue)}, ch=${channel.id})`
            );
            return id;
        } catch (err) {
            console.error(`[NOTIFICATION] ❌ scheduleAt error for "${title}":`, err);
            return null;
        }
    },

    /**
     * Book the given prayer notification choices (Notifications screen).
     * Queued behind any booking already running, and saved on the phone so
     * later refreshes work offline.
     *
     * @param {Object} prayerSettings  Per-prayer settings object
     * @param {Object} [prayerTimings] { Fajr: "05:19", ... } — fallback only, used when no location is saved
     * @param {string} [timezone]      IANA timezone of prayerTimings
     * @returns {Promise<boolean>} true if notifications were booked
     */
    schedulePrayerNotifications(prayerSettings, prayerTimings, timezone = 'UTC') {
        return this._enqueuePrayerJob(async () => {
            await StorageService.savePrayerNotificationSettings(prayerSettings, currentUid());
            return this._bookPrayerNotifications(prayerSettings, prayerTimings, timezone);
        });
    },

    /**
     * Re-book prayer notifications from the user's saved choices. Call it any
     * time prayer times may have changed: app start, return to the app,
     * method / school / adjustments / location change.
     *
     * - Calls are queued (never two bookings at once); calls made while one
     *   is waiting share it.
     * - Choices come from the account when it can be read, otherwise from the
     *   copy saved on the phone (offline, or sign-in not restored yet).
     * - The current notifications are only replaced once the new set has been
     *   calculated; if nothing can be calculated they are left untouched.
     *
     * @returns {Promise<boolean>} true if notifications were (re)booked
     */
    resyncPrayerNotifications() {
        if (this._queuedResync) return this._queuedResync;
        const job = this._enqueuePrayerJob(async () => {
            if (this._queuedResync === job) this._queuedResync = null; // started: later calls queue a fresh run
            await this._syncWhiteDaysReminder();
            const prayerSettings = await this._loadPrayerNotificationSettings();
            if (!prayerSettings) {
                console.log('[NOTIFICATION] No prayer notification settings known yet — keeping current schedule');
                return false;
            }
            const cached = await StorageService.getFullTimings().catch(() => null);
            return this._bookPrayerNotifications(prayerSettings, cached?.timings, cached?.timezone);
        });
        this._queuedResync = job;
        return job;
    },

    /**
     * Is something in the phone's settings stopping prayer notifications from
     * showing? Checked only when at least one prayer is switched on. Never
     * prompts for permission.
     *
     * @returns {Promise<null | { reason: 'not-asked'|'off'|'hidden'|'category-off', title: string, message: string }>}
     */
    async getDeliveryProblem() {
        try {
            const saved = await StorageService.getPrayerNotificationSettings();
            const prefs = saved?.settings;
            const keys = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
            const on = prefs ? keys.filter((k) => prefs[k]?.enabled) : [];
            const sunriseOn = !!prefs && isSunriseOn(prefs);
            if (on.length === 0 && !sunriseOn) return null;

            const perm = await Notifications.getPermissionsAsync();
            if (perm.status === 'undetermined') {
                return {
                    reason: 'not-asked',
                    title: 'Allow prayer notifications',
                    message: 'AJR needs permission to notify you at prayer times.',
                };
            }
            if (perm.status !== 'granted') {
                return {
                    reason: 'off',
                    title: 'Prayer notifications are off',
                    message: 'Notifications for AJR are turned off in your phone settings, so prayer notifications can’t arrive.',
                };
            }
            if (Platform.OS === 'ios' && perm.ios?.allowsAlert === false) {
                return {
                    reason: 'hidden',
                    title: 'Prayer notifications are hidden',
                    message: 'AJR notifications are allowed but Lock Screen, Notification Centre and Banners are all off, so you won’t see them.',
                };
            }
            if (Platform.OS === 'android') {
                // Categories (channels) the user's choices actually use
                const modes = new Set(sunriseOn ? ['beep'] : []);
                for (const k of on) {
                    const mode = prefs[k].soundMode || prefs.soundMode || 'athan';
                    modes.add(CHANNELS[mode] ? mode : 'beep');
                    if (prefs[k].reminderEnabled) modes.add(mode === 'silent' || mode === 'vibration' ? mode : 'alerts');
                }
                const blocked = [];
                for (const mode of modes) {
                    const channel = await Notifications.getNotificationChannelAsync(CHANNELS[mode].id).catch(() => null);
                    if (channel && channel.importance === Notifications.AndroidImportance.NONE) blocked.push(CHANNELS[mode].name);
                }
                if (blocked.length) {
                    return {
                        reason: 'category-off',
                        title: 'Some prayer notifications are off',
                        message: `“${blocked.join('”, “')}” notifications are turned off for AJR in your phone settings.`,
                    };
                }
            }
            return null;
        } catch (err) {
            console.warn('[NOTIFICATION] Could not check notification settings:', err?.message);
            return null;
        }
    },

    /** Sign-out / account deletion: stop this phone's prayer notifications. */
    clearPrayerNotificationsForSignOut() {
        return this._enqueuePrayerJob(async () => {
            await this.cancelAllPrayerNotifications();
            await this._cancelWhiteDaysReminder();
            await StorageService.clearPrayerNotificationSettings();
            return true;
        });
    },

    /** White Days reminder on/off (on unless switched off). */
    async isWhiteDaysReminderOn() {
        try {
            return (await AsyncStorage.getItem(WHITE_DAYS_KEY)) !== 'off';
        } catch (e) {
            return true;
        }
    },

    /** Switch the White Days reminder on or off and rebook it. */
    async setWhiteDaysReminder(on) {
        await AsyncStorage.setItem(WHITE_DAYS_KEY, on ? 'on' : 'off').catch(() => { });
        return this._enqueuePrayerJob(() => this._syncWhiteDaysReminder());
    },

    async _cancelWhiteDaysReminder() {
        try {
            const scheduled = await Notifications.getAllScheduledNotificationsAsync();
            for (const n of scheduled.filter((x) => x.content?.data?.type === WHITE_DAYS_TYPE)) {
                await Notifications.cancelScheduledNotificationAsync(n.identifier);
            }
        } catch (e) {
            console.warn('[NOTIFICATION] Could not cancel the White Days reminder:', e?.message);
        }
    },

    /**
     * Book the next White Days reminder (7 pm the evening before the 13th; none in
     * Ramadan or Dhul Hijjah). One at a time: it keeps 1 of iOS's 64 slots.
     * Never asks for permission.
     */
    async _syncWhiteDaysReminder() {
        try {
            await this._cancelWhiteDaysReminder();
            if (!(await this.isWhiteDaysReminderOn())) return false;
            const perm = await Notifications.getPermissionsAsync();
            if (perm.status !== 'granted') return false;
            const next = upcomingWhiteDaysReminders(new Date(), { days: 60 })[0];
            if (!next) return false;
            const first = new Date(next.at.getFullYear(), next.at.getMonth(), next.at.getDate() + 1, 12);
            const last = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 2, 12);
            const trigger = { type: Notifications.SchedulableTriggerInputTypes.DATE, date: next.at };
            if (Platform.OS === 'android') trigger.channelId = CHANNELS.alerts.id;
            await Notifications.scheduleNotificationAsync({
                content: {
                    title: '🌕 The White Days start tomorrow',
                    body: `Fast the 13th, 14th and 15th of ${next.hijri.monthName}: ${fmtShortDay(first)} – ${fmtShortDay(last)}.`,
                    sound: true,
                    data: { type: WHITE_DAYS_TYPE, hijriMonth: next.hijri.month, hijriYear: next.hijri.year },
                },
                trigger,
            });
            return true;
        } catch (e) {
            console.warn('[NOTIFICATION] Could not book the White Days reminder:', e?.message);
            return false;
        }
    },

    /** Run prayer-notification bookings one at a time, in call order. */
    _enqueuePrayerJob(job) {
        // A refresh requested after this job must run after it (not merge into an earlier one)
        this._queuedResync = null;
        const run = this._prayerQueue.then(job);
        this._prayerQueue = run.catch((err) => {
            console.error('[NOTIFICATION] Prayer notification job failed:', err);
        });
        return run;
    },

    /** The user's prayer notification choices: account first, then the copy on the phone. */
    async _loadPrayerNotificationSettings() {
        const uid = currentUid();
        if (uid) {
            try {
                const info = await FirebaseService.getOnboardingInfo();
                // Restore/push Asr school, method & adjustments with the account first
                await PrayerTimeService.syncSettingsFromAccount(info);
                const fromAccount = normalizePrayerSettings(info?.prayer);
                if (fromAccount) {
                    await StorageService.savePrayerNotificationSettings(fromAccount, uid);
                    return fromAccount;
                }
            } catch (err) {
                console.warn('[NOTIFICATION] Account unavailable, using saved notification settings:', err?.message);
            }
        }
        const saved = await StorageService.getPrayerNotificationSettings();
        // Never use another account's choices (account switch on the same phone)
        if (saved?.settings && (!uid || !saved.uid || saved.uid === uid)) return saved.settings;
        return null;
    },

    /**
     * Calculate the coming days, then swap the queued prayer notifications
     * for the new set. Each day's exact prayer instants are calculated on the
     * device for the saved location (no network), so notifications are
     * correct on DST days, when Isha falls after midnight, and when offline.
     *
     * The soonest 61 are booked (+ 2 repeating ring reminders + 1 White Days
     * reminder = iOS's limit of 64): about 5½ days ahead with every prayer, reminder and
     * Sunrise on, up to a week with fewer.
     */
    async _bookPrayerNotifications(prayerSettings, prayerTimings, timezone = 'UTC') {
        console.log('[NOTIFICATION] Booking prayer notifications...');

        const granted = await this.requestPermissions();
        if (!granted) {
            console.warn('[NOTIFICATION] ERROR: permission denied — cannot schedule');
            return false;
        }

        await this.setupChannels();

        const location = await StorageService.getLocation();
        const hasLocation = Number.isFinite(location?.latitude) && Number.isFinite(location?.longitude);
        let settings = null;
        if (hasLocation) {
            try {
                settings = await PrayerTimeService.getCalculationSettings(location.latitude, location.longitude);
            } catch (e) {
                console.warn('[NOTIFICATION] Could not resolve calculation settings:', e?.message);
            }
        }

        // Fallback without a saved location: anchor the given HH:MM to today once,
        // then move by whole days in absolute time (DST-safe, ≈1 min/day drift).
        const fallbackToday = prayerTimings ? buildDayInstants(prayerTimings, timezone || 'UTC', new Date()) : null;

        // 1. Calculate everything first
        const requests = [];
        let daysCalculated = 0;
        // Yesterday is included for what it still has ahead: its Isha when that
        // falls after midnight, and the Isha reminder just before today's Fajr.
        for (let dayOffset = -1; dayOffset <= 7; dayOffset++) {
            const date = new Date();
            date.setHours(12, 0, 0, 0);
            date.setDate(date.getDate() + dayOffset);

            let instants = null;
            let nextFajrAt = null;
            let dayTimezone = timezone || 'UTC';

            if (hasLocation) {
                try {
                    const day = await PrayerTimeService.getPrayerTimesForDate(
                        location.latitude, location.longitude, date, settings ? { settings } : {}
                    );
                    instants = day.instants;
                    nextFajrAt = day.nextFajrAt;
                    dayTimezone = day.timezone || dayTimezone;
                } catch (err) {
                    console.warn(`[NOTIFICATION] Calculation failed for day +${dayOffset}:`, err?.message);
                }
            }

            if (!instants && fallbackToday) {
                instants = projectInstantsToDay(fallbackToday, timezone || 'UTC', date);
            }
            if (!instants) continue;

            if (dayOffset >= 0) daysCalculated++;
            requests.push(...this._buildDayRequests(prayerSettings, instants, nextFajrAt, {
                timezone: dayTimezone,
                place: placeLabel(settings),
            }));
        }

        if (daysCalculated === 0) {
            // No location and no timings: keep whatever is queued rather than leave nothing
            console.warn('[NOTIFICATION] Prayer times unavailable — keeping current schedule');
            return false;
        }

        // 2. Keep the soonest that fit, then swap the old set for the new one
        const now = Date.now();
        const toBook = requests
            .filter((r) => r.date.getTime() > now)
            .sort((a, b) => a.date - b.date)
            .slice(0, PRAYER_NOTIFICATION_LIMIT);

        await this.cancelAllPrayerNotifications();
        let booked = 0;
        for (const request of toBook) {
            if (await this.scheduleAt(request)) booked++;
        }

        const total = await this.getScheduledCount();
        const until = toBook.length ? toBook[toBook.length - 1].date.toISOString() : '-';
        console.log(`[NOTIFICATION] SUCCESS: ${booked} of ${toBook.length} booked (until ${until}), ${total} total in queue`);
        return true;
    },

    /**
     * One day's notifications from exact instants (not yet booked).
     * @param {Object} prayerSettings
     * @param {Object} instants    { Fajr: Date, Sunrise: Date, Dhuhr: Date, ... }
     * @param {Date}   [nextFajrAt] tomorrow's Fajr (for the Isha reminder)
     * @param {Object} [context]    { timezone, place } for the Sunrise text
     * @returns {Array<{title, body, date, soundMode, data}>}
     */
    _buildDayRequests(prayerSettings, instants, nextFajrAt, { timezone = 'UTC', place = null } = {}) {
        const requests = [];
        const now = new Date();

        const prayerMap = [
            { local: 'fajr', timingKey: 'Fajr', endsAt: 'Sunrise' },
            { local: 'dhuhr', timingKey: 'Dhuhr', endsAt: 'Asr' },
            { local: 'asr', timingKey: 'Asr', endsAt: 'Maghrib' },
            { local: 'maghrib', timingKey: 'Maghrib', endsAt: 'Isha' },
            { local: 'isha', timingKey: 'Isha', endsAt: null },
        ];

        // 🌅 Sunrise: not a prayer (Fajr time ends) — always the beep sound, never the athan
        const sunriseDate = instants?.Sunrise ? new Date(instants.Sunrise) : null;
        if (sunriseDate && sunriseDate > now && isSunriseOn(prayerSettings)) {
            requests.push({
                // e.g. "Sunrise at 7:24 am" / "🕌 View prayer times in London, GB"
                title: `Sunrise at ${format12h(sunriseDate, timezone)}`,
                body: place ? `🕌 View prayer times in ${place}` : '🕌 View prayer times',
                date: sunriseDate,
                soundMode: 'beep',
                data: { prayer: 'sunrise', notifType: 'sunrise' },
            });
        }

        for (const { local, timingKey, endsAt } of prayerMap) {
            // Support both 'duhur' (old UI key) and 'dhuhr' (DB key) for backward compat
            const settings = prayerSettings[local] || prayerSettings[local === 'dhuhr' ? 'duhur' : local];
            const label = PRAYER_LABELS[local] || timingKey;

            if (!settings?.enabled) continue;

            // Use per-prayer soundMode, falling back to global soundMode for backward compat
            const soundMode = settings.soundMode || prayerSettings.soundMode || 'athan';
            const prayerDate = instants?.[timingKey] ? new Date(instants[timingKey]) : null;

            // 1️⃣  At-prayer-time notification (the ONLY notification that may play the athan)
            if (prayerDate && prayerDate > now) {
                requests.push({
                    title: `🕌 ${label} Prayer`,
                    body: `It's time for ${label} prayer`,
                    date: prayerDate,
                    soundMode,
                    data: { prayer: local, notifType: 'start' },
                });
            }

            // 2️⃣  Reminder 20 minutes before this prayer's time ends
            if (settings.reminderEnabled) {
                const endDate = endsAt
                    ? (instants?.[endsAt] ? new Date(instants[endsAt]) : null)
                    : (nextFajrAt ? new Date(nextFajrAt) : null);

                if (endDate) {
                    const reminderDate = new Date(endDate.getTime() - 20 * 60 * 1000);
                    if (reminderDate > now && (!prayerDate || reminderDate > prayerDate)) {
                        // Reminders never play the athan: system sound, or silent/vibrate if chosen
                        const reminderSoundMode = (soundMode === 'silent' || soundMode === 'vibration') ? soundMode : 'alerts';
                        requests.push({
                            title: `⏰ ${label} Reminder`,
                            body: `20 minutes left in ${label} prayer time`,
                            date: reminderDate,
                            soundMode: reminderSoundMode,
                            data: { prayer: local, notifType: 'reminder' },
                        });
                    }
                }
            }
        }
        return requests;
    },

    /**
     * How many prayer notifications are currently queued.
     */
    async getScheduledCount() {
        try {
            const all = await Notifications.getAllScheduledNotificationsAsync();
            return all.filter(n => n.content?.data?.type === 'prayer').length;
        } catch {
            return 0;
        }
    },

    /**
     * Get the next upcoming scheduled prayer notification.
     */
    async getNextNotification() {
        try {
            const scheduled = await Notifications.getAllScheduledNotificationsAsync();
            const prayerNotifs = scheduled
                .filter(n => n.content?.data?.type === 'prayer')
                .map(n => {
                    let triggerDate = null;
                    if (n.trigger.type === 'date') {
                        triggerDate = new Date(n.trigger.value);
                    } else if (n.trigger.type === 'timeInterval') {
                        triggerDate = new Date(Date.now() + n.trigger.seconds * 1000);
                    }
                    return { ...n, triggerDate };
                })
                .filter(n => n.triggerDate && n.triggerDate > new Date())
                .sort((a, b) => a.triggerDate - b.triggerDate);

            return prayerNotifs.length > 0 ? prayerNotifs[0] : null;
        } catch (err) {
            console.error('[NOTIFICATION] getNextNotification error:', err);
            return null;
        }
    },

    // ==================== RING REMINDERS ====================

    /**
     * Schedule daily ring reminders at 8:00 PM and 10:00 PM
     */
    async scheduleRingReminders() {
        this._ringReminderLock = this._ringReminderLock.then(async () => {
            const granted = await this.requestPermissions();
            if (!granted) return;

            // Ensure Android channel for alerts exists
            await this.setupChannels();

            // Check if already scheduled
            try {
                const scheduled = await Notifications.getAllScheduledNotificationsAsync();
                const ringNotifs = scheduled.filter(n => n.content?.data?.type === 'ring_reminder');
                if (ringNotifs.length >= 2) {
                    // Already scheduled, don't recreate to avoid spamming the log/scheduler
                    return;
                }
            } catch (error) {
                // Ignore error and proceed
            }

            // Cancel old ones just in case
            await this._cancelRingRemindersInner();

            try {
                const triggerPrimary = { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 20, minute: 0 };
                const triggerEvening = { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 22, minute: 0 };

                if (Platform.OS === 'android') {
                    triggerPrimary.channelId = CHANNELS.alerts.id;
                    triggerEvening.channelId = CHANNELS.alerts.id;
                }

                await Notifications.scheduleNotificationAsync({
                    content: {
                        title: "🌙 Ring Reminder",
                        body: "Your AJR rings aren’t complete yet. Take a few minutes to connect.",
                        sound: true,
                        data: { type: 'ring_reminder', id: 'primary' },
                    },
                    trigger: triggerPrimary,
                });

                await Notifications.scheduleNotificationAsync({
                    content: {
                        title: "⏳ Evening Reminder",
                        body: "Your AJR rings are still open. Finish strong before the day ends.",
                        sound: true,
                        data: { type: 'ring_reminder', id: 'evening' },
                    },
                    trigger: triggerEvening,
                });

                console.log('[NOTIFICATION] Scheduled daily ring reminders for 8 PM and 10 PM');
            } catch (error) {
                console.error('[NOTIFICATION] Failed to schedule ring reminders:', error);
            }
        });
        return this._ringReminderLock;
    },

    /**
     * Cancel the daily ring reminders
     */
    async cancelRingReminders() {
        this._ringReminderLock = this._ringReminderLock.then(async () => {
            await this._cancelRingRemindersInner();
        });
        return this._ringReminderLock;
    },

    async _cancelRingRemindersInner() {
        try {
            const scheduled = await Notifications.getAllScheduledNotificationsAsync();
            const ringNotifs = scheduled.filter(n => n.content?.data?.type === 'ring_reminder');
            for (const notif of ringNotifs) {
                await Notifications.cancelScheduledNotificationAsync(notif.identifier);
            }
            if (ringNotifs.length > 0) {
                console.log(`[NOTIFICATION] Cancelled ${ringNotifs.length} active ring reminders`);
            }
        } catch (error) {
            console.error('[NOTIFICATION] Error cancelling ring reminders:', error);
        }
    },

    /**
     * Clear the app icon badge count.
     */
    async clearBadge() {
        try {
            const currentBadge = await Notifications.getBadgeCountAsync();
            if (currentBadge > 0) {
                await Notifications.setBadgeCountAsync(0);
            }
        } catch (err) {
            console.log('[NOTIFICATION] clearBadge error:', err);
        }
    }
};

export default NotificationService;
