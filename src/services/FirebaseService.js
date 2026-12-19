/**
 * FirebaseService.js
 * Centralized Firebase/Firestore operations for user data management
 * 
 * Database Structure:
 * users/{uid}
 *   ├── name: string
 *   ├── onboarding-process: boolean
 *   ├── createdAt: timestamp
 *   ├── updatedAt: timestamp
 *   │
 *   ├── onboarding-info/{uid} (single doc)
 *   │   ├── prayer: {
 *   │   │     ├── fajr: boolean
 *   │   │     ├── dhuhr: boolean
 *   │   │     ├── asr: boolean
 *   │   │     ├── maghrib: boolean
 *   │   │     ├── isha: boolean
 *   │   │     └── soundMode: string (athan|silent|vibrate)
 *   │   ├── prayerCalculation: {           (synced by PrayerTimeService)
 *   │   │     ├── school: 0|1|null          (0 Standard, 1 Hanafi, null = regional default)
 *   │   │     ├── method: string            ('auto' or a key from services/prayer/methods.js)
 *   │   │     ├── highLatitudeRule: string
 *   │   │     ├── adjustments: { fajr, sunrise, dhuhr, asr, maghrib, isha } (minutes)
 *   │   │     └── updatedAt: number (ms)
 *   │   ├── quran: {
 *   │   │     └── minutesDay: number (1-500)
 *   │   ├── dikar: [
 *   │   │     {
 *   │   │       word: string,
 *   │   │       counter: number (1-1000)
 *   │   │     },
 *   │   │     ... (multiple dhikrs)
 *   │   │   ]
 *   │   └── journaling: {
 *   │         └── prompts: boolean
 *   │
 *   ├── journals/{uid} (single doc with 100-entry array)
 *   │   └── entries: [
 *   │         {
 *   │           title: string,
 *   │           description: string
 *   │         },
 *   │         ... (up to 100 entries)
 *   │       ]
 *   │
 *   ├── donations/{uuids} (multiple docs)
 *   │   ├── name: string
 *   │   ├── amount: number
 *   │   ├── date: date
 *   │   └── note: string (optional)
 *   │
 *   └── organizations/{uuids} (multiple docs)
 *       ├── name: string
 *       └── link: string
 */

import firestore, { documentId } from '@react-native-firebase/firestore';
import auth from '@react-native-firebase/auth';
import { AppState } from 'react-native';
import { ensureFirebaseApp } from './FirebaseInit';
import { completeFromDashboard, undoDashboardCompletion, isPrayerDayComplete } from './prayerLog';

function ensureFirebaseInitialized() {
    ensureFirebaseApp();
}

class FirebaseService {
    static getLocalDateKey(date = new Date()) {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    }

    static getYesterdayDateKey() {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        return this.getLocalDateKey(yesterday);
    }

    /**
     * Initialize user profile after signup
     * Creates user root document and onboarding-info subcollection document
     */
    static async initializeUserProfile(name) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Initialize root user document
            const userData = {
                name: name.trim(),
                email: user.email,
                'onboarding-process': true,
                createdAt: firestore.FieldValue.serverTimestamp(),
            };

            await firestore().collection('users').doc(user.uid).set(userData, { merge: true });

            // Also update Auth profile display name
            try {
                await user.updateProfile({ displayName: name.trim() });
            } catch (authError) {
                console.warn('FirebaseService: Error updating auth profile display name:', authError);
            }

            // Initialize onboarding-info subcollection with single document (using uid as doc id)
            const onboardingData = {
                prayer: {
                    fajr: { enabled: false, reminderEnabled: false, soundMode: 'athan' },
                    dhuhr: { enabled: false, reminderEnabled: false, soundMode: 'athan' },
                    asr: { enabled: false, reminderEnabled: false, soundMode: 'athan' },
                    maghrib: { enabled: false, reminderEnabled: false, soundMode: 'athan' },
                    isha: { enabled: false, reminderEnabled: false, soundMode: 'athan' },
                    soundMode: 'athan',
                },
                quran: {
                    minutesDay: null,
                },
                dikar: [],
                journaling: {
                    prompts: true,
                },
            };

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('onboarding-info')
                .doc(user.uid)
                .set(onboardingData, { merge: true });

            return { userData, onboardingData };
        } catch (error) {
            console.error('FirebaseService: Error initializing user profile:', error);
            throw error;
        }
    }

    /**
     * Save prayer calculation preferences (Asr school, method, high-latitude
     * rule, adjustments) so they survive reinstalls and follow the user to a
     * new phone. Stored in the owner-only onboarding-info document.
     * Returns false (without throwing) if there is no user or document yet.
     */
    static async savePrayerCalculationSettings(settings) {
        try {
            const user = auth().currentUser;
            if (!user) return false;
            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('onboarding-info')
                .doc(user.uid)
                .update({ prayerCalculation: settings });
            return true;
        } catch (error) {
            console.warn('FirebaseService: Could not save prayer calculation settings:', error?.message);
            return false;
        }
    }

    /**
     * Update prayer settings in onboarding-info
     */
    static async savePrayerSettings(prayerSettings) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // prayerSettings shape:
            // { fajr, dhuhr, asr, maghrib, isha } — each: { enabled, soundMode, reminderEnabled }
            // + soundMode (global string for backward compatibility)
            // + sunrise: { enabled } (optional)
            const prayerData = {
                fajr: {
                    enabled: prayerSettings.fajr?.enabled ?? false,
                    reminderEnabled: prayerSettings.fajr?.reminderEnabled ?? false,
                    soundMode: prayerSettings.fajr?.soundMode || 'athan',
                },
                dhuhr: {
                    enabled: prayerSettings.dhuhr?.enabled ?? false,
                    reminderEnabled: prayerSettings.dhuhr?.reminderEnabled ?? false,
                    soundMode: prayerSettings.dhuhr?.soundMode || 'athan',
                },
                asr: {
                    enabled: prayerSettings.asr?.enabled ?? false,
                    reminderEnabled: prayerSettings.asr?.reminderEnabled ?? false,
                    soundMode: prayerSettings.asr?.soundMode || 'athan',
                },
                maghrib: {
                    enabled: prayerSettings.maghrib?.enabled ?? false,
                    reminderEnabled: prayerSettings.maghrib?.reminderEnabled ?? false,
                    soundMode: prayerSettings.maghrib?.soundMode || 'athan',
                },
                isha: {
                    enabled: prayerSettings.isha?.enabled ?? false,
                    reminderEnabled: prayerSettings.isha?.reminderEnabled ?? false,
                    soundMode: prayerSettings.isha?.soundMode || 'athan',
                },
                soundMode: prayerSettings.soundMode || 'athan',
                // Sunrise: on/off only (always the beep sound). Left unset until the
                // user chooses, so it keeps following the prayers by default.
                ...(typeof prayerSettings.sunrise?.enabled === 'boolean'
                    ? { sunrise: { enabled: prayerSettings.sunrise.enabled } }
                    : {}),
            };

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('onboarding-info')
                .doc(user.uid)
                .update({
                    'prayer': prayerData,
                });
        } catch (error) {
            console.error('FirebaseService: Error saving prayer settings:', error);
            throw error;
        }
    }

    /**
     * Save Quran goals (minutes per day only)
     */
    static async saveQuranGoals(minutesDay) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const quranData = {
                minutesDay: minutesDay ? parseInt(minutesDay, 10) : null,
            };

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('onboarding-info')
                .doc(user.uid)
                .update({
                    'quran': quranData,
                });
        } catch (error) {
            console.error('FirebaseService: Error saving Quran goals:', error);
            throw error;
        }
    }


    static async saveDhikrGoals(selectedDhikrs) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Convert selected dhikrs object to array format for storage
            const dikarArray = Object.entries(selectedDhikrs).map(([word, counter]) => ({
                word: word.trim(),
                counter: parseInt(counter, 10),
            }));

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('onboarding-info')
                .doc(user.uid)
                .update({
                    'dikar': dikarArray,
                });
        } catch (error) {
            console.error('FirebaseService: Error saving Dhikr goals:', error);
            throw error;
        }
    }

    /**
     * Save Journaling goals (prompts boolean)
     */
    static async saveJournalingGoals(enablePrompts) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const journalingData = {
                prompts: enablePrompts || false,
            };

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('onboarding-info')
                .doc(user.uid)
                .update({
                    'journaling': journalingData,
                });
        } catch (error) {
            console.error('FirebaseService: Error saving Journaling goals:', error);
            throw error;
        }
    }

    /**
     * Update selected activities (from SelectActivitiesScreen)
     */
    static async updateSelectedActivities(activities) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const selectedActivitiesMap = {
                prayers: activities.prayers === 'yes',
                quran: activities.quran === 'yes',
                dhikr: activities.dhikr === 'yes',
                journaling: activities.journaling === 'yes',
            };

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('onboarding-info')
                .doc(user.uid)
                .update({
                    'selectedActivities': selectedActivitiesMap,
                });
        } catch (error) {
            console.error('FirebaseService: Error updating selected activities:', error);
            throw error;
        }
    }

    /**
     * Mark onboarding as complete
     */
    static async completeOnboarding() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            await firestore()
                .collection('users')
                .doc(user.uid)
                .update({
                    'onboarding-process': false,
                });
        } catch (error) {
            console.error('FirebaseService: Error completing onboarding:', error);
            throw error;
        }
    }

    /**
     * Get user root document data
     */
    static async getUserRootData() {
        try {
            ensureFirebaseInitialized();
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const doc = await firestore().collection('users').doc(user.uid).get();
            if (!doc.exists) {
                throw new Error('User document not found');
            }

            return doc.data();
        } catch (error) {
            console.error('FirebaseService: Error getting user root data:', error);
            throw error;
        }
    }

    /**
     * Get onboarding-info subcollection document
     * Fast direct access using user UID as document ID
     */
    static async getOnboardingInfo() {
        try {
            ensureFirebaseInitialized();
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const doc = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('onboarding-info')
                .doc(user.uid)
                .get();

            if (!doc.exists) {
                throw new Error('Onboarding info not found');
            }

            return doc.data();
        } catch (error) {
            console.error('FirebaseService: Error getting onboarding info:', error);
            throw error;
        }
    }

    /**
     * Get combined user data (root + onboarding)
     */
    static async getCombinedUserData() {
        try {
            const rootData = await this.getUserRootData();
            const onboardingData = await this.getOnboardingInfo();

            return {
                ...rootData,
                onboarding: onboardingData,
            };
        } catch (error) {
            console.error('FirebaseService: Error getting combined user data:', error);
            throw error;
        }
    }

    /**
     * Initialize or create journals document with empty array
     */
    static async initializeJournals() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const journalsData = {
                entries: [],
            };

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('journals')
                .doc(user.uid)
                .set(journalsData, { merge: true });
        } catch (error) {
            console.error('FirebaseService: Error initializing journals:', error);
            throw error;
        }
    }

    /**
     * Add a journal entry to the 100-entry array
     * If array reaches 100, remove oldest and add new
     */
    static async addJournalEntry(title, description) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const journalsRef = firestore()
                .collection('users')
                .doc(user.uid)
                .collection('journals')
                .doc(user.uid);

            // Get current entries
            const doc = await journalsRef.get();
            let entries = doc.exists ? doc.data().entries || [] : [];

            // Keep only last 99 entries if we're at 100
            if (entries.length >= 100) {
                entries = entries.slice(1);
            }

            // Add new entry
            entries.push({
                title: title.trim(),
                description: description.trim(),
            });

            // Update document
            await journalsRef.set({ entries }, { merge: true });
        } catch (error) {
            console.error('FirebaseService: Error adding journal entry:', error);
            throw error;
        }
    }

    /**
     * Get journals (100-entry array)
     */
    static async getJournals() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const doc = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('journals')
                .doc(user.uid)
                .get();

            if (!doc.exists) {
                return { entries: [] };
            }

            return doc.data();
        } catch (error) {
            console.error('FirebaseService: Error getting journals:', error);
            throw error;
        }
    }

    /**
     * Get today's journal based on sequence
     * daysSinceCreated % 100 = current journal index
     */
    static async getTodayJournal(createdAtDate) {
        try {
            const journalsData = await this.getJournals();
            const entries = journalsData.entries || [];

            if (entries.length === 0) {
                return null;
            }

            // Calculate days since creation
            const createdDate = new Date(createdAtDate);
            const today = new Date();
            const diffTime = today - createdDate;
            const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

            // Get index (loops back after 100)
            const index = diffDays % entries.length;

            return {
                entry: entries[index],
                index,
                dayInSequence: diffDays + 1,
            };
        } catch (error) {
            console.error('FirebaseService: Error getting today journal:', error);
            return null;
        }
    }

    /**
     * Add donation entry
     */
    static async addDonation(name, amount, date, note = null) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const donationData = {
                name: name.trim(),
                amount: parseFloat(amount),
                date: firestore.Timestamp.fromDate(new Date(date)),
                note: note && note.trim() ? note.trim() : null,
            };

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('donations')
                .add(donationData);
        } catch (error) {
            console.error('FirebaseService: Error adding donation:', error);
            throw error;
        }
    }

    /**
     * Get all donations
     */
    static async getDonations() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const snapshot = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('donations')
                .orderBy('date', 'desc')
                .get();

            return snapshot.docs.map((doc) => ({
                id: doc.id,
                ...doc.data(),
            }));
        } catch (error) {
            console.error('FirebaseService: Error getting donations:', error);
            return [];
        }
    }

    /**
     * Add organization
     */
    static async addOrganization(name, link) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const orgData = {
                name: name.trim(),
                link: link.trim(),
            };

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('organizations')
                .add(orgData);
        } catch (error) {
            console.error('FirebaseService: Error adding organization:', error);
            throw error;
        }
    }

    /**
     * Get all organizations
     */
    static async getOrganizations() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const snapshot = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('organizations')
                .get();

            return snapshot.docs.map((doc) => ({
                id: doc.id,
                ...doc.data(),
            }));
        } catch (error) {
            console.error('FirebaseService: Error getting organizations:', error);
            return [];
        }
    }

    /**
     * Listen to user root data changes (real-time)
     */
    static listenToUserRootData(callback, errorCallback) {
        try {
            const user = auth().currentUser;
            if (!user) {
                errorCallback(new Error('No authenticated user'));
                return () => { };
            }

            const unsubscribe = firestore()
                .collection('users')
                .doc(user.uid)
                .onSnapshot(
                    (doc) => {
                        if (doc.exists) {
                            callback(doc.data());
                        }
                    },
                    (error) => {
                        console.error('FirebaseService: Error listening to user data:', error);
                        errorCallback(error);
                    }
                );

            return unsubscribe;
        } catch (error) {
            console.error('FirebaseService: Error setting up listener:', error);
            errorCallback(error);
            return () => { };
        }
    }

    /**
     * Listen to onboarding info changes (real-time)
     */
    /**
     * Listen to onboarding-info changes (real-time)
     * Automatically resets Quran daily reading stats if data is from a previous day
     * This ensures HomeScreen and DailyGrowthScreen always show fresh data after midnight
     */
    static listenToOnboardingInfo(callback, errorCallback) {
        try {
            const user = auth().currentUser;
            if (!user) {
                errorCallback(new Error('No authenticated user'));
                return () => { };
            }

            const unsubscribe = firestore()
                .collection('users')
                .doc(user.uid)
                .collection('onboarding-info')
                .doc(user.uid)
                .onSnapshot(
                    (doc) => {
                        if (doc.exists) {
                            const data = doc.data();
                            if (!data) { callback({}); return; }

                            // Check if Quran reading data is from today
                            if (data.quran && data.quran.lastReadingDate) {
                                const lastReadingDate = data.quran.lastReadingDate.toDate();
                                const today = new Date();

                                // Compare dates (YYYY-MM-DD format) - LOCAL TIME
                                const getLocalYMD = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                                const lastReadingDateStr = getLocalYMD(lastReadingDate);
                                const todayStr = getLocalYMD(today);

                                // If last reading was on a previous day, reset the daily stats
                                if (lastReadingDateStr !== todayStr) {
                                    console.log('Quran data is from previous day. Resetting daily stats in listener.');
                                    data.quran = {
                                        ...data.quran,
                                        actualSecondsDay: 0,
                                        actualMinutesDay: 0,
                                        actualMinutesInt: 0
                                    };
                                }
                            }

                            callback(data);
                        }
                    },
                    (error) => {
                        console.error('FirebaseService: Error listening to onboarding info:', error);
                        errorCallback(error);
                    }
                );

            return unsubscribe;
        } catch (error) {
            console.error('FirebaseService: Error setting up onboarding listener:', error);
            errorCallback(error);
            return () => { };
        }
    }

    /**
     * Listen to journals changes (real-time)
     */
    static listenToJournals(callback, errorCallback) {
        try {
            const user = auth().currentUser;
            if (!user) {
                errorCallback(new Error('No authenticated user'));
                return () => { };
            }

            const unsubscribe = firestore()
                .collection('users')
                .doc(user.uid)
                .collection('journals')
                .doc(user.uid)
                .onSnapshot(
                    (doc) => {
                        if (doc.exists) {
                            callback(doc.data());
                        }
                    },
                    (error) => {
                        console.error('FirebaseService: Error listening to journals:', error);
                        errorCallback(error);
                    }
                );

            return unsubscribe;
        } catch (error) {
            console.error('FirebaseService: Error setting up journals listener:', error);
            errorCallback(error);
            return () => { };
        }
    }

    /**
     * Update activity completion status (auto-save per ring)
     * Stores completion status in root user document
     * Also stores the ring's percentage in dailyProgress
     * and keeps a per-day record of rings marked done by hand in
     * users/{uid}/daily-rings/{YYYY-MM-DD} (the root flags are reset every day;
     * the My Ibadah recap reads this history).
     */
    static async updateActivityCompletion(activity, completed, percentage) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Map activity key to dailyProgress field name
            const percentageFieldMap = {
                prayers: 'dailyProgress.prayersPercentage',
                quran: 'dailyProgress.quranPercentage',
                dhikr: 'dailyProgress.dhikrPercentage',
                journaling: 'dailyProgress.journalPercentage',
            };

            const updateData = {
                [`activityProgress.${activity}`]: completed,
            };

            // Also write the ring's percentage if provided
            const percentageField = percentageFieldMap[activity];
            if (percentageField !== undefined && percentage !== undefined) {
                updateData[percentageField] = percentage;
                updateData['dailyProgress.lastUpdated'] = firestore.FieldValue.serverTimestamp();
            }

            const userRef = firestore().collection('users').doc(user.uid);
            await Promise.all([
                userRef.update(updateData),
                userRef.collection('daily-rings').doc(this.getLocalDateKey()).set({
                    [activity]: !!completed,
                    updatedAt: firestore.FieldValue.serverTimestamp(),
                }, { merge: true }),
                // Ticking Prayers on the dashboard logs the prayers themselves (see prayerLog.js)
                activity === 'prayers' ? this.logPrayersFromDashboard(!!completed) : null,
            ]);
        } catch (error) {
            console.error(`FirebaseService: Error updating ${activity} completion:`, error);
            throw error;
        }
    }

    /**
     * Get activity progress (completion status for each activity)
     */
    static async getActivityProgress() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const doc = await firestore().collection('users').doc(user.uid).get();
            if (!doc.exists) {
                throw new Error('User document not found');
            }

            return doc.data().activityProgress || {};
        } catch (error) {
            console.error('FirebaseService: Error getting activity progress:', error);
            throw error;
        }
    }

    /**
     * Reset all activityProgress flags to false.
     * Called when the user saves updated preferences so that manual 100%
     * overrides don't persist after goals/activities have changed.
     */
    static async resetActivityProgress(todayStr) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const resetData = {
                activityProgress: {
                    prayers: false,
                    quran: false,
                    dhikr: false,
                    journaling: false,
                },
                lastActivityResetDate: todayStr || this.getLocalDateKey(),
                // Also reset dailyProgress percentages
                'dailyProgress.overallPercentage': 0,
                'dailyProgress.prayersPercentage': 0,
                'dailyProgress.quranPercentage': 0,
                'dailyProgress.dhikrPercentage': 0,
                'dailyProgress.journalPercentage': 0,
            };

            const userRef = firestore().collection('users').doc(user.uid);
            await Promise.all([
                userRef.update(resetData),
                // Today's hand-ticked rings are cleared too, so the recap matches the dashboard
                userRef.collection('daily-rings').doc(todayStr || this.getLocalDateKey()).set({
                    prayers: false,
                    quran: false,
                    dhikr: false,
                    journaling: false,
                    updatedAt: firestore.FieldValue.serverTimestamp(),
                }, { merge: true }),
            ]);
            console.log('FirebaseService: activityProgress reset to false after preference change');
        } catch (error) {
            console.error('FirebaseService: Error resetting activityProgress:', error);
            throw error;
        }
    }

    /**
     * Listen to activity progress changes (real-time)
     * Auto-resets daily if lastActivityResetDate is not today
     */
    static listenToActivityProgress(callback, errorCallback) {
        try {
            const user = auth().currentUser;
            if (!user) {
                errorCallback(new Error('No authenticated user'));
                return () => { };
            }

            let lastCheckedDate = this.getLocalDateKey();
            const checkForReset = async () => {
                const todayStr = this.getLocalDateKey();
                if (todayStr !== lastCheckedDate) {
                    lastCheckedDate = todayStr;
                    console.log('ActivityProgress: local date changed, resetting all to false');
                    const resetData = {
                        activityProgress: {
                            prayers: false,
                            quran: false,
                            dhikr: false,
                            journaling: false,
                        },
                        lastActivityResetDate: todayStr,
                        // Also reset dailyProgress percentages so stale values
                        // don't leak through when any activity updates lastUpdated today
                        'dailyProgress.overallPercentage': 0,
                        'dailyProgress.prayersPercentage': 0,
                        'dailyProgress.quranPercentage': 0,
                        'dailyProgress.dhikrPercentage': 0,
                        'dailyProgress.journalPercentage': 0,
                    };
                    try {
                        await firestore()
                            .collection('users')
                            .doc(user.uid)
                            .update(resetData);
                        callback({ prayers: false, quran: false, dhikr: false, journaling: false });
                    } catch (resetErr) {
                        console.error('ActivityProgress: reset error', resetErr);
                    }
                }
            };

            const unsubscribe = firestore()
                .collection('users')
                .doc(user.uid)
                .onSnapshot(
                    async (doc) => {
                        if (doc.exists) {
                            const userData = doc.data();
                            const progress = userData.activityProgress || {};
                            const lastReset = userData.lastActivityResetDate;
                            const todayStr = this.getLocalDateKey();

                            if (lastReset !== todayStr) {
                                console.log('ActivityProgress: new day detected in snapshot, resetting all to false');
                                const resetData = {
                                    activityProgress: {
                                        prayers: false,
                                        quran: false,
                                        dhikr: false,
                                        journaling: false,
                                    },
                                    lastActivityResetDate: todayStr,
                                    // Also reset dailyProgress percentages so stale values
                                    // don't leak through when any activity updates lastUpdated today
                                    'dailyProgress.overallPercentage': 0,
                                    'dailyProgress.prayersPercentage': 0,
                                    'dailyProgress.quranPercentage': 0,
                                    'dailyProgress.dhikrPercentage': 0,
                                    'dailyProgress.journalPercentage': 0,
                                };
                                try {
                                    await firestore()
                                        .collection('users')
                                        .doc(user.uid)
                                        .update(resetData);
                                } catch (resetErr) {
                                    console.error('ActivityProgress: reset error', resetErr);
                                }
                                callback({ prayers: false, quran: false, dhikr: false, journaling: false });
                            } else {
                                callback(progress);
                            }
                        }
                    },
                    (error) => {
                        console.error('FirebaseService: Error listening to activity progress:', error);
                        errorCallback(error);
                    }
                );

            const interval = setInterval(checkForReset, 60000);

            const appStateSubscription = AppState.addEventListener('change', (nextAppState) => {
                if (nextAppState === 'active') {
                    checkForReset();
                }
            });

            return () => {
                clearInterval(interval);
                appStateSubscription.remove();
                unsubscribe();
            };
        } catch (error) {
            console.error('FirebaseService: Error setting up activity progress listener:', error);
            errorCallback(error);
            return () => { };
        }
    }

    /**
     * Save Dhikr goals to Firebase
     * @param {Object} dhikrGoals - Object with dhikr names as keys and counters as values
     * Example: { "SubhanAllah": 33, "Alhamdulillah": 100 }
     */
    static async saveDhikrGoals(dhikrGoals) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Transform object to array format for database
            // { "SubhanAllah": 33 } => [{ word: "SubhanAllah", counter: 33 }]
            const dhikrArray = Object.entries(dhikrGoals).map(([word, counter]) => ({
                word,
                counter
            }));

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('onboarding-info')
                .doc(user.uid)
                .set({
                    dikar: dhikrArray
                }, { merge: true });

            console.log(`Saved Dhikr goals: ${dhikrArray.length} dhikrs`);
        } catch (error) {
            console.error('FirebaseService: Error saving Dhikr goals:', error);
            throw error;
        }
    }

    // Old saveDhikrProgress removed


    /**
     * Listen to Today's Daily Dhikr Stats
     * Auto-resets daily at local midnight
     * @param {Function} onUpdate - Callback with dhikr counts
     */
    static listenToDailyDhikr(onUpdate) {
        try {
            const user = auth().currentUser;
            if (!user) return () => { };

            let currentDateKey = this.getLocalDateKey();
            let unsubscribe = null;

            const subscribeToDate = (dateKey) => {
                if (unsubscribe) unsubscribe();

                unsubscribe = firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('daily-dhikr')
                    .doc(dateKey)
                    .onSnapshot(
                        (doc) => {
                            if (doc.exists) {
                                const data = doc.data();
                                if (data) {
                                    // Remove metadata fields from the returned object so only dhikr counts remain
                                    const { lastUpdated, streak, streakUpdatedAt, ...dhikrCounts } = data;
                                    onUpdate(dhikrCounts);
                                    return;
                                }
                            }
                            // Push empty counts if no data for today
                            onUpdate({});
                        },
                        (error) => {
                            console.error('Error in daily dhikr snapshot:', error);
                            onUpdate({});
                        }
                    );
            };

            const resetCheckInterval = setInterval(() => {
                const newDateKey = this.getLocalDateKey();
                if (newDateKey !== currentDateKey) {
                    currentDateKey = newDateKey;
                    subscribeToDate(currentDateKey);
                }
            }, 60000);

            const appStateSubscription = AppState.addEventListener('change', (nextAppState) => {
                if (nextAppState === 'active') {
                    const newDateKey = this.getLocalDateKey();
                    if (newDateKey !== currentDateKey) {
                        currentDateKey = newDateKey;
                        subscribeToDate(currentDateKey);
                    }
                }
            });

            subscribeToDate(currentDateKey);

            return () => {
                clearInterval(resetCheckInterval);
                appStateSubscription.remove();
                if (unsubscribe) unsubscribe();
            };
        } catch (error) {
            console.error('FirebaseService: Error setting up daily dhikr listener:', error);
            return () => { };
        }
    }

    /**
     * Save a dua to user's favorites collection
     * @param {Object} dua - Dua object with arabic, english, transliteration, etc.
     */
        static async saveFavoriteDua(dua) {
            try {
                const user = auth().currentUser;
                if (!user) throw new Error('No authenticated user');

                // Use custom ID if provided (to prevent duplicates), otherwise fallback
                const duaId = dua.id ? String(dua.id) : (dua.hadithNumber ? `hadith_${dua.hadithNumber}` : `dua_${Date.now()}`);
                
                await firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('saved-duas')
                    .doc(duaId)
                    .set({
                        ...dua,
                        id: duaId, // Store ID inside the doc as well
                        savedAt: firestore.FieldValue.serverTimestamp()
                    }, { merge: true });

                console.log('Saved favored item to collection with ID:', duaId);
                return duaId;
            } catch (error) {
                console.error('FirebaseService: Error saving favorite item:', error);
                throw error;
            }
        }

    /**
     * Remove a dua from user's favorites
     * @param {string} duaId - ID of the dua to remove
     */
    static async removeFavoriteDua(duaId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('saved-duas')
                .doc(duaId)
                .delete();

            console.log('Removed dua from collection');
        } catch (error) {
            console.error('FirebaseService: Error removing favorite dua:', error);
            throw error;
        }
    }

    /**
     * Get all saved duas for the user
     * @returns {Array} Array of saved dua objects
     */
    static async getSavedDuas() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const snapshot = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('saved-duas')
                .orderBy('savedAt', 'desc')
                .get();

            const duas = [];
            snapshot.forEach(doc => {
                duas.push({
                    id: doc.id,
                    ...doc.data()
                });
            });

            return duas;
        } catch (error) {
            console.error('FirebaseService: Error getting saved duas:', error);
            throw error;
        }
    }

    /**
     * Save daily reading time (in seconds) to 'daily-quran' collection
     * Structure: users/{uid}/daily-quran/{date}
     * @param {number} seconds - Reading time in seconds
     */
    static async saveDailyReadingTime(seconds) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // 1. Get User's Goal from Settings (onboarding-info)
            let goalMinutes = 15; // Default
            try {
                const onboardingDoc = await firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('onboarding-info')
                    .doc(user.uid)
                    .get();

                if (onboardingDoc.exists && onboardingDoc.data().quran) {
                    goalMinutes = onboardingDoc.data().quran.minutesDay || 15;
                }
            } catch (err) {
                console.log('Error fetching goal, using default:', err);
            }

            // 2. Prepare Data
            const minutesFloat = parseFloat((seconds / 60).toFixed(2));
            const minutesInt = Math.floor(seconds / 60);
            const goalSeconds = goalMinutes * 60;

            const todayDate = new Date();
            const today = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;

            const docRef = firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-quran')
                .doc(today);

            // 3. Update Reading Stats (Without Streak first)
            await docRef.set({
                actualSecondsDay: seconds,
                actualMinutesDay: minutesFloat,
                actualMinutesInt: minutesInt,
                goalMinutes: goalMinutes,
                lastUpdated: firestore.FieldValue.serverTimestamp()
            }, { merge: true });

            console.log(`Saved Quran time: ${seconds}s / ${goalSeconds}s (Goal: ${goalMinutes}m)`);

            // 4. Streak Logic (If Goal Reached)
            if (seconds >= goalSeconds) {
                const docSnap = await docRef.get();
                const data = docSnap.data();

                // Check if streak already recorded TODAY
                if (data && data.streak !== undefined) {
                    console.log('Quran streak already recorded for today:', data.streak);
                    return;
                }

                // Check Yesterday's Streak
                const yesterdayDate = new Date();
                yesterdayDate.setDate(yesterdayDate.getDate() - 1);
                const yesterday = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;

                const yesterdayDoc = await firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('daily-quran')
                    .doc(yesterday)
                    .get();

                let prevStreak = 0;
                if (yesterdayDoc.exists) {
                    const yData = yesterdayDoc.data();
                    if (yData && yData.streak !== undefined) {
                        prevStreak = yData.streak;
                    }
                }

                const newStreak = prevStreak + 1;
                console.log(`Updating Quran Streak: ${prevStreak} -> ${newStreak}`);

                // Save Streak Update
                await docRef.set({
                    streak: newStreak,
                    streakUpdatedAt: firestore.FieldValue.serverTimestamp()
                }, { merge: true });

                // Clean up root user fields if they exist
                try {
                    await firestore().collection('users').doc(user.uid).update({
                        'onboarding-info.quran.currentStreak': firestore.FieldValue.delete(),
                        'onboarding-info.quran.lastStreakUpdate': firestore.FieldValue.delete()
                    });
                } catch (cleanupError) {
                    // Ignore
                }
            }
        } catch (error) {
            console.error('FirebaseService: Error saving daily reading time:', error);
            throw error;
        }
    }

    /**
     * Get daily reading time from 'daily-quran' collection
     * @returns {number} Reading time in SECONDS
     */
    static async getDailyReadingTime() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const todayDate = new Date();
            const today = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;

            const doc = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-quran')
                .doc(today)
                .get();

            if (!doc.exists) {
                return 0;
            }

            const data = doc.data();
            return data?.actualSecondsDay || 0;
        } catch (error) {
            console.error('FirebaseService: Error getting daily reading time:', error);
            return 0;
        }
    }

    /**
     * Get Quran stats for UI (Current Progress + Streak)
     */
    static async getQuranStats() {
        try {
            const user = auth().currentUser;
            if (!user) return { seconds: 0, streak: 0 };

            const todayDate = new Date();
            const today = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;
            const yesterdayDate = new Date();
            yesterdayDate.setDate(yesterdayDate.getDate() - 1);
            const yesterday = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;

            // Get Today
            const todayDoc = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-quran')
                .doc(today)
                .get();

            let seconds = 0;
            let streak = 0;

            if (todayDoc.exists) {
                const data = todayDoc.data();
                seconds = data.actualSecondsDay || 0;
                if (data.streak !== undefined) {
                    streak = data.streak;
                }
            }

            // If no streak today, check if active from yesterday
            if (streak === 0) {
                const yesterdayDoc = await firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('daily-quran')
                    .doc(yesterday)
                    .get();

                if (yesterdayDoc.exists) {
                    const yData = yesterdayDoc.data();
                    if (yData && yData.streak !== undefined) {
                        streak = yData.streak; // Show current active streak even if not incremented yet
                    }
                }
            }

            return { seconds, streak };
        } catch (error) {
            console.error('Error getting quran stats:', error);
            return { seconds: 0, streak: 0 };
        }
    }

    /**
     * Reset daily reading time
     * No-op now as we use date-based documents
     */
    static async resetDailyReadingTime() {
        // No longer needed with new structure, keeping for compatibility
        console.log('resetDailyReadingTime called (No-op for daily-quran structure)');
    }

    /**
     * Save a journal entry to Firestore
     * Stores entries in a single document with an array field
     * @param {Object} entry - Journal entry data
     * @param {string} entry.mode - 'Guided' or 'Free write'
     * @param {string} entry.themeTitle - Theme title (for guided mode)
     * @param {string} entry.themeDescription - Theme description (for guided mode)
     * @param {string} entry.content - User's written content
     */
    /**
     * Save a journal entry to Firestore
     * Stores entries in 'daily-journals/{date}' collection
     * @param {Object} entry - Journal entry data
     */
    static async saveJournalEntry(entry) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const todayDate = new Date();
            const today = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;

            const journalEntry = {
                id: `journal_${Date.now()}`,
                mode: entry.mode,
                themeTitle: entry.themeTitle || null,
                themeDescription: entry.themeDescription || null,
                content: entry.content,
                isArchived: entry.isArchived || false,
                createdAt: new Date().toISOString(),
            };

            const docRef = firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-journals')
                .doc(today);

            // Save entry to array in daily doc
            await docRef.set({
                entries: firestore.FieldValue.arrayUnion(journalEntry),
                lastUpdated: firestore.FieldValue.serverTimestamp()
            }, { merge: true });

            console.log('Saved journal entry to daily-journals');

            // --- Streak Logic ---
            const docSnap = await docRef.get();
            const data = docSnap.data();

            // Only update streak if not already updated for today
            if (data && data.streak === undefined) {
                // Check Yesterday's Streak
                const yesterdayDate = new Date();
                yesterdayDate.setDate(yesterdayDate.getDate() - 1);
                const yesterday = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;

                const yesterdayDoc = await firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('daily-journals')
                    .doc(yesterday)
                    .get();

                let prevStreak = 0;
                if (yesterdayDoc.exists) {
                    const yData = yesterdayDoc.data();
                    if (yData && yData.streak !== undefined) {
                        prevStreak = yData.streak;
                    }
                }

                const newStreak = prevStreak + 1;
                console.log(`Updating Journal Streak: ${prevStreak} -> ${newStreak}`);

                // Save Streak Update
                await docRef.set({
                    streak: newStreak,
                    streakUpdatedAt: firestore.FieldValue.serverTimestamp()
                }, { merge: true });
            }

            // Cleanup old journals collection (if it exists)
            try {
                // We cannot delete a collection directly in client SDK, but we can delete the main doc
                // assuming users/{uid}/journals/{uid} was the only doc
                await firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('journals')
                    .doc(user.uid)
                    .delete();
            } catch (err) {
                // Ignore if already deleted or doesn't exist
            }

            return journalEntry.id;

        } catch (error) {
            console.error('FirebaseService: Error saving journal entry:', error);
            throw error;
        }
    }

    /**
     * Get all journal entries for the current user (Aggregated from daily collections)
     * @returns {Array} Array of journal entries
     */
    static async getJournalEntries() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // For now, we will query all docs in daily-journals
            // In a production app with years of data, you might want to limit this query (e.g. last 30 days)
            const snapshot = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-journals')
                .get();

            let allEntries = [];
            snapshot.forEach(doc => {
                const data = doc.data();
                if (data.entries && Array.isArray(data.entries)) {
                    allEntries = [...allEntries, ...data.entries];
                }
            });

            // Sort by createdAt descending (newest first)
            return allEntries.sort((a, b) => {
                return new Date(b.createdAt) - new Date(a.createdAt);
            });
        } catch (error) {
            console.error('FirebaseService: Error getting journal entries:', error);
            throw error;
        }
    }

    /**
     * Delete a journal entry
     * Needs to find which daily document contains the entry
     * @param {string} entryId - ID of the entry to delete
     * @param {string} entryDate - Optional: Date of the entry to optimize search
     */
    static async deleteJournalEntry(entryId, entryDate) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            let querySnapshot;
            if (entryDate) {
                const d = new Date(entryDate);
                const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

                // Directly get that document
                const docRef = firestore().collection('users').doc(user.uid).collection('daily-journals').doc(dateKey);
                const doc = await docRef.get();
                if (doc.exists) {
                    const data = doc.data();
                    const newEntries = (data.entries || []).filter(e => e.id !== entryId);
                    await docRef.update({ entries: newEntries });
                    console.log('Deleted journal entry from specific date');
                    return;
                }
            }

            // Fallback: search all (expensive but safe if date missing)
            querySnapshot = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-journals')
                .get();

            for (const doc of querySnapshot.docs) {
                const data = doc.data();
                if (data.entries && Array.isArray(data.entries)) {
                    const entryExists = data.entries.some(e => e.id === entryId);
                    if (entryExists) {
                        const newEntries = data.entries.filter(e => e.id !== entryId);
                        await doc.ref.update({ entries: newEntries });
                        console.log('Deleted journal entry found in doc:', doc.id);
                        break;
                    }
                }
            }

        } catch (error) {
            console.error('FirebaseService: Error deleting journal entry:', error);
            throw error;
        }
    }

    static async markJournalComplete() {
        // This function is now deprecated - completion is tracked automatically
        // when entries are saved in the journals collection
        console.log('markJournalComplete called (now automatic via entries)');
    }

    /**
     * Get journal completion stats (today's status and streak)
     * Checks the journals collection entries array
     * @returns {Object} { completedToday: boolean, streak: number }
     */

    static async getJournalStats() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const todayDate = new Date();
            const today = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;
            const yesterdayDate = new Date();
            yesterdayDate.setDate(yesterdayDate.getDate() - 1);
            const yesterday = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;

            // Check Today
            const todayDoc = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-journals')
                .doc(today)
                .get();

            let completedToday = false;
            let streak = 0;

            if (todayDoc.exists) {
                const data = todayDoc.data();
                if (data) {
                    if (data.entries && data.entries.length > 0) {
                        completedToday = true;
                    }
                    if (data.streak !== undefined) {
                        streak = data.streak;
                    }
                }
            }

            // If no streak today, check if active from yesterday
            if (streak === 0) {
                const yesterdayDoc = await firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('daily-journals')
                    .doc(yesterday)
                    .get();

                if (yesterdayDoc.exists) {
                    const yData = yesterdayDoc.data();
                    if (yData && yData.streak !== undefined) {
                        streak = yData.streak; // Active streak
                    }
                }
            }

            return { completedToday, streak };
        } catch (error) {
            console.error('FirebaseService: Error getting journal stats:', error);
            return { completedToday: false, streak: 0 };
        }
    }

    /**
     * Listen to Today's Daily Journal Stats
     */
    static listenToDailyJournal(onUpdate) {
        try {
            const user = auth().currentUser;
            if (!user) return () => { };

            let currentDateKey = this.getLocalDateKey();
            let unsubscribe = null;

            const getYesterdayKey = (dateKey) => {
                const [year, month, day] = dateKey.split('-').map(Number);
                const date = new Date(year, month - 1, day);
                date.setDate(date.getDate() - 1);
                return this.getLocalDateKey(date);
            };

            const subscribeToDate = (dateKey) => {
                if (unsubscribe) unsubscribe();

                const yesterdayKey = getYesterdayKey(dateKey);
                unsubscribe = firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('daily-journals')
                    .doc(dateKey)
                    .onSnapshot(async (doc) => {
                        let completedToday = false;
                        let streak = 0;

                        if (doc.exists) {
                            const data = doc.data();
                            if (data) {
                                if (data.entries && data.entries.length > 0) {
                                    completedToday = true;
                                }
                                streak = data.streak || 0;
                            }
                        }

                        if (streak === 0) {
                            try {
                                const yesterdayDoc = await firestore()
                                    .collection('users')
                                    .doc(user.uid)
                                    .collection('daily-journals')
                                    .doc(yesterdayKey)
                                    .get();

                                if (yesterdayDoc.exists) {
                                    const yData = yesterdayDoc.data();
                                    if (yData && yData.streak !== undefined) {
                                        streak = yData.streak;
                                    }
                                }
                            } catch (e) {
                                console.error(e);
                            }
                        }

                        onUpdate({ completedToday, streak });
                    });
            };

            const resetCheckInterval = setInterval(() => {
                const newDateKey = this.getLocalDateKey();
                if (newDateKey !== currentDateKey) {
                    currentDateKey = newDateKey;
                    subscribeToDate(currentDateKey);
                }
            }, 60000);

            const appStateSubscription = AppState.addEventListener('change', (nextAppState) => {
                if (nextAppState === 'active') {
                    const newDateKey = this.getLocalDateKey();
                    if (newDateKey !== currentDateKey) {
                        currentDateKey = newDateKey;
                        subscribeToDate(currentDateKey);
                    }
                }
            });

            subscribeToDate(currentDateKey);

            return () => {
                clearInterval(resetCheckInterval);
                appStateSubscription.remove();
                if (unsubscribe) unsubscribe();
            };
        } catch (error) {
            console.error('Error listening to daily journal:', error);
            return () => { };
        }
    }


    /**
     * Save a new organization
     * @param {Object} org - Organization data
     * @param {string} org.name - Organization name
     * @param {string} org.url - Organization website URL
     * @param {string} org.color - Organization display color
     */
    static async saveOrganization(org) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const orgId = `org_${Date.now()}`;
            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('organizations')
                .doc(orgId)
                .set({
                    name: org.name,
                    url: org.url,
                    color: org.color || '#7A9181',
                    createdAt: firestore.FieldValue.serverTimestamp(),
                });

            console.log('Saved organization with color:', org.color, '| orgId:', orgId);
            return orgId;
        } catch (error) {
            console.error('FirebaseService: Error saving organization:', error);
            throw error;
        }
    }

    /**
     * Get all organizations for the current user
     * @returns {Array} Array of organizations
     */
    static async getOrganizations() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const snapshot = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('organizations')
                .orderBy('createdAt', 'desc')
                .get();

            const organizations = [];
            snapshot.forEach(doc => {
                organizations.push({
                    id: doc.id,
                    ...doc.data()
                });
            });

            return organizations;
        } catch (error) {
            console.error('FirebaseService: Error getting organizations:', error);
            return [];
        }
    }

    /**
     * Delete an organization
     * @param {string} orgId - Organization ID to delete
     */
    static async deleteOrganization(orgId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('organizations')
                .doc(orgId)
                .delete();

            console.log('Deleted organization');
        } catch (error) {
            console.error('FirebaseService: Error deleting organization:', error);
            throw error;
        }
    }

    /**
     * Save a new donation
     * @param {Object} donation - Donation data
     * @param {string} donation.organizationName - Name of organization
     * @param {number} donation.amount - Donation amount
     * @param {string} donation.date - Donation date (ISO string)
     * @param {string} donation.category - Donation category
     */
    static async saveDonation(donation) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const donationId = `donation_${Date.now()}`;
            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('donations')
                .doc(donationId)
                .set({
                    organizationName: donation.organizationName,
                    amount: donation.amount,
                    date: donation.date,
                    category: donation.category || '',
                    createdAt: firestore.FieldValue.serverTimestamp(),
                });

            console.log('Saved donation');
            return donationId;
        } catch (error) {
            console.error('FirebaseService: Error saving donation:', error);
            throw error;
        }
    }

    /**
     * Get all donations for the current user
     * @returns {Array} Array of donations
     */
    static async getDonations() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const snapshot = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('donations')
                .orderBy('createdAt', 'desc')
                .get();

            const donations = [];
            snapshot.forEach(doc => {
                donations.push({
                    id: doc.id,
                    ...doc.data()
                });
            });

            return donations;
        } catch (error) {
            console.error('FirebaseService: Error getting donations:', error);
            return [];
        }
    }

    /**
     * Delete a donation
     * @param {string} donationId - Donation ID to delete
     */
    static async deleteDonation(donationId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('donations')
                .doc(donationId)
                .delete();

            console.log('Deleted donation');
        } catch (error) {
            console.error('FirebaseService: Error deleting donation:', error);
            throw error;
        }
    }

    /**
     * Get donation statistics (this month and this year)
     * @returns {Object} { thisMonth: number, thisYear: number }
     */
    static async getDonationStats() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const donations = await this.getDonations();

            const now = new Date();
            const currentMonth = now.getMonth();
            const currentYear = now.getFullYear();

            let thisMonth = 0;
            let thisYear = 0;

            donations.forEach(donation => {
                const donationDate = new Date(donation.date);
                const amount = parseFloat(donation.amount) || 0;

                if (donationDate.getFullYear() === currentYear) {
                    thisYear += amount;
                    if (donationDate.getMonth() === currentMonth) {
                        thisMonth += amount;
                    }
                }
            });

            return { thisMonth, thisYear };
        } catch (error) {
            console.error('FirebaseService: Error getting donation stats:', error);
            return { thisMonth: 0, thisYear: 0 };
        }
    }

    /**
     * Save prayer completion status for today
     * @param {Object} prayerCompletion - { Fajr: boolean, Dhuhr: boolean, Asr: boolean, Maghrib: boolean, Isha: boolean }
     */
    /**
     * The Prayers ring was ticked (or un-ticked) on the dashboard.
     * Ticked: the prayers not yet logged today are added, so the day has all five.
     * Un-ticked: only the prayers that tick added are removed; ones the user logged stay.
     */
    static async logPrayersFromDashboard(completed) {
        const user = auth().currentUser;
        if (!user) throw new Error('No authenticated user');
        const dateKey = this.getLocalDateKey();
        const ref = firestore().collection('users').doc(user.uid).collection('daily-prayers').doc(dateKey);
        let stored = {};
        try {
            const snap = await ref.get(); // from the local cache when offline
            if (snap.exists) stored = snap.data() || {};
        } catch (error) {
            console.warn('FirebaseService: could not read today\'s prayers before the dashboard tick', error?.message);
        }
        if (completed) {
            const { update } = completeFromDashboard(stored);
            await ref.set({ date: dateKey, ...update, updatedAt: firestore.FieldValue.serverTimestamp() }, { merge: true });
        } else {
            const { update } = undoDashboardCompletion(stored);
            await ref.set({
                ...update,
                addedFromDashboard: firestore.FieldValue.delete(),
                updatedAt: firestore.FieldValue.serverTimestamp(),
            }, { merge: true });
        }
    }

    static async savePrayerCompletion(prayerCompletion) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Get today's date in YYYY-MM-DD format
            const today = new Date();
            const dateKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-prayers')
                .doc(dateKey)
                .set({
                    date: dateKey,
                    Fajr: prayerCompletion.Fajr || false,
                    Dhuhr: prayerCompletion.Dhuhr || false,
                    Asr: prayerCompletion.Asr || false,
                    Maghrib: prayerCompletion.Maghrib || false,
                    Isha: prayerCompletion.Isha || false,
                    // Prayers edited one by one: what is ticked now is the record
                    addedFromDashboard: firestore.FieldValue.delete(),
                    updatedAt: firestore.FieldValue.serverTimestamp(),
                }, { merge: true });

            // A day is completed only with all five: if one is un-ticked on Prayer Times,
            // the dashboard's Prayers tick (if any) no longer holds
            if (!isPrayerDayComplete(prayerCompletion)) {
                const userRef = firestore().collection('users').doc(user.uid);
                Promise.all([
                    userRef.update({ 'activityProgress.prayers': false }),
                    userRef.collection('daily-rings').doc(dateKey).set({ prayers: false }, { merge: true }),
                ]).catch((error) => console.warn('FirebaseService: could not clear the dashboard Prayers tick', error?.message));
            }

            console.log('Prayer completion saved for', dateKey);
        } catch (error) {
            console.error('FirebaseService: Error saving prayer completion:', error);
            throw error;
        }
    }

    /**
     * Get prayer completion status for today
     * @returns {Object} { Fajr: boolean, Dhuhr: boolean, Asr: boolean, Maghrib: boolean, Isha: boolean }
     */
    static async getPrayerCompletion() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Get today's date in YYYY-MM-DD format
            const today = new Date();
            const dateKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

            const doc = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-prayers')
                .doc(dateKey)
                .get();

            if (doc.exists) {
                const data = doc.data();
                if (data) {
                    return {
                        Fajr: data.Fajr || false,
                        Dhuhr: data.Dhuhr || false,
                        Asr: data.Asr || false,
                        Maghrib: data.Maghrib || false,
                        Isha: data.Isha || false,
                    };
                }
            }

            // Return all false if no data for today
            return {
                Fajr: false,
                Dhuhr: false,
                Asr: false,
                Maghrib: false,
                Isha: false,
            };
        } catch (error) {
            console.error('FirebaseService: Error getting prayer completion:', error);
            return {
                Fajr: false,
                Dhuhr: false,
                Asr: false,
                Maghrib: false,
                Isha: false,
            };
        }
    }

    /**
     * Listen to prayer completion changes in real-time
     * @param {Function} onUpdate - Callback when prayer completion changes
     * @param {Function} onError - Callback when error occurs
     * @returns {Function} Unsubscribe function
     */
    static listenToPrayerCompletion(onUpdate, onError) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            let currentDateKey = this.getLocalDateKey();
            let unsubscribe = null;

            const subscribeToDate = (dateKey) => {
                if (unsubscribe) unsubscribe();
                unsubscribe = firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('daily-prayers')
                    .doc(dateKey)
                    .onSnapshot(
                        (doc) => {
                            if (doc.exists) {
                                const data = doc.data();
                                if (data) {
                                    onUpdate({
                                        Fajr: data.Fajr || false,
                                        Dhuhr: data.Dhuhr || false,
                                        Asr: data.Asr || false,
                                        Maghrib: data.Maghrib || false,
                                        Isha: data.Isha || false,
                                    });
                                } else {
                                    onUpdate({
                                        Fajr: false,
                                        Dhuhr: false,
                                        Asr: false,
                                        Maghrib: false,
                                        Isha: false,
                                    });
                                }
                            } else {
                                onUpdate({
                                    Fajr: false,
                                    Dhuhr: false,
                                    Asr: false,
                                    Maghrib: false,
                                    Isha: false,
                                });
                            }
                        },
                        (error) => {
                            console.error('Error listening to prayer completion:', error);
                            if (onError) onError(error);
                        }
                    );
            };

            const resetCheckInterval = setInterval(() => {
                const newDateKey = this.getLocalDateKey();
                if (newDateKey !== currentDateKey) {
                    currentDateKey = newDateKey;
                    subscribeToDate(currentDateKey);
                }
            }, 60000);

            const appStateSubscription = AppState.addEventListener('change', (nextAppState) => {
                if (nextAppState === 'active') {
                    const newDateKey = this.getLocalDateKey();
                    if (newDateKey !== currentDateKey) {
                        currentDateKey = newDateKey;
                        subscribeToDate(currentDateKey);
                    }
                }
            });

            subscribeToDate(currentDateKey);

            return () => {
                clearInterval(resetCheckInterval);
                appStateSubscription.remove();
                if (unsubscribe) unsubscribe();
            };
        } catch (error) {
            console.error('FirebaseService: Error setting up prayer completion listener:', error);
            if (onError) onError(error);
            return () => { }; // Return empty unsubscribe function
        }
    }

    /**
     * Listen to Today's Daily Quran Stats
     */
    static listenToDailyQuran(onUpdate) {
        try {
            const user = auth().currentUser;
            if (!user) return () => { };

            let currentDateKey = this.getLocalDateKey();
            let unsubscribe = null;

            const getYesterdayKey = (dateKey) => {
                const [year, month, day] = dateKey.split('-').map(Number);
                const date = new Date(year, month - 1, day);
                date.setDate(date.getDate() - 1);
                return this.getLocalDateKey(date);
            };

            const subscribeToDate = (dateKey) => {
                if (unsubscribe) unsubscribe();

                const yesterdayKey = getYesterdayKey(dateKey);
                unsubscribe = firestore()
                    .collection('users')
                    .doc(user.uid)
                    .collection('daily-quran')
                    .doc(dateKey)
                    .onSnapshot(async (doc) => {
                        let seconds = 0;
                        let streak = 0;

                        if (doc.exists) {
                            const data = doc.data();
                            seconds = data.actualSecondsDay || 0;
                            streak = data.streak || 0;
                        }

                        if (streak === 0) {
                            try {
                                const yesterdayDoc = await firestore()
                                    .collection('users')
                                    .doc(user.uid)
                                    .collection('daily-quran')
                                    .doc(yesterdayKey)
                                    .get();

                                if (yesterdayDoc.exists) {
                                    const yData = yesterdayDoc.data();
                                    if (yData && yData.streak !== undefined) {
                                        streak = yData.streak;
                                    }
                                }
                            } catch (e) {
                                console.error('Error fetching yesterday streak in listener:', e);
                            }
                        }

                        onUpdate({ seconds, streak });
                    });
            };

            const resetCheckInterval = setInterval(() => {
                const newDateKey = this.getLocalDateKey();
                if (newDateKey !== currentDateKey) {
                    currentDateKey = newDateKey;
                    subscribeToDate(currentDateKey);
                }
            }, 60000);

            const appStateSubscription = AppState.addEventListener('change', (nextAppState) => {
                if (nextAppState === 'active') {
                    const newDateKey = this.getLocalDateKey();
                    if (newDateKey !== currentDateKey) {
                        currentDateKey = newDateKey;
                        subscribeToDate(currentDateKey);
                    }
                }
            });

            subscribeToDate(currentDateKey);

            return () => {
                clearInterval(resetCheckInterval);
                appStateSubscription.remove();
                if (unsubscribe) unsubscribe();
            };
        } catch (error) {
            console.error('Error listening to daily quran:', error);
            return () => { };
        }
    }

    /**
     * Save dhikr progress for a specific dhikr
     * @param {string} dhikrName - Name of the dhikr
     * @param {number} count - Current count
     */
    static async saveDhikrProgress(dhikrName, count) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Get today's date in YYYY-MM-DD format
            const today = new Date();
            const dateKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

            await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-dhikr')
                .doc(dateKey)
                .set({
                    [dhikrName]: count,
                    lastUpdated: firestore.FieldValue.serverTimestamp(),
                }, { merge: true });

            console.log(`✅ Dhikr saved locally & queued for sync: ${dhikrName} = ${count}`);
        } catch (error) {
            // If offline, Firestore persistence will queue this write automatically
            console.warn(`⚠️ Dhikr progress save (will sync when online): ${dhikrName} = ${count}`, error?.message);
            // Don't throw - let Firestore handle offline persistence
        }
    }

    /**
     * Get dhikr progress for today
     * @returns {Object} Object with dhikr names as keys and counts as values
     */
    static async getDhikrProgress() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Get today's date in YYYY-MM-DD format
            const today = new Date();
            const dateKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

            const doc = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-dhikr')
                .doc(dateKey)
                .get();

            if (doc.exists) {
                const data = doc.data();
                if (data) {
                    // Remove metadata fields from the returned object so only dhikr counts remain
                    const { lastUpdated, streak, streakUpdatedAt, ...dhikrCounts } = data;
                    return dhikrCounts;
                }
            }

            // Return empty object if no data for today
            return {};
        } catch (error) {
            console.error('FirebaseService: Error getting dhikr progress:', error);
            return {};
        }
    }

    static async updateDhikrStreak() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const todayDate = new Date();
            const today = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;

            const yesterdayDate = new Date();
            yesterdayDate.setDate(yesterdayDate.getDate() - 1);
            const yesterday = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;

            // Check if streak already recorded for today
            const todayDocRef = firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-dhikr')
                .doc(today);

            const todayDoc = await todayDocRef.get();
            if (todayDoc.exists) {
                const docData = todayDoc.data();
                if (docData && docData.streak !== undefined) {
                    console.log('Dhikr streak already updated for today:', docData.streak);
                    return docData.streak;
                }
            }

            // Get yesterday's streak
            const yesterdayDocRef = firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-dhikr')
                .doc(yesterday);

            const yesterdayDoc = await yesterdayDocRef.get();
            let prevStreak = 0;

            if (yesterdayDoc.exists) {
                const docData = yesterdayDoc.data();
                if (docData && docData.streak !== undefined) {
                    prevStreak = docData.streak;
                }
            }

            const currentStreak = prevStreak + 1;
            console.log(`Dhikr Streak: Yesterday=${prevStreak}, Today=${currentStreak}`);

            // Save updated streak to today's document
            await todayDocRef.set({
                streak: currentStreak,
                streakUpdatedAt: firestore.FieldValue.serverTimestamp()
            }, { merge: true });

            // Clean up root user fields if they exist
            try {
                await firestore().collection('users').doc(user.uid).update({
                    dhikrStreak: firestore.FieldValue.delete(),
                    dhikrLastCompletedDate: firestore.FieldValue.delete(),
                    dhikrLastStreakUpdate: firestore.FieldValue.delete()
                });
            } catch (cleanupError) {

            }

            return currentStreak;
        } catch (error) {
            console.error('Error updating dhikr streak:', error);
            throw error;
        }
    }

    static async getDhikrStreak() {
        try {
            const user = auth().currentUser;
            if (!user) return 0;

            const todayDate = new Date();
            const today = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;

            const yesterdayDate = new Date();
            yesterdayDate.setDate(yesterdayDate.getDate() - 1);
            const yesterday = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;

            // Check today
            const todayDoc = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-dhikr')
                .doc(today)
                .get();

            if (todayDoc.exists) {
                const data = todayDoc.data();
                if (data && data.streak !== undefined) {
                    return data.streak;
                }
            }

            // Check yesterday
            const yesterdayDoc = await firestore()
                .collection('users')
                .doc(user.uid)
                .collection('daily-dhikr')
                .doc(yesterday)
                .get();

            if (yesterdayDoc.exists) {
                const data = yesterdayDoc.data();
                if (data && data.streak !== undefined) {
                    return data.streak;
                }
            }

            return 0;
        } catch (error) {
            console.error('Error getting dhikr streak:', error);
            return 0;
        }
    }

    /**
     * Update overall daily progress (from DailyGrowthScreen)
     */
    static async updateOverallProgress(percentage, ringPercentages = {}) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const today = new Date();
            today.setHours(0, 0, 0, 0);

            const updateData = {
                'dailyProgress.overallPercentage': percentage,
                'dailyProgress.prayersPercentage': ringPercentages.prayers ?? 0,
                'dailyProgress.quranPercentage': ringPercentages.quran ?? 0,
                'dailyProgress.dhikrPercentage': ringPercentages.dhikr ?? 0,
                'dailyProgress.journalPercentage': ringPercentages.journal ?? 0,
                'dailyProgress.lastUpdated': firestore.FieldValue.serverTimestamp(),
            };

            await firestore()
                .collection('users')
                .doc(user.uid)
                .update(updateData);
        } catch (error) {
            console.error('FirebaseService: Error updating overall progress:', error);
            throw error;
        }
    }

    /**
     * Listen to overall daily progress (real-time)
     */
    static listenToOverallProgress(callback, errorCallback = () => { }) {
        try {
            const user = auth().currentUser;
            if (!user) {
                errorCallback(new Error('No authenticated user'));
                return () => { };
            }

            let currentDateKey = this.getLocalDateKey();
            let unsubscribe = null;

            const setupListener = (dateKey) => {
                if (unsubscribe) unsubscribe();
                
                unsubscribe = firestore()
                    .collection('users')
                    .doc(user.uid)
                    .onSnapshot(
                        (doc) => {
                            if (doc.exists) {
                                const data = doc.data() || {};
                                const lastUpdated = data.dailyProgress?.lastUpdated?.toDate();
                                const todayStr = this.getLocalDateKey();
                                
                                // If data is from a previous day, return 0s
                                if (lastUpdated && this.getLocalDateKey(lastUpdated) !== todayStr) {
                                    callback(0, {
                                        prayers: 0,
                                        quran: 0,
                                        dhikr: 0,
                                        journal: 0,
                                    });
                                } else {
                                    const progress = data.dailyProgress?.overallPercentage || 0;
                                    const ringPercentages = {
                                        prayers: data.dailyProgress?.prayersPercentage || 0,
                                        quran: data.dailyProgress?.quranPercentage || 0,
                                        dhikr: data.dailyProgress?.dhikrPercentage || 0,
                                        journal: data.dailyProgress?.journalPercentage || 0,
                                    };
                                    callback(progress, ringPercentages);
                                }
                            }
                        },
                        (error) => {
                            console.error('FirebaseService: Error listening to overall progress:', error);
                            errorCallback(error);
                        }
                    );
            };

            const resetCheckInterval = setInterval(() => {
                const newDateKey = this.getLocalDateKey();
                if (newDateKey !== currentDateKey) {
                    currentDateKey = newDateKey;
                    // Trigger a local reset immediately
                    callback(0, { prayers: 0, quran: 0, dhikr: 0, journal: 0 });
                    // No need to re-subscribe to root doc, but we can if we want to be safe
                    setupListener(currentDateKey);
                }
            }, 60000);

            setupListener(currentDateKey);

            return () => {
                clearInterval(resetCheckInterval);
                if (unsubscribe) unsubscribe();
            };
        } catch (error) {
            console.error('FirebaseService: Error setting up overall progress listener:', error);
            errorCallback(error);
            return () => { };
        }
    }
    // ==================== CIRCLE MODULE ====================

    // ==========================================
    // ── SUBSCRIPTION SYNC ─────────────────────
    // ==========================================

    /**
     * Update user's subscription status in their root doc
     * This allows backend queries to enforce limits based on pro status
     * @param {boolean} isProUser 
     */
    static async updateUserSubscriptionStatus(isProUser) {
        try {
            const user = auth().currentUser;
            if (!user) return; // Silent return if not logged in
            await firestore()
                .collection('users')
                .doc(user.uid)
                .set({ isProUser }, { merge: true });
        } catch (error) {
            console.error('FirebaseService: Error updating subscription status:', error);
        }
    }

    /**
     * Get count of circles created by user
     */
    static async getOwnedCirclesCount() {
        try {
            const user = auth().currentUser;
            if (!user) return 0;
            const snapshot = await firestore()
                .collection('circles')
                .where('createdBy', '==', user.uid)
                .get();
            return snapshot.size;
        } catch (error) {
            console.error('FirebaseService: Error getting owned circles count:', error);
            return 0;
        }
    }

    /**
     * Generate a unique invite code in XXX-XXXX format
     * @returns {string} Unique invite code
     */
    static _generateInviteCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Exclude confusing chars O/0/I/1
        const part1 = Array.from({ length: 3 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
        const part2 = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
        return `${part1}-${part2}`;
    }

    /**
     * Create a new circle
     * 1. Check user hasn't exceeded 3 circles
     * 2. Generate unique invite code
     * 3. Create circles document
     * 4. Create circleMembers document with role=admin
     * @param {string} name - Circle name
     * @param {string} type - 'named' or 'anonymous'
     * @returns {Object} { circleId, inviteCode }
     */
    static async createCircle(name, type) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Circle creation is now unlimited for all users
            // (Previous limit of 1 for free users has been removed)

            // 2. Generate unique invite code
            let inviteCode;
            let isUnique = false;
            while (!isUnique) {
                inviteCode = this._generateInviteCode();
                const existing = await firestore()
                    .collection('circles')
                    .where('inviteCode', '==', inviteCode)
                    .get();
                if (existing.empty) isUnique = true;
            }

            // 3. Create circle document
            const circleRef = await firestore()
                .collection('circles')
                .add({
                    name,
                    type,
                    inviteCode,
                    createdBy: user.uid,
                    createdAt: firestore.FieldValue.serverTimestamp(),
                    memberCount: 1,
                });

            // 4. Create circleMembers document (creator = admin)
            await firestore()
                .collection('circleMembers')
                .add({
                    circleId: circleRef.id,
                    userId: user.uid,
                    joinedAt: firestore.FieldValue.serverTimestamp(),
                    role: 'admin',
                });

            console.log('Circle created:', circleRef.id, 'Invite code:', inviteCode);
            return { circleId: circleRef.id, inviteCode };
        } catch (error) {
            console.error('FirebaseService: Error creating circle:', error);
            throw error;
        }
    }

    /**
     * Join a circle using an invite code
     * 1. Find circle by inviteCode
     * 2. Check circle member count < 10
     * 3. Check user circle count < 3
     * 4. Check user not already a member
     * 5. Create circleMembers document
     * 6. Increment circles.memberCount
     * @param {string} inviteCode - Circle invite code
     * @returns {Object} { circleId, circleName }
     */
    static async joinCircle(inviteCode) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const code = inviteCode.trim().toUpperCase();

            // 1. Find circle by invite code
            const circleSnapshot = await firestore()
                .collection('circles')
                .where('inviteCode', '==', code)
                .get();

            if (circleSnapshot.empty) {
                throw new Error('No circle found with this invite code. Please check and try again.');
            }

            const circleDoc = circleSnapshot.docs[0];
            const circleId = circleDoc.id;
            const circleData = circleDoc.data();

            // 2. All circles have a universal 15-member limit
            let maxMembers = 15;

            // 3. Check circle member count limit
            const circleMembersSnapshot = await firestore()
                .collection('circleMembers')
                .where('circleId', '==', circleId)
                .get();

            if (circleMembersSnapshot.size >= maxMembers) {
                throw new Error(`This circle is full (${maxMembers} members max).`);
            }

            // 4. Check user is not already a member or pending
            const existingMembership = await firestore()
                .collection('circleMembers')
                .where('circleId', '==', circleId)
                .where('userId', '==', user.uid)
                .get();

            if (!existingMembership.empty) {
                const existingStatus = existingMembership.docs[0].data().status;
                if (existingStatus === 'pending') {
                    throw new Error('Your request to join this circle is already pending approval.');
                }
                throw new Error('You are already a member of this circle.');
            }

            // 5. Get requester name
            const userDoc = await firestore().collection('users').doc(user.uid).get();
            const requesterName = userDoc.exists ? (userDoc.data()?.name || 'Someone') : 'Someone';

            // 6. Create circleMembers document with PENDING status
            await firestore()
                .collection('circleMembers')
                .add({
                    circleId,
                    userId: user.uid,
                    requestedAt: firestore.FieldValue.serverTimestamp(),
                    role: 'member',
                    status: 'pending',
                    requesterName,
                });

            // NOTE: memberCount is NOT incremented here — it happens on approval

            console.log('Join request sent for circle:', circleId);
            return { circleId, circleName: circleData.name, status: 'pending' };
        } catch (error) {
            console.error('FirebaseService: Error joining circle:', error);
            throw error;
        }
    }

    /**
     * Get all circles the current user belongs to
     * @returns {Array} Array of circle objects with membership info
     */
    static async getUserCircles() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Get all memberships for this user
            const membershipsSnapshot = await firestore()
                .collection('circleMembers')
                .where('userId', '==', user.uid)
                .get();

            if (membershipsSnapshot.empty) return [];

            // Fetch each circle document
            const circles = [];
            for (const memberDoc of membershipsSnapshot.docs) {
                const membership = memberDoc.data();
                const circleDoc = await firestore()
                    .collection('circles')
                    .doc(membership.circleId)
                    .get();

                if (circleDoc.exists) {
                    const circleData = circleDoc.data();
                    // Calculate streak (days since creation)
                    let streak = 0;
                    if (circleData.createdAt) {
                        const created = circleData.createdAt.toDate();
                        const now = new Date();
                        streak = Math.floor((now - created) / (1000 * 60 * 60 * 24));
                    }

                    circles.push({
                        id: circleDoc.id,
                        name: circleData.name,
                        type: circleData.type,
                        members: circleData.memberCount || 1,
                        streak,
                        inviteCode: circleData.inviteCode,
                        role: membership.role,
                        status: membership.status || 'approved', // Legacy members are approved
                        progress: 0, // Placeholder for future progress tracking
                    });
                }
            }

            return circles;
        } catch (error) {
            console.error('FirebaseService: Error getting user circles:', error);
            return [];
        }
    }

    /**
     * Get detailed circle info including members with user data
     * @param {string} circleId - Circle document ID
     * @returns {Object} { circle, members, streak }
     */
    static async getCircleDetails(circleId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // 1. Fetch the circle document
            const circleDoc = await firestore()
                .collection('circles')
                .doc(circleId)
                .get();

            if (!circleDoc.exists) {
                throw new Error('Circle not found');
            }

            const circleData = circleDoc.data();

            // 2. Calculate streak
            let streak = 0;
            if (circleData.createdAt) {
                const created = circleData.createdAt.toDate();
                const now = new Date();
                streak = Math.floor((now - created) / (1000 * 60 * 60 * 24));
            }

            // 3. Fetch all circle members
            const membersSnapshot = await firestore()
                .collection('circleMembers')
                .where('circleId', '==', circleId)
                .get();

            // 4. Fetch user data for each member, separate active from pending
            const members = [];
            const pendingMembers = [];
            for (const memberDoc of membersSnapshot.docs) {
                const memberData = memberDoc.data();
                const memberStatus = memberData.status || 'approved'; // Legacy members are approved

                try {
                    const userDoc = await firestore()
                        .collection('users')
                        .doc(memberData.userId)
                        .get();

                    if (userDoc.exists) {
                        const userData = userDoc.data();
                        const memberObj = {
                            id: memberDoc.id,
                            userId: memberData.userId,
                            name: userData?.name || 'Member',
                            role: memberData.role,
                            status: memberStatus,
                            joinedAt: memberData.joinedAt || memberData.requestedAt,
                        };

                        if (memberStatus === 'pending') {
                            pendingMembers.push(memberObj);
                        } else {
                            members.push(memberObj);
                        }
                    }
                    // If user doc doesn't exist (deleted account), skip this member
                } catch (e) {
                    console.warn('Could not fetch user data for:', memberData.userId);
                }
            }

            return {
                circle: {
                    id: circleDoc.id,
                    name: circleData.name,
                    type: circleData.type,
                    inviteCode: circleData.inviteCode,
                    memberCount: circleData.memberCount || members.length,
                    createdBy: circleData.createdBy,
                    createdAt: circleData.createdAt,
                },
                members,
                pendingMembers,
                streak,
            };
        } catch (error) {
            console.error('FirebaseService: Error getting circle details:', error);
            throw error;
        }
    }

    /**
     * Approve a pending join request
     * @param {string} circleId - Circle document ID
     * @param {string} memberDocId - CircleMembers document ID
     */
    static async approveJoinRequest(circleId, memberDocId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Verify caller is circle creator
            const circleDoc = await firestore().collection('circles').doc(circleId).get();
            if (!circleDoc.exists) throw new Error('Circle not found');
            if (circleDoc.data().createdBy !== user.uid) throw new Error('Only the circle creator can approve requests.');

            // Update member status to approved
            await firestore().collection('circleMembers').doc(memberDocId).update({
                status: 'approved',
                joinedAt: firestore.FieldValue.serverTimestamp(),
            });

            // Increment memberCount
            await firestore().collection('circles').doc(circleId).update({
                memberCount: firestore.FieldValue.increment(1),
            });

            console.log('Approved join request:', memberDocId, 'for circle:', circleId);
        } catch (error) {
            console.error('FirebaseService: Error approving join request:', error);
            throw error;
        }
    }

    /**
     * Decline a pending join request
     * @param {string} circleId - Circle document ID
     * @param {string} memberDocId - CircleMembers document ID
     */
    static async declineJoinRequest(circleId, memberDocId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Verify caller is circle creator
            const circleDoc = await firestore().collection('circles').doc(circleId).get();
            if (!circleDoc.exists) throw new Error('Circle not found');
            if (circleDoc.data().createdBy !== user.uid) throw new Error('Only the circle creator can decline requests.');

            // Delete the pending membership document
            await firestore().collection('circleMembers').doc(memberDocId).delete();

            console.log('Declined join request:', memberDocId, 'for circle:', circleId);
        } catch (error) {
            console.error('FirebaseService: Error declining join request:', error);
            throw error;
        }
    }

    /**
     * Leave a circle (members only — creator cannot leave, must delete)
     * @param {string} circleId - Circle document ID
     */
    static async leaveCircle(circleId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Verify user is NOT the creator
            const circleDoc = await firestore().collection('circles').doc(circleId).get();
            if (!circleDoc.exists) throw new Error('Circle not found');
            if (circleDoc.data().createdBy === user.uid) {
                throw new Error('Circle creator cannot leave. Delete the circle instead.');
            }

            // Find and delete the user's membership
            const membershipSnapshot = await firestore()
                .collection('circleMembers')
                .where('circleId', '==', circleId)
                .where('userId', '==', user.uid)
                .get();

            if (membershipSnapshot.empty) throw new Error('You are not a member of this circle.');

            const memberDoc = membershipSnapshot.docs[0];
            const memberStatus = memberDoc.data().status || 'approved';

            await firestore().collection('circleMembers').doc(memberDoc.id).delete();

            // Only decrement memberCount if the user was an approved member
            if (memberStatus === 'approved') {
                await firestore().collection('circles').doc(circleId).update({
                    memberCount: firestore.FieldValue.increment(-1),
                });
            }

            console.log('Left circle:', circleId);
        } catch (error) {
            console.error('FirebaseService: Error leaving circle:', error);
            throw error;
        }
    }

    /**
     * Delete a circle (creator only)
     * Removes all members, subcollections, and the circle document itself
     * @param {string} circleId - Circle document ID
     */
    static async deleteCircle(circleId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Verify user IS the creator
            const circleDoc = await firestore().collection('circles').doc(circleId).get();
            if (!circleDoc.exists) throw new Error('Circle not found');
            if (circleDoc.data().createdBy !== user.uid) {
                throw new Error('Only the circle creator can delete this circle.');
            }

            // 1. Delete all circleMembers docs
            const membersSnapshot = await firestore()
                .collection('circleMembers')
                .where('circleId', '==', circleId)
                .get();
            const memberBatch = firestore().batch();
            membersSnapshot.docs.forEach(doc => memberBatch.delete(doc.ref));
            await memberBatch.commit();

            // 2. Delete dailyActivity subcollection
            const dailyActivitySnapshot = await firestore()
                .collection('circles')
                .doc(circleId)
                .collection('dailyActivity')
                .get();
            if (!dailyActivitySnapshot.empty) {
                const activityBatch = firestore().batch();
                dailyActivitySnapshot.docs.forEach(doc => activityBatch.delete(doc.ref));
                await activityBatch.commit();
            }

            // 3. Delete the circle document
            await firestore().collection('circles').doc(circleId).delete();

            console.log('Deleted circle:', circleId);
        } catch (error) {
            console.error('FirebaseService: Error deleting circle:', error);
            throw error;
        }
    }

    /**
     * Remove a member from a circle (creator only)
     * @param {string} circleId - Circle document ID
     * @param {string} memberDocId - CircleMembers document ID
     */
    static async removeMember(circleId, memberDocId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Verify caller is circle creator
            const circleDoc = await firestore().collection('circles').doc(circleId).get();
            if (!circleDoc.exists) throw new Error('Circle not found');
            if (circleDoc.data().createdBy !== user.uid) {
                throw new Error('Only the circle creator can remove members.');
            }

            // Get the member doc to check status
            const memberRef = firestore().collection('circleMembers').doc(memberDocId);
            const memberDoc = await memberRef.get();
            if (!memberDoc.exists) throw new Error('Member not found');

            const memberData = memberDoc.data();
            if (memberData.role === 'admin') {
                throw new Error('Cannot remove the circle creator.');
            }

            // Delete the membership document
            await memberRef.delete();

            // Only decrement if member was approved
            if ((memberData.status || 'approved') === 'approved') {
                await firestore().collection('circles').doc(circleId).update({
                    memberCount: firestore.FieldValue.increment(-1),
                });
            }

            // Clean up circleChallenges to keep challenge stats accurate
            try {
                const challengesSnapshot = await firestore()
                    .collection('circleChallenges')
                    .where('circleId', '==', circleId)
                    .get();

                for (const challengeDoc of challengesSnapshot.docs) {
                    const challengeRef = challengeDoc.ref;
                    const participantRef = challengeRef.collection('participants').doc(memberData.userId);
                    const participantDoc = await participantRef.get();

                    if (participantDoc.exists) {
                        await participantRef.delete();
                        
                        // Recalculate joinedCount
                        const remainingParticipants = await challengeRef.collection('participants').get();
                        
                        // Get actual circleMembers count for this circle
                        const remainingMembers = await firestore()
                            .collection('circleMembers')
                            .where('circleId', '==', circleId)
                            .get();
                            
                        await challengeRef.update({
                            totalMembers: remainingMembers.size,
                            joinedCount: remainingParticipants.size,
                        });
                    }
                }
            } catch (e) {
                console.warn('Could not clean up challenge participation during member removal:', e);
            }

            console.log('Removed member:', memberDocId, 'from circle:', circleId);
        } catch (error) {
            console.error('FirebaseService: Error removing member:', error);
            throw error;
        }
    }

    /**
     * Save the user's FCM push token to Firestore for Cloud Functions notifications
     * @param {string} token - Expo push token or FCM token
     */
    /**
     * Push tokens live in users/{uid}/private/push (owner-only; Cloud Functions
     * read them with admin access). The user root document is readable by every
     * signed-in user, so tokens must not be stored there.
     */
    static _pushTokenRef(uid) {
        return firestore().collection('users').doc(uid).collection('private').doc('push');
    }

    static async saveFCMToken(token) {
        try {
            const user = auth().currentUser;
            if (!user || !token) return false;
            await this._pushTokenRef(user.uid).set({
                fcmTokens: firestore.FieldValue.arrayUnion(token),
                updatedAt: firestore.FieldValue.serverTimestamp(),
            }, { merge: true });
            // Remove tokens older app versions stored on the public root document
            await firestore().collection('users').doc(user.uid).update({
                fcmToken: firestore.FieldValue.delete(),
                fcmTokens: firestore.FieldValue.delete(),
            }).catch(() => {});
            console.log('FCM token saved for user:', user.uid);
            return true;
        } catch (error) {
            console.error('FirebaseService: Error saving FCM token:', error);
            return false;
        }
    }

    /** Remove this device's token from the user (call before signing out). */
    static async removeFCMToken(token) {
        try {
            const user = auth().currentUser;
            if (!user || !token) return false;
            await this._pushTokenRef(user.uid).set({
                fcmTokens: firestore.FieldValue.arrayRemove(token),
                updatedAt: firestore.FieldValue.serverTimestamp(),
            }, { merge: true });
            return true;
        } catch (error) {
            console.error('FirebaseService: Error removing FCM token:', error);
            return false;
        }
    }

    /**
     * Get today's date as YYYY-MM-DD string
     */
    static getTodayDateString() {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }

    /**
     * Update the current user's daily activity for a circle
     * Writes to circles/{circleId}/dailyActivity/{date}_{userId}
     * @param {string} circleId - Circle document ID
     * @param {string} activity - Activity key (prayers, quran, dhikr, journaling)
     * @param {boolean} completed - Whether the activity was completed
     */
    static async updateCircleDailyActivity(circleId, activity, completed) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const today = FirebaseService.getTodayDateString();
            const docId = `${today}_${user.uid}`;

            // Get user's display name
            const userDoc = await firestore().collection('users').doc(user.uid).get();
            const userName = userDoc.exists ? (userDoc.data()?.name || 'Unknown') : 'Unknown';

            await firestore()
                .collection('circles')
                .doc(circleId)
                .collection('dailyActivity')
                .doc(docId)
                .set({
                    date: today,
                    userId: user.uid,
                    userName,
                    [activity]: completed,
                    updatedAt: firestore.FieldValue.serverTimestamp(),
                }, { merge: true });
        } catch (error) {
            console.error('FirebaseService: Error updating circle daily activity:', error);
            // Don't throw - this is a secondary write, shouldn't block the main activity toggle
        }
    }

    /**
     * Get activity stats for all members of a circle
     * Reads each member's activityProgress from their user document
     * @param {string} circleId - Circle document ID
     * @returns {Object} { prayers: { count, members }, quran: { count, members }, dhikr: { count, members }, journaling: { count, members } }
     */
    static async getCircleMemberActivityStats(circleId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Fetch all circle members
            const membersSnapshot = await firestore()
                .collection('circleMembers')
                .where('circleId', '==', circleId)
                .get();

            const stats = {
                prayers: { count: 0, members: [] },
                quran: { count: 0, members: [] },
                dhikr: { count: 0, members: [] },
                journaling: { count: 0, members: [] },
            };

            // Fetch user data + activityProgress for each member
            for (const memberDoc of membersSnapshot.docs) {
                const memberData = memberDoc.data();
                if (memberData.status === 'pending') continue;
                try {
                    const userDoc = await firestore()
                        .collection('users')
                        .doc(memberData.userId)
                        .get();

                    if (userDoc.exists) {
                        const userData = userDoc.data();
                        const name = userData?.name || 'Unknown';
                        
                        const todayStr = this.getLocalDateKey();
                        // If user hasn't opened app today, their stats are stale
                        const isStale = userData?.lastActivityResetDate !== todayStr;
                        const progress = isStale ? {} : (userData?.activityProgress || {});
                        const dailyProgress = isStale ? {} : (userData?.dailyProgress || {});

                        if (progress.prayers || dailyProgress.prayersPercentage >= 100) {
                            stats.prayers.count++;
                            stats.prayers.members.push({ name, userId: memberData.userId });
                        }
                        if (progress.quran || dailyProgress.quranPercentage >= 100) {
                            stats.quran.count++;
                            stats.quran.members.push({ name, userId: memberData.userId });
                        }
                        if (progress.dhikr || dailyProgress.dhikrPercentage >= 100) {
                            stats.dhikr.count++;
                            stats.dhikr.members.push({ name, userId: memberData.userId });
                        }
                        if (progress.journaling || dailyProgress.journalPercentage >= 100) {
                            stats.journaling.count++;
                            stats.journaling.members.push({ name, userId: memberData.userId });
                        }
                    }
                } catch (e) {
                    console.warn('Could not fetch activity progress for:', memberData.userId);
                }
            }

            return stats;
        } catch (error) {
            console.error('FirebaseService: Error getting circle member activity stats:', error);
            return {
                prayers: { count: 0, members: [] },
                quran: { count: 0, members: [] },
                dhikr: { count: 0, members: [] },
                journaling: { count: 0, members: [] },
            };
        }
    }

    /**
     * Get averaged ring percentages across all members of a circle
     * Reads each member's dailyProgress from their user document
     * @param {string} circleId - Circle document ID
     * @returns {Object} { prayers, quran, dhikr, journal, overall } — averaged percentages
     */
    static async getCircleMemberRingAverages(circleId) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            // Fetch all circle members
            const membersSnapshot = await firestore()
                .collection('circleMembers')
                .where('circleId', '==', circleId)
                .get();

            let totalPrayers = 0, totalQuran = 0, totalDhikr = 0, totalJournal = 0;
            let memberCount = 0;

            for (const memberDoc of membersSnapshot.docs) {
                const memberData = memberDoc.data();
                if (memberData.status === 'pending') continue;
                try {
                    const userDoc = await firestore()
                        .collection('users')
                        .doc(memberData.userId)
                        .get();

                    if (userDoc.exists) {
                        const userData = userDoc.data();
                        const todayStr = this.getLocalDateKey();
                        
                        // Check if the user has opened the app today
                        const isStale = userData?.lastActivityResetDate !== todayStr;
                        const rawDp = userData?.dailyProgress || {};
                        
                        let dp = {};
                        if (!isStale) {
                            // strictly verify dailyProgress was actually updated today
                            const lastUpdated = rawDp.lastUpdated;
                            let isDpFresh = false;
                            if (lastUpdated) {
                                const dpDate = lastUpdated.toDate ? lastUpdated.toDate() : new Date(lastUpdated);
                                if (this.getLocalDateKey(dpDate) === todayStr) {
                                    isDpFresh = true;
                                }
                            }
                            if (isDpFresh) {
                                dp = rawDp;
                            }
                        }

                        totalPrayers += dp.prayersPercentage || 0;
                        totalQuran += dp.quranPercentage || 0;
                        totalDhikr += dp.dhikrPercentage || 0;
                        totalJournal += dp.journalPercentage || 0;
                        memberCount++;
                    }
                } catch (e) {
                    console.warn('Could not fetch ring percentages for:', memberData.userId);
                }
            }

            if (memberCount === 0) {
                return { prayers: 0, quran: 0, dhikr: 0, journal: 0, overall: 0 };
            }

            const prayers = Math.round(totalPrayers / memberCount);
            const quran = Math.round(totalQuran / memberCount);
            const dhikr = Math.round(totalDhikr / memberCount);
            const journal = Math.round(totalJournal / memberCount);
            const overall = Math.round((prayers + quran + dhikr + journal) / 4);

            return { prayers, quran, dhikr, journal, overall };
        } catch (error) {
            console.error('FirebaseService: Error getting circle member ring averages:', error);
            return { prayers: 0, quran: 0, dhikr: 0, journal: 0, overall: 0 };
        }
    }

    // ==================== CIRCLE CHALLENGE TRACKING ====================

    /**
     * Initialize or get a circle challenge document
     * Creates circleChallenges/{circleId}_{challengeIndex} if it doesn't exist
     * @param {string} circleId - Circle document ID
     * @param {number} challengeIndex - 0-based index into challenges.json
     * @param {number} totalMembers - Total members in the circle
     * @returns {Object} Challenge document data
     */
    /**
     * Daily Ramadan Challenge: who among `memberIds` has completed day `key` ("1448-05"),
     * live. ramadanChallenges/{key}/completions/{uid} is written by each user for
     * themselves, so one tick counts in every Circle they're in.
     * @returns {() => void} unsubscribe
     */
    static listenToRamadanChallenge(key, memberIds, onChange, onError = () => { }) {
        const ids = [...new Set((memberIds || []).filter(Boolean))].slice(0, 30); // 'in' takes up to 30
        if (!key || !ids.length) {
            onChange(new Set());
            return () => { };
        }
        return firestore()
            .collection('ramadanChallenges').doc(key)
            .collection('completions')
            .where(documentId(), 'in', ids)
            .onSnapshot(
                (snap) => onChange(new Set(snap.docs.map((d) => d.id))),
                (error) => {
                    console.warn('FirebaseService: Ramadan challenge listener failed', error?.message);
                    onError(error);
                },
            );
    }

    /** Mark today's Ramadan challenge done (or undo it) for the signed-in user. */
    static async setRamadanChallengeDone(key, done) {
        const user = auth().currentUser;
        if (!user) throw new Error('No authenticated user');
        const ref = firestore().collection('ramadanChallenges').doc(key).collection('completions').doc(user.uid);
        if (done) {
            await ref.set({ userId: user.uid, completedAt: firestore.FieldValue.serverTimestamp() });
        } else {
            await ref.delete();
        }
    }

    static async initOrGetCircleChallenge(circleId, challengeIndex, totalMembers) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const docId = `${circleId}_${challengeIndex}`;
            const docRef = firestore().collection('circleChallenges').doc(docId);
            const doc = await docRef.get({ source: 'server' });

            if (doc.exists) {
                const data = doc.data();
                if (data) {
                    // Recount actual participants to ensure joinedCount is accurate (force server to avoid stale cache)
                    const participantsSnap = await docRef.collection('participants').get({ source: 'server' });
                    const actualJoinedCount = participantsSnap.size;

                    // Update totalMembers and joinedCount if they changed
                    const updates = {};
                    if (data.totalMembers !== totalMembers) updates.totalMembers = totalMembers;
                    if (data.joinedCount !== actualJoinedCount) updates.joinedCount = actualJoinedCount;

                    if (Object.keys(updates).length > 0) {
                        await docRef.update(updates);
                    }

                    return { id: doc.id, ...data, totalMembers, joinedCount: actualJoinedCount };
                }
            }

            // Calculate start/end dates based on circle creation + challenge week offset
            const circleDoc = await firestore().collection('circles').doc(circleId).get();
            let startDate = new Date();
            if (circleDoc.exists && circleDoc.data().createdAt) {
                const created = circleDoc.data().createdAt.toDate();
                startDate = new Date(created.getTime() + challengeIndex * 7 * 24 * 60 * 60 * 1000);
            }
            const endDate = new Date(startDate.getTime() + 7 * 24 * 60 * 60 * 1000);

            const challengeData = {
                circleId,
                challengeIndex,
                joinedCount: 0,
                totalMembers,
                startDate: firestore.Timestamp.fromDate(startDate),
                endDate: firestore.Timestamp.fromDate(endDate),
                createdAt: firestore.FieldValue.serverTimestamp(),
            };

            await docRef.set(challengeData);
            console.log('✅ Circle challenge doc created:', docId);
            return { id: docId, ...challengeData };
        } catch (error) {
            console.error('FirebaseService: Error initializing circle challenge:', error);
            throw error;
        }
    }

    /**
     * Join a weekly challenge
     * Writes directly without checking cache (to avoid stale persistence issues)
     * Uses waitForPendingWrites() to ensure server sync
     * @param {string} circleId - Circle document ID
     * @param {number} challengeIndex - 0-based index into challenges.json
     */
    static async joinWeeklyChallenge(circleId, challengeIndex) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const docId = `${circleId}_${challengeIndex}`;
            const challengeRef = firestore().collection('circleChallenges').doc(docId);
            const participantRef = challengeRef.collection('participants').doc(user.uid);

            // Ensure challenge doc exists (set with merge is safe for existing docs)
            await challengeRef.set({
                circleId,
                challengeIndex,
            }, { merge: true });

            // Write participant entry (set overwrites any stale cached data)
            await participantRef.set({
                joinedAt: firestore.FieldValue.serverTimestamp(),
            });

            // Wait for all pending writes to reach the server
            await firestore().waitForPendingWrites();

            // Count actual participants from server and update joinedCount
            const snap = await challengeRef
                .collection('participants')
                .get({ source: 'server' });
            const actualCount = snap.size;

            await challengeRef.set({
                joinedCount: actualCount,
            }, { merge: true });

            console.log('✅ Joined weekly challenge:', docId, '| Participants:', actualCount);
        } catch (error) {
            console.error('FirebaseService: Error joining weekly challenge:', error);
            throw error;
        }
    }

    /**
     * Get all participant user IDs for a circle challenge
     * @param {string} circleId - Circle document ID
     * @param {number} challengeIndex - 0-based index into challenges.json
     * @returns {Array<string>} Array of user IDs who joined
     */
    static async getChallengeParticipants(circleId, challengeIndex) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            const docId = `${circleId}_${challengeIndex}`;
            const participantsSnapshot = await firestore()
                .collection('circleChallenges')
                .doc(docId)
                .collection('participants')
                .get({ source: 'server' });

            return participantsSnapshot.docs.map(doc => doc.id);
        } catch (error) {
            console.error('FirebaseService: Error getting challenge participants:', error);
            return [];
        }
    }

    /**
     * Send a nudge (preset message) to the circle
     * @param {string} circleId - Circle document ID
     * @param {string} message - The preset message text
     * @param {string} senderName - The sender's name
     */
    static async sendCircleNudge(circleId, message, senderName) {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');

            await firestore()
                .collection('circles')
                .doc(circleId)
                .collection('nudges')
                .add({
                    senderId: user.uid,
                    senderName,
                    message,
                    timestamp: firestore.FieldValue.serverTimestamp(),
                });
            console.log('✅ Sent nudge to circle:', circleId);
        } catch (error) {
            console.error('FirebaseService: Error sending circle nudge:', error);
            throw error;
        }
    }

    /**
     * Listen to recent nudges for a circle
     * @param {string} circleId - Circle document ID
     * @param {Function} callback - Callback function receiving nudges array
     * @returns {Function} Unsubscribe function
     */
    static listenToCircleNudges(circleId, callback) {
        return firestore()
            .collection('circles')
            .doc(circleId)
            .collection('nudges')
            .orderBy('timestamp', 'desc')
            .limit(50)
            .onSnapshot(
                (snapshot) => {
                    if (snapshot) {
                        const startOfToday = new Date();
                        startOfToday.setHours(0, 0, 0, 0);

                        const nudges = snapshot.docs
                            .map(doc => ({
                                id: doc.id,
                                ...doc.data()
                            }))
                            .filter(nudge => {
                                // Optimistically show local writes that don't have a timestamp yet
                                if (!nudge.timestamp) return true;
                                
                                const nudgeTime = nudge.timestamp.toDate 
                                    ? nudge.timestamp.toDate() 
                                    : new Date(nudge.timestamp);
                                    
                                return nudgeTime >= startOfToday;
                            });
                        callback(nudges);
                    }
                },
                (error) => {
                    console.error('Error listening to circle nudges:', error);
                }
            );
    }

    // ==================== ACCOUNT DELETION ====================

    /**
     * Helper: delete all documents in a subcollection of a user document
     * @param {string} userId - User ID
     * @param {string} subcollectionName - Name of the subcollection under users/{userId}
     */
    static async _deleteUserSubcollection(userId, subcollectionName) {
        try {
            const snapshot = await firestore()
                .collection('users')
                .doc(userId)
                .collection(subcollectionName)
                .get();

            const batch = firestore().batch();
            snapshot.docs.forEach(doc => batch.delete(doc.ref));
            if (snapshot.docs.length > 0) {
                await batch.commit();
                console.log(`🗑️ Deleted ${snapshot.docs.length} docs from users/${userId}/${subcollectionName}`);
            }
        } catch (error) {
            console.warn(`Could not delete subcollection ${subcollectionName}:`, error.message);
        }
    }

    /**
     * Remove a user from all circles they belong to, updating circle data properly:
     * - Remove circleMembers documents for the user
     * - Decrement memberCount on circle documents
     * - Remove user from circleChallenges participants and update counts
     * - Remove user's dailyActivity entries from circles
     * @param {string} userId - User ID being deleted
     * @returns {Array} Array of circleIds the user was removed from
     */
    static async _removeUserFromAllCircles(userId) {
        const removedFromCircleIds = [];

        try {
            // 1. Find all circleMembers documents for this user
            const membershipsSnapshot = await firestore()
                .collection('circleMembers')
                .where('userId', '==', userId)
                .get();

            if (membershipsSnapshot.empty) {
                console.log('👤 User is not in any circles');
                return removedFromCircleIds;
            }

            for (const memberDoc of membershipsSnapshot.docs) {
                const memberData = memberDoc.data();
                const circleId = memberData.circleId;

                try {
                    // 2. Delete the circleMembers document
                    await firestore().collection('circleMembers').doc(memberDoc.id).delete();
                    await firestore().waitForPendingWrites();
                    console.log(`🗑️ Deleted circleMembers doc ${memberDoc.id} for circle: ${circleId}`);

                    // 3. Update memberCount on the circle document using actual recount
                    const circleRef = firestore().collection('circles').doc(circleId);
                    const circleDoc = await circleRef.get();

                    if (circleDoc.exists) {
                        // Recount actual members from server
                        const actualMembersSnap = await firestore()
                            .collection('circleMembers')
                            .where('circleId', '==', circleId)
                            .get({ source: 'server' });
                        const actualCount = actualMembersSnap.size;
                        await circleRef.update({ memberCount: actualCount });
                        console.log(`📉 Circle ${circleId} memberCount updated to: ${actualCount}`);
                    }

                    // 4. Remove user from dailyActivity subcollection of this circle
                    try {
                        const dailyActivitySnapshot = await firestore()
                            .collection('circles')
                            .doc(circleId)
                            .collection('dailyActivity')
                            .get();

                        const activityBatch = firestore().batch();
                        let activityDeleteCount = 0;
                        dailyActivitySnapshot.docs.forEach(doc => {
                            // dailyActivity docs are named {date}_{userId}
                            if (doc.id.endsWith(`_${userId}`)) {
                                activityBatch.delete(doc.ref);
                                activityDeleteCount++;
                            }
                        });
                        if (activityDeleteCount > 0) {
                            await activityBatch.commit();
                            console.log(`🗑️ Deleted ${activityDeleteCount} dailyActivity entries for user in circle ${circleId}`);
                        }
                    } catch (e) {
                        console.warn('Could not clean dailyActivity for circle:', circleId, e.message);
                    }

                    // 5. Handle circleChallenges: find all challenge docs for this circle
                    try {
                        const challengesSnapshot = await firestore()
                            .collection('circleChallenges')
                            .where('circleId', '==', circleId)
                            .get();

                        for (const challengeDoc of challengesSnapshot.docs) {
                            const challengeData = challengeDoc.data();
                            const challengeRef = challengeDoc.ref;

                            // Check if this user is a participant in this challenge
                            const participantRef = challengeRef.collection('participants').doc(userId);
                            const participantDoc = await participantRef.get({ source: 'server' });

                            let userJoinedThisChallenge = false;

                            if (participantDoc.exists) {
                                // User joined this challenge - remove participant doc
                                await participantRef.delete();
                                await firestore().waitForPendingWrites();
                                userJoinedThisChallenge = true;
                                console.log(`🗑️ Deleted participant doc: ${challengeDoc.id}/participants/${userId}`);
                            }

                            // Now recount actual participants from server to get accurate count
                            const remainingParticipants = await challengeRef.collection('participants').get({ source: 'server' });
                            const actualRemainingCount = remainingParticipants.size;

                            // Get actual circleMembers count for this circle (after our deletion)
                            const remainingMembers = await firestore()
                                .collection('circleMembers')
                                .where('circleId', '==', circleId)
                                .get({ source: 'server' });
                            const actualMemberCount = remainingMembers.size;

                            // Set absolute counts instead of decrementing to avoid drift
                            await challengeRef.update({
                                totalMembers: actualMemberCount,
                                joinedCount: actualRemainingCount,
                            });
                            console.log(`📉 Updated circleChallenges ${challengeDoc.id}: totalMembers -> ${actualMemberCount}, joinedCount -> ${actualRemainingCount}`);
                        }
                    } catch (e) {
                        console.warn('Could not clean circleChallenges for circle:', circleId, e.message);
                    }

                    removedFromCircleIds.push(circleId);
                } catch (e) {
                    console.warn('Error removing user from circle:', circleId, e.message);
                }
            }

            console.log(`✅ User removed from ${removedFromCircleIds.length} circle(s)`);
            return removedFromCircleIds;
        } catch (error) {
            console.error('FirebaseService: Error removing user from circles:', error);
            return removedFromCircleIds;
        }
    }

    /**
     * Fully delete a user's account and all associated data:
     * 1. Remove user from all circles (with proper cleanup)
     * 2. Delete all user subcollections
     * 3. Delete the user root document
     * 4. Delete Firebase Auth account
     */
    static async deleteAccountAndCleanup() {
        try {
            const user = auth().currentUser;
            if (!user) throw new Error('No authenticated user');
            const userId = user.uid;

            console.log('🚨 Starting account deletion for user:', userId);

            // Step 1: Remove user from all circles (updates circle data, challenges, etc.)
            await FirebaseService._removeUserFromAllCircles(userId);

            // Step 2: Delete all user subcollections
            const subcollections = [
                'onboarding-info',
                'journals',
                'daily-journals',
                'daily-quran',
                'daily-prayers',
                'daily-dhikr',
                'donations',
                'organizations',
                'saved-duas',
                'private',
            ];

            for (const sub of subcollections) {
                await FirebaseService._deleteUserSubcollection(userId, sub);
            }

            // Step 3: Delete the user root document from Firestore
            await firestore().collection('users').doc(userId).delete();
            console.log('🗑️ Deleted user root document');

            // Step 4: Delete Firebase Auth account
            await user.delete();
            console.log('✅ Firebase Auth account deleted');

            return { success: true };
        } catch (error) {
            console.error('FirebaseService: Error deleting account:', error);
            throw error;
        }
    }

}

export default FirebaseService;
