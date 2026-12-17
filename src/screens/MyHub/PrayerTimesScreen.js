import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    SafeAreaView,
    ScrollView,
    FlatList,
    ActivityIndicator,
    Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import HomeGradient from '../../components/HomeGradient';
import { colors, spacing, typography, borderRadius } from '../../theme';
import PrayerTimeService from '../../services/PrayerTimeService';
import FirebaseService from '../../services/FirebaseService';
import StorageService from '../../services/StorageService';
import * as Location from 'expo-location';

// Day picker: from a month back to a year ahead (local calendar days).
const FIRST_DAY_OFFSET = -30;
const LAST_DAY_OFFSET = 365;
const DAY_CHIP_WIDTH = 56;
const DAY_CHIP_GAP = 8;
const DAY_CHIP_STRIDE = DAY_CHIP_WIDTH + DAY_CHIP_GAP;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Local noon `offset` days from `base` (noon avoids DST-edge surprises). */
const dayAtOffset = (base, offset) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset, 12, 0, 0);
const daysBetween = (from, to) => Math.round((dayAtOffset(to, 0) - dayAtOffset(from, 0)) / 86400000);

const PrayerTimesScreen = ({ navigation }) => {
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [prayerData, setPrayerData] = useState(null);
    const [location, setLocation] = useState(null);
    const [customAlarms, setCustomAlarms] = useState([]);
    const [notificationStates, setNotificationStates] = useState({});
    const [currentTime, setCurrentTime] = useState(new Date());
    const [selectedDate, setSelectedDate] = useState(new Date());
    // null = use the saved setting / regional default (resolved by PrayerTimeService)
    const [selectedSchool, setSelectedSchool] = useState(null);
    const schoolLoadedRef = React.useRef(false);
    const didFocusRef = React.useRef(false);
    const loadSeqRef = React.useRef(0); // only the latest load may update the screen
    const dayStripRef = React.useRef(null);

    // Which calendar day is on screen, relative to today
    const dayOffset = daysBetween(currentTime, selectedDate);
    const isViewingToday = dayOffset === 0;
    const dayStripBase = React.useMemo(() => dayAtOffset(new Date(), 0), []);
    const dayStripItems = React.useMemo(() => {
        const items = [];
        for (let o = FIRST_DAY_OFFSET; o <= LAST_DAY_OFFSET; o++) items.push(dayAtOffset(dayStripBase, o));
        return items;
    }, [dayStripBase]);
    const selectedStripIndex = Math.min(
        dayStripItems.length - 1,
        Math.max(0, daysBetween(dayStripBase, selectedDate) - FIRST_DAY_OFFSET),
    );

    const selectDay = (date) => {
        const offset = daysBetween(dayStripBase, date);
        if (offset < FIRST_DAY_OFFSET || offset > LAST_DAY_OFFSET) return;
        setSelectedDate(dayAtOffset(dayStripBase, offset));
    };
    const shiftDay = (delta) => selectDay(dayAtOffset(selectedDate, delta));
    const goToToday = () => selectDay(new Date());

    // Keep the selected day visible in the strip
    useEffect(() => {
        dayStripRef.current?.scrollToIndex({ index: selectedStripIndex, animated: true, viewPosition: 0.5 });
    }, [selectedStripIndex]);

    const relativeDayLabel = () => {
        if (dayOffset === 0) return 'Today';
        if (dayOffset === 1) return 'Tomorrow';
        if (dayOffset === -1) return 'Yesterday';
        return `${WEEKDAYS[selectedDate.getDay()]}, ${selectedDate.getDate()} ${MONTHS_SHORT[selectedDate.getMonth()]}`;
    };

    const getLocationForPrayerTimes = async () => {
        if (location?.latitude && location?.longitude) {
            return location;
        }

        const savedLocation = await StorageService.getLocation();
        if (savedLocation?.latitude && savedLocation?.longitude) {
            setLocation(savedLocation);
            return savedLocation;
        }

        return null;
    };

    const loadCachedPrayerData = async (savedLocation) => {
        try {
            const fullData = await StorageService.getFullTimings();
            if (!fullData || !fullData.timings) {
                return false;
            }

            const cachedSummary = savedLocation
                ? await StorageService.getPrayerTimes(savedLocation.latitude, savedLocation.longitude)
                : null;

            const mergedData = {
                city: cachedSummary?.city || 'Your Location',
                country: cachedSummary?.country || '',
                hijriDate: cachedSummary?.hijriDate || '',
                gregorianDate: cachedSummary?.gregorianDate || '',
                timings: fullData.timings,
                timezone: fullData.timezone || 'UTC',
                instants: fullData.instants || null,
                nextFajrAt: fullData.nextFajrAt || null,
                previousIshaAt: fullData.previousIshaAt || null,
                nextPrayer: cachedSummary?.nextPrayer || '',
                nextPrayerTime: cachedSummary?.nextPrayerTime || '',
                maghribTime: fullData.timings?.Maghrib || '',
                isLondonApi: false,
            };

            setPrayerData(mergedData);

            const initialStates = {};
            Object.keys(fullData.timings).forEach(prayer => {
                if (prayer !== 'Sunrise') {
                    initialStates[prayer] = true;
                }
            });
            setNotificationStates(initialStates);

            return true;
        } catch (error) {
            console.error('Error loading cached prayer data:', error);
            return false;
        }
    };

    const refreshPrayerTimesInBackground = async () => {
        if (!prayerData) {
            return;
        }
        await loadPrayerTimes(selectedDate, selectedSchool, { background: true });
    };

    useEffect(() => {
        // Load school preference and prayer times only once on mount
        const initializeScreen = async () => {
            try {
                const school = await StorageService.getSchoolPreference();
                setSelectedSchool(school);
                schoolLoadedRef.current = true;

                const savedLocation = await StorageService.getLocation();
                if (savedLocation?.latitude && savedLocation?.longitude) {
                    setLocation(savedLocation);
                }

                const cacheLoaded = await loadCachedPrayerData(savedLocation);
                if (!cacheLoaded) {
                    await loadPrayerTimes(new Date(), school);
                } else {
                    setLoading(false);
                    refreshPrayerTimesInBackground();
                }
            } catch (error) {
                console.error('Error initializing screen:', error);
                schoolLoadedRef.current = true;
                const school = await StorageService.getSchoolPreference();
                await loadPrayerTimes(new Date(), school);
            }
        };

        initializeScreen();
    }, []);

    useEffect(() => {
        // Only reload prayer times when selected date changes (not on mount/school change)
        if (schoolLoadedRef.current && selectedDate) {
            loadPrayerTimes(selectedDate, null, { background: true, alertOnError: true });
        }
    }, [selectedDate]);

    useEffect(() => {
        const unsubscribe = navigation.addListener('focus', () => {
            if (!didFocusRef.current) {
                didFocusRef.current = true;
                return;
            }
            refreshPrayerTimesInBackground();
        });

        return unsubscribe;
    }, [navigation, selectedDate, selectedSchool]);

    // Update current time every second for countdown
    useEffect(() => {
        const timer = setInterval(() => {
            setCurrentTime(new Date());
        }, 1000);

        return () => clearInterval(timer);
    }, []);

    const loadPrayerTimes = async (date = new Date(), schoolOverride = null, options = {}) => {
        const isBackground = options.background === true;
        const seq = ++loadSeqRef.current;
        const isLatest = () => seq === loadSeqRef.current;
        if (isBackground && prayerData) {
            setRefreshing(true);
        } else {
            setLoading(true);
        }

        try {
            console.log('🕌 Starting to load prayer times for date:', date.toDateString());

            const savedLocation = await getLocationForPrayerTimes();
            let lat = savedLocation?.latitude;
            let lng = savedLocation?.longitude;

            // Get location if not already available
            if (!lat || !lng) {
                console.log('Requesting location permission...');
                const { status } = await Location.requestForegroundPermissionsAsync();
                console.log('Location permission status:', status);

                if (status !== 'granted') {
                    Alert.alert(
                        'Permission Denied',
                        'Location permission is required to fetch prayer times for your area.',
                        [
                            { text: 'OK', onPress: () => navigation.goBack() }
                        ]
                    );
                    if (isBackground) {
                        setRefreshing(false);
                    } else {
                        setLoading(false);
                    }
                    return;
                }

                console.log('Getting current location...');
                const currentLocation = await Location.getCurrentPositionAsync({
                    accuracy: Location.Accuracy.Balanced,
                });
                lat = currentLocation.coords.latitude;
                lng = currentLocation.coords.longitude;
                console.log('Location obtained:', { lat, lng });
                const updatedLocation = { latitude: lat, longitude: lng };
                setLocation(updatedLocation);
                await StorageService.saveLocation(lat, lng);
            }

            // Fetch prayer times for specific date
            console.log('Fetching prayer times from API...');
            // School is resolved from saved settings inside the service, so a stale
            // React state value can never put the wrong Asr on screen or in the cache.
            const data = await PrayerTimeService.getCompletePrayerData(lat, lng, date);
            console.log('Prayer data received:', data);

            if (!data) {
                throw new Error('Failed to fetch prayer times from API');
            }
            // The user moved to another day while this one was loading
            if (!isLatest()) return;

            setPrayerData(data);

            // Initialize notification states (all enabled by default)
            if (data.timings) {
                const initialStates = {};
                Object.keys(data.timings).forEach(prayer => {
                    if (prayer !== 'Sunrise') {
                        initialStates[prayer] = true;
                    }
                });
                setNotificationStates(initialStates);
                console.log('✅ Prayer times loaded successfully!');
            }

        } catch (error) {
            console.error('❌ Error loading prayer times:', error);
            console.error('❌ Error details:', error.message);
            if ((!isBackground || options.alertOnError) && isLatest()) {
                Alert.alert(
                    'Error Loading Prayer Times',
                    `Unable to fetch prayer times. Please check your internet connection and try again.\n\nError: ${error.message}`,
                    [
                        { text: 'Retry', onPress: () => loadPrayerTimes(selectedDate) },
                        { text: 'Go Back', onPress: () => navigation.goBack() }
                    ]
                );
            }
        } finally {
            if (isBackground) {
                setRefreshing(false);
            } else {
                setLoading(false);
            }
        }
    };

    const handleSettings = () => {
        // Navigate to prayer settings screen
        Alert.alert('Settings', 'Prayer settings coming soon!');
    };

    const handleSchoolChange = async (school) => {
        setSelectedSchool(school);
        await StorageService.saveSchoolPreference(school);
        await PrayerTimeService.applySettingsChange(); // recalc + reschedule notifications
        console.log('🕌 School preference changed to:', school === 0 ? 'Standard' : 'Hanafi');
    };

    const toggleNotification = (prayerName) => {
        setNotificationStates(prev => ({
            ...prev,
            [prayerName]: !prev[prayerName]
        }));
    };

    const handleAddAlarm = () => {
        Alert.alert('Add Alarm', 'Custom alarm feature coming soon!');
    };

    const getNextPrayerInfo = () => {
        if (!prayerData || !prayerData.timings || !prayerData.timezone) return null;

        try {
            // Exact instants → correct across DST changes and Isha after midnight.
            // Sunrise counts as "next" between Fajr and Dhuhr.
            const now = currentTime;
            const { next } = PrayerTimeService.getStatusForData(prayerData, now, { includeSunrise: true });
            if (!next) {
                return { name: 'Fajr', time: prayerData.timings.Fajr, countdown: 'tomorrow' };
            }

            const diffSeconds = Math.max(0, Math.floor((next.at.getTime() - now.getTime()) / 1000));
            const hoursLeft = Math.floor(diffSeconds / 3600);
            const minutesLeft = Math.floor((diffSeconds % 3600) / 60);
            const secondsLeft = diffSeconds % 60;

            // Format countdown like "starts in 14m 18s" or "starts in 2h 14m 18s"
            let countdownText = 'starts in ';
            if (hoursLeft > 0) {
                countdownText += `${hoursLeft}h `;
            }
            if (minutesLeft > 0 || hoursLeft > 0) {
                countdownText += `${minutesLeft}m `;
            }
            countdownText += `${secondsLeft}s`;

            return {
                name: next.name,
                time: PrayerTimeService.formatHHMM(next.at, prayerData.timezone),
                countdown: countdownText,
            };
        } catch (error) {
            console.error('Error getting next prayer info:', error);
            return { name: 'Fajr', time: prayerData.timings.Fajr, countdown: 'tomorrow' };
        }
    };

    const [completedPrayers, setCompletedPrayers] = useState({
        Fajr: false,
        Dhuhr: false,
        Asr: false,
        Maghrib: false,
        Isha: false
    });

    const [prayersSelected, setPrayersSelected] = useState(true);

    // Load prayer completion and preferences from Firebase on mount
    useEffect(() => {
        const loadPrayerCompletion = async () => {
            try {
                const completion = await FirebaseService.getPrayerCompletion();
                setCompletedPrayers(completion);
                console.log('📿 Loaded prayer completion:', completion);
            } catch (error) {
                console.error('Error loading prayer completion:', error);
            }
        };

        const loadPreferences = async () => {
            try {
                const info = await FirebaseService.getOnboardingInfo();
                if (info && info.selectedActivities) {
                    setPrayersSelected(info.selectedActivities.prayers ?? true);
                }
            } catch (error) {
                console.error('Error loading preferences:', error);
            }
        };

        loadPrayerCompletion();
        loadPreferences();

        // Listen to real-time updates
        const unsubscribe = FirebaseService.listenToPrayerCompletion(
            (completion) => {
                setCompletedPrayers(completion);
                console.log('📿 Prayer completion updated:', completion);
            },
            (error) => {
                console.error('Error listening to prayer completion:', error);
            }
        );

        return () => unsubscribe();
    }, []);

    const togglePrayerCompletion = async (prayerName) => {
        if (!completedPrayers) {
            console.error('completedPrayers is undefined');
            return;
        }

        const newCompletion = {
            ...completedPrayers,
            [prayerName]: !(completedPrayers[prayerName] ?? false)
        };

        setCompletedPrayers(newCompletion);

        try {
            await FirebaseService.savePrayerCompletion(newCompletion);
            console.log('Prayer completion saved:', prayerName, newCompletion[prayerName]);
        } catch (error) {
            console.error('Error saving prayer completion:', error);
            // Revert on error
            setCompletedPrayers(completedPrayers);
        }
    };

    const renderPrayerRow = (prayerName, displayName) => {
        if (!prayerData || !prayerData.timings || !prayerData.timings[prayerName]) return null;

        const time = prayerData.timings[prayerName];
        // Countdown / highlight and completion ticks only make sense for today
        const nextPrayer = isViewingToday ? getNextPrayerInfo() : null;
        const isNextPrayer = nextPrayer && nextPrayer.name === prayerName;
        const showCheckbox = prayersSelected && isViewingToday;
        const notificationEnabled = notificationStates[prayerName];
        const isCompleted = completedPrayers ? completedPrayers[prayerName] : false;
        const isSunrise = prayerName === 'Sunrise';

        return (
            <View key={prayerName} style={styles.prayerRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                    {/* Prayer Completion Checkbox */}
                    {showCheckbox && !isSunrise && (
                        <TouchableOpacity
                            style={[
                                styles.checkboxBase,
                                isCompleted && styles.checkboxChecked
                            ]}
                            onPress={() => togglePrayerCompletion(prayerName)}
                        >
                            {isCompleted && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                        </TouchableOpacity>
                    )}

                    <View style={[styles.prayerNameContainer, (!showCheckbox || isSunrise) && { marginLeft: 0 }]}>
                        <Text style={[
                            styles.prayerName,
                            isNextPrayer && styles.nextPrayerName
                        ]}>
                            {displayName || prayerName}
                        </Text>
                        {isNextPrayer && nextPrayer.countdown !== 'tomorrow' && (
                            <Text style={styles.countdownText}>{nextPrayer.countdown}</Text>
                        )}
                    </View>
                </View>

                <View style={styles.prayerTimeContainer}>
                    <Text style={[
                        styles.prayerTime,
                        isNextPrayer && styles.nextPrayerTime
                    ]}>
                        {time}
                    </Text>
                    {/* {!isSunrise && (
                        <TouchableOpacity
                            onPress={() => toggleNotification(prayerName)}
                            style={styles.notificationButton}
                        >
                            <Ionicons
                                name={notificationEnabled ? "notifications" : "notifications-off-outline"}
                                size={20}
                                color={notificationEnabled ? colors.primary.darkSage : colors.text.grey}
                            />
                        </TouchableOpacity>
                    )} */}
                </View>
            </View>
        );
    };

    if (loading && !prayerData) { // Only show full screen loading if no prayerData is available yet
        return (
            <HomeGradient>
                <SafeAreaView style={styles.safeArea}>
                    <View style={styles.loadingContainer}>
                        <ActivityIndicator size="large" color={colors.primary.sage} />
                        <Text style={styles.loadingText}>Loading Prayer Times...</Text>
                    </View>
                </SafeAreaView>
            </HomeGradient>
        );
    }

    return (
        <HomeGradient>
            <SafeAreaView style={styles.safeArea}>
                <View style={styles.container}>
                    {/* Header */}
                    <View style={styles.header}>
                        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.headerIcon}>
                            <Ionicons name="arrow-back" size={24} color={colors.text.black} />
                        </TouchableOpacity>
                        <Text style={styles.headerTitle}>Prayer Times</Text>
                        <View style={{ width: 32 }} />
                    </View>

                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
                        {/* Loading State for date changes */}
                        {refreshing && prayerData && (
                            <View style={styles.inlineLoadingContainer}>
                                <ActivityIndicator size="small" color={colors.primary.darkSage} />
                                <Text style={styles.inlineLoadingText}>Updating...</Text>
                            </View>
                        )}

                        {/* Location Card */}
                        {prayerData && (
                            <View style={styles.locationCard}>
                                <View style={styles.locationIconContainer}>
                                    <Ionicons name="location" size={24} color={colors.primary.darkSage} />
                                </View>
                                <View style={styles.locationTextContainer}>
                                    <Text style={styles.locationCity}>
                                        {prayerData.city || 'Your Location'}
                                        {prayerData.country && prayerData.country !== 'Asia' && prayerData.country !== 'Europe' && `, ${prayerData.country}`}
                                    </Text>
                                    <Text style={styles.locationSubtext}>
                                        Prayer times for your location ✓
                                    </Text>
                                </View>
                                {/* <TouchableOpacity style={styles.settingsIconContainer}>
                                    <Ionicons name="settings-outline" size={20} color={colors.primary.darkSage} />
                                </TouchableOpacity> */}
                            </View>
                        )}

                        {/* Date Display with day navigation */}
                        {prayerData && (
                            <View style={styles.dateContainer}>
                                <TouchableOpacity
                                    style={styles.dayArrow}
                                    onPress={() => shiftDay(-1)}
                                    disabled={dayOffset <= FIRST_DAY_OFFSET}
                                    accessibilityLabel="Previous day"
                                >
                                    <Ionicons name="chevron-back" size={22} color={dayOffset <= FIRST_DAY_OFFSET ? colors.text.grey : colors.primary.darkSage} />
                                </TouchableOpacity>
                                <View style={styles.dateTextContainer}>
                                    <Text style={styles.dayLabel}>{relativeDayLabel()}</Text>
                                    <Text style={styles.dateGregorian}>
                                        {prayerData.gregorianDate || selectedDate.toLocaleDateString('en-GB', {
                                            day: 'numeric',
                                            month: 'long',
                                            year: 'numeric'
                                        })}
                                    </Text>
                                    <Text style={styles.dateHijri}>
                                        {prayerData.hijriDate ? `${prayerData.hijriDate} AH` : 'Hijri Date'}
                                    </Text>
                                    {prayerData.method?.label ? (
                                        <Text style={styles.dateHijri} numberOfLines={1}>
                                            {prayerData.method.label}
                                        </Text>
                                    ) : null}
                                    {!isViewingToday && (
                                        <TouchableOpacity style={styles.todayPill} onPress={goToToday}>
                                            <Text style={styles.todayPillText}>Back to today</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                                <TouchableOpacity
                                    style={styles.dayArrow}
                                    onPress={() => shiftDay(1)}
                                    disabled={dayOffset >= LAST_DAY_OFFSET}
                                    accessibilityLabel="Next day"
                                >
                                    <Ionicons name="chevron-forward" size={22} color={dayOffset >= LAST_DAY_OFFSET ? colors.text.grey : colors.primary.darkSage} />
                                </TouchableOpacity>
                            </View>
                        )}

                        {/* Scrollable day strip */}
                        {prayerData && (
                            <FlatList
                                ref={dayStripRef}
                                horizontal
                                data={dayStripItems}
                                keyExtractor={(d) => d.toDateString()}
                                showsHorizontalScrollIndicator={false}
                                style={styles.dayStrip}
                                contentContainerStyle={styles.dayStripContent}
                                initialScrollIndex={Math.max(0, selectedStripIndex - 2)}
                                getItemLayout={(_, index) => ({ length: DAY_CHIP_STRIDE, offset: DAY_CHIP_STRIDE * index, index })}
                                onScrollToIndexFailed={() => { }}
                                renderItem={({ item }) => {
                                    const isSelected = item.toDateString() === selectedDate.toDateString();
                                    const isToday = item.toDateString() === currentTime.toDateString();
                                    return (
                                        <TouchableOpacity
                                            style={[styles.dayChip, isSelected && styles.dayChipSelected]}
                                            onPress={() => selectDay(item)}
                                            accessibilityLabel={item.toDateString()}
                                        >
                                            <Text maxFontSizeMultiplier={1} style={[styles.dayChipWeekday, isSelected && styles.dayChipTextSelected]}>
                                                {isToday ? 'Today' : WEEKDAYS[item.getDay()]}
                                            </Text>
                                            <Text maxFontSizeMultiplier={1} style={[styles.dayChipNumber, isSelected && styles.dayChipTextSelected]}>
                                                {item.getDate()}
                                            </Text>
                                            <Text maxFontSizeMultiplier={1} style={[styles.dayChipMonth, isSelected && styles.dayChipTextSelected]}>
                                                {MONTHS_SHORT[item.getMonth()]}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                }}
                            />
                        )}


                        {/* Hijri Note */}
                        {/* <Text style={styles.hijriNote}>
                            * Note: Hijri date is an approximated value.{' '}
                            <Text style={styles.hijriLink}>Set the offset</Text>
                        </Text> */}

                        <View style={styles.prayerTimesCard}>
                            {prayersSelected && isViewingToday && <Text style={styles.markCompletedText}>Mark prayers as completed</Text>}
                            {renderPrayerRow('Fajr')}
                            {renderPrayerRow('Sunrise')}
                            {renderPrayerRow('Dhuhr', 'Dhuhr')}
                            {renderPrayerRow('Asr')}
                            {renderPrayerRow('Maghrib')}
                            {renderPrayerRow('Isha')}
                        </View>

                        {/* Important Note */}
                        {/* <Text style={styles.importantNote}>
                            * <Text style={styles.importantLink}>Important Note / Contact us</Text> regarding prayer times
                        </Text> */}

                        {/* Custom Alarms Section */}
                        {/* <View style={styles.customAlarmsCard}>
                            <Text style={styles.customAlarmsTitle}>No Custom Alarms</Text>
                        </View> */}

                        {/* Add Alarm Button */}
                        {/* <TouchableOpacity style={styles.addAlarmButton} onPress={handleAddAlarm}>
                            <Ionicons name="add-circle" size={24} color="#FFFFFF" />
                            <Text style={styles.addAlarmText}>Alarm</Text>
                        </TouchableOpacity> */}

                        {/* Prayer Times Info Message */}
                        <View style={styles.prayerInfoMessageContainer}>
                            <Ionicons name="information-circle-outline" size={18} color={colors.text.grey} style={styles.prayerInfoIcon} />
                            <View style={styles.prayerInfoTextContainer}>
                                <Text style={styles.prayerInfoMessage}>
                                    Prayer times are calculated based on your location and standard methods. Times may differ from your local mosque. Please verify your times and adjust them in{' '}
                                    <Text
                                        style={styles.prayerInfoLink}
                                        onPress={() => navigation.navigate('PrayerAdjustments', { onGoBack: refreshPrayerTimesInBackground })}
                                    >
                                        Prayer Settings
                                    </Text>
                                    {' '}if needed.
                                </Text>
                            </View>
                        </View>

                    </ScrollView>
                </View>
            </SafeAreaView>
        </HomeGradient>
    );
};

const styles = StyleSheet.create({
    safeArea: {
        flex: 1,
    },
    container: {
        flex: 1,
        paddingTop: spacing.xl,
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        marginTop: spacing.md,
        fontSize: typography.fontSize.md,
        color: colors.text.black,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.md,
        paddingBottom: spacing.md,
    },
    headerIcon: {
        padding: spacing.xs,
    },
    headerTitle: {
        fontSize: typography.fontSize.lg,
        fontWeight: typography.fontWeight.bold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    scrollContent: {
        paddingHorizontal: spacing.lg,
        paddingBottom: 100,
    },
    locationCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.7)',
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        marginBottom: spacing.md,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.4)',
    },
    locationIconContainer: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: 'rgba(122, 158, 127, 0.15)',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: spacing.sm,
    },
    locationTextContainer: {
        flex: 1,
    },
    locationCity: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.bold,
        color: colors.text.black,
    },
    locationSubtext: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        marginTop: 2,
    },
    settingsIconContainer: {
        padding: spacing.xs,
    },
    dateContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: 'rgba(255, 255, 255, 0.5)',
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        marginBottom: spacing.sm,
    },
    dateTextContainer: {
        alignItems: 'center',
        flex: 1,
        flexShrink: 1,
    },
    dayArrow: {
        padding: spacing.xs,
    },
    dayLabel: {
        fontSize: typography.fontSize.sm,
        fontWeight: typography.fontWeight.semibold,
        color: colors.primary.darkSage,
        marginBottom: 2,
        flexShrink: 1,
    },
    todayPill: {
        marginTop: spacing.xs,
        paddingHorizontal: spacing.sm,
        paddingVertical: 4,
        borderRadius: 12,
        backgroundColor: 'rgba(122, 158, 127, 0.15)',
    },
    todayPillText: {
        fontSize: typography.fontSize.sm,
        color: colors.primary.darkSage,
        fontWeight: typography.fontWeight.semibold,
        flexShrink: 1,
    },
    dayStrip: {
        marginBottom: spacing.lg,
        flexGrow: 0,
    },
    dayStripContent: {
        paddingVertical: 2,
    },
    dayChip: {
        width: DAY_CHIP_WIDTH,
        marginRight: DAY_CHIP_GAP,
        paddingVertical: spacing.xs,
        borderRadius: borderRadius.md,
        alignItems: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.5)',
    },
    dayChipSelected: {
        backgroundColor: colors.primary.darkSage,
    },
    dayChipWeekday: {
        fontSize: 11,
        color: colors.text.grey,
    },
    dayChipNumber: {
        fontSize: 18,
        fontWeight: typography.fontWeight.bold,
        color: colors.text.black,
    },
    dayChipMonth: {
        fontSize: 11,
        color: colors.text.grey,
    },
    dayChipTextSelected: {
        color: '#FFFFFF',
    },
    dateGregorian: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
    },
    dateHijri: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        marginTop: 2,
    },
    hijriNote: {
        fontSize: 11,
        color: colors.text.grey,
        textAlign: 'center',
        marginBottom: spacing.md,
        paddingHorizontal: spacing.md,
    },
    hijriLink: {
        color: '#4A90E2',
        textDecorationLine: 'underline',
    },
    prayerTimesCard: {
        backgroundColor: 'rgba(255, 255, 255, 0.75)',
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        marginBottom: spacing.sm,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.4)',
    },
    markCompletedText: {
        fontSize: 14,
        color: colors.text.grey,
        marginBottom: spacing.sm,
        textAlign: 'center',
        fontWeight: '500',
    },
    prayerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: spacing.sm,
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(0, 0, 0, 0.05)',
    },
    prayerNameContainer: {
        flex: 1,
        flexDirection: 'column',
        marginLeft: spacing.sm, // Add margin to separate from checkbox
    },
    checkboxBase: {
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: colors.primary.darkSage,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: spacing.xs,
        backgroundColor: 'transparent',
    },
    checkboxChecked: {
        backgroundColor: colors.primary.darkSage,
    },
    prayerName: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
    },
    nextPrayerName: {
        fontWeight: typography.fontWeight.bold,
        color: colors.primary.darkSage,
    },
    countdownText: {
        fontSize: 12,
        fontWeight: typography.fontWeight.normal,
        color: colors.text.grey,
        marginTop: 2,
    },
    prayerTimeContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
    },
    prayerTime: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
    },
    nextPrayerTime: {
        fontWeight: typography.fontWeight.bold,
        color: colors.primary.darkSage,
    },
    notificationButton: {
        padding: spacing.xs,
    },
    importantNote: {
        fontSize: 11,
        color: colors.text.grey,
        textAlign: 'center',
        marginBottom: spacing.md,
        paddingHorizontal: spacing.md,
    },
    importantLink: {
        color: '#4A90E2',
        textDecorationLine: 'underline',
    },
    customAlarmsCard: {
        backgroundColor: 'rgba(255, 255, 255, 0.75)',
        borderRadius: borderRadius.lg,
        padding: spacing.xl,
        marginBottom: spacing.md,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.4)',
    },
    customAlarmsTitle: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.medium,
        color: colors.text.grey,
    },
    addAlarmButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.primary.sage,
        borderRadius: 30,
        paddingVertical: spacing.md,
        paddingHorizontal: spacing.xl,
        alignSelf: 'flex-end',
        gap: spacing.xs,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 4,
        elevation: 3,
    },
    addAlarmText: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.semibold,
        color: '#FFFFFF',
    },
    inlineLoadingContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: spacing.xs,
        marginBottom: spacing.xs,
        gap: spacing.xs,
    },
    inlineLoadingText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    prayerInfoMessageContainer: {
        flexDirection: 'row',
        backgroundColor: 'rgba(255, 255, 255, 0.5)',
        borderWidth: 1,
        borderColor: 'rgba(122, 158, 127, 0.3)',
        borderRadius: borderRadius.md,
        padding: spacing.md,
        marginTop: spacing.lg,
        marginBottom: spacing.md,
        alignItems: 'flex-start',
    },
    prayerInfoIcon: {
        marginRight: spacing.sm,
        marginTop: 2,
        flexShrink: 0,
    },
    prayerInfoTextContainer: {
        flex: 1,
    },
    prayerInfoMessage: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        lineHeight: 20,
        fontWeight: '400',
    },
    prayerInfoLink: {
        fontSize: typography.fontSize.sm,
        lineHeight: 20,
        color: colors.primary.sage,
        fontWeight: typography.fontWeight.semibold,
        textDecorationLine: 'underline',
    },
});

export default PrayerTimesScreen;
