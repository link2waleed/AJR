import React, { useState, useEffect, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    Dimensions,
    Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, typography, spacing, borderRadius } from '../theme';
import auth from '@react-native-firebase/auth';
import FirebaseService from '../services/FirebaseService';
import WidgetService from '../services/WidgetService';
import AJRRings from '../components/AJRRings';

// Icons
import prayerIcon from '../../assets/images/habits.png';
import quranIcon from '../../assets/images/quran-pak.png';
import dhikrIcon from '../../assets/images/dhikr.png';
import journalIcon from '../../assets/images/journal.png';
import note from '../../assets/images/inspiration.png';
import { wp, hp, fs as rfs, wpx, hpx } from '../utils/responsive';

const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
const isSmallDevice = screenWidth < 375;
const horizontalPadding = isSmallDevice ? spacing.md : spacing.lg;

/**
 * Activity Card Component
 * Shows progress for each activity type (Prayer, Quran, Dhikr, Journaling)
 */
const ActivityCard = ({
    icon,
    title,
    progress,
    progressColor,
    stat,
    streak,
    description,
    buttonText,
    onButtonPress
}) => {
    return (
        <View style={styles.activityCard}>
            <View style={styles.activityHeader}>
                <View style={styles.activityTitleRow}>
                    <View style={styles.activityIconWrapper}>
                        <Image source={icon} style={styles.activityIcon} resizeMode="contain" />
                    </View>
                    <Text style={styles.activityTitle}>{title}</Text>
                </View>
                <Text style={styles.activityPercent}>{progress}%</Text>
            </View>

            {/* Progress Bar */}
            <View style={styles.progressBarContainer}>
                <View style={[styles.progressBarFill, { width: `${progress}%`, backgroundColor: progressColor }]} />
            </View>

            {/* Stat and Streak */}
            {/* <View style={styles.statRow}>
                <Text style={styles.statText}>{stat}</Text>
                {streak > 0 && <Text style={styles.streakText}> · {streak} day streak 🔥</Text>}
            </View> */}

            {/* Description */}
            <Text style={styles.activityDescription}>{description}</Text>

            {/* Action Button */}
            <TouchableOpacity style={styles.activityButton} onPress={onButtonPress}>
                <Text style={styles.activityButtonText}>{buttonText}</Text>
                <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
            </TouchableOpacity>
        </View>
    );
};


const DailyGrowthScreen = ({ navigation }) => {
    // User name state (from Firestore)
    const [userName, setUserName] = useState('Friend');
    const user = auth().currentUser;
    // Fetch real user name from Firestore (on mount)
    useEffect(() => {
        const fetchUserName = async () => {
            if (user) {
                const StorageService = require('../services/StorageService').default;
                try {
                    const cachedName = await StorageService.getUserName(user.uid);
                    if (cachedName) {
                        setUserName(cachedName.split(' ')[0]);
                    }
                } catch (e) {
                    console.warn(e);
                }

                try {
                    const firestoreData = await FirebaseService.getUserRootData();
                    const name = firestoreData?.name?.split(' ')[0];
                    if (name) {
                        setUserName(name);
                        if (firestoreData.name) {
                            await StorageService.saveUserName(user.uid, firestoreData.name);
                        }
                    }
                } catch (error) {
                    console.error('Error fetching Firestore user name:', error);
                    // Keep using the cached name or default Friend if not loaded
                }
            }
        };
        fetchUserName();
    }, [user]);

    // State for activity data
    const [selectedActivities, setSelectedActivities] = useState({
        prayers: false,
        quran: false,
        dhikr: false,
        journaling: false,
    });
    const [activityCompletion, setActivityCompletion] = useState({
        prayers: false,
        quran: false,
        dhikr: false,
        journaling: false,
    });

    // State for Quran stats
    const [quranStats, setQuranStats] = useState({
        seconds: 0,
        streak: 0,
        goalMinutes: 15 // Default goal
    });

    // State for Dhikr stats
    const [dhikrStats, setDhikrStats] = useState({
        totalGoal: 0,
        totalCompleted: 0,
        streak: 0
    });

    // State for Journaling stats
    const [journalStats, setJournalStats] = useState({
        completedToday: false,
        streak: 0,
    });

    // State for Prayer stats
    const [prayerStats, setPrayerStats] = useState({
        Fajr: false,
        Dhuhr: false,
        Asr: false,
        Maghrib: false,
        Isha: false,
    });

    // Get individual percentages with manual toggle support
    const getQuranPercentage = () => {
        const goal = quranStats.goalMinutes || 15;
        const percentage = (quranStats.seconds / (goal * 60)) * 100;
        const actualPercentage = Math.min(Math.round(percentage), 100);
        return activityCompletion.quran ? 100 : actualPercentage;
    };

    const getDhikrPercentage = () => {
        if (dhikrStats.totalGoal === 0) return 0;
        const percentage = Math.min(Math.round((dhikrStats.totalCompleted / dhikrStats.totalGoal) * 100), 100);
        return activityCompletion.dhikr ? 100 : percentage;
    };

    const getJournalingPercentage = () => {
        return activityCompletion.journaling ? 100 : (journalStats.completedToday ? 100 : 0);
    };

    const getPrayerStats = () => {
        if (!prayerStats) {
            return { completed: 0, total: 5, percentage: 0, stat: '0 of 5 prayers completed' };
        }
        const completed = Object.values(prayerStats).filter(v => v).length;
        const total = 5;
        const actualPercentage = Math.round((completed / total) * 100);
        const percentage = activityCompletion.prayers ? 100 : actualPercentage;
        return { completed, total, percentage, stat: `${completed} of ${total} prayers completed` };
    };

    const prayerCompletion = getPrayerStats();

    // Calculate overall progress using average of individual percentages
    const calculateProgressPercentage = () => {
        let totalPercent = 0;
        let count = 0;

        if (selectedActivities.prayers) {
            totalPercent += prayerCompletion.percentage;
            count++;
        }
        if (selectedActivities.quran) {
            totalPercent += getQuranPercentage();
            count++;
        }
        if (selectedActivities.dhikr) {
            totalPercent += getDhikrPercentage();
            count++;
        }
        if (selectedActivities.journaling) {
            totalPercent += getJournalingPercentage();
            count++;
        }

        if (count === 0) return 0;
        return Math.round(totalPercent / count);
    };

    const overallProgress = calculateProgressPercentage();

    // Fetch activity data from Firebase
    useEffect(() => {
        // Listen to prayer completion
        const unsubscribePrayer = FirebaseService.listenToPrayerCompletion(
            (completion) => {
                setPrayerStats(completion);
                console.log('Prayer stats updated:', completion);
            },
            (error) => {
                console.error('Error listening to prayer completion:', error);
            }
        );

        // Listen to onboarding-info for selected activities AND Quran stats
        const unsubscribeOnboarding = FirebaseService.listenToOnboardingInfo(
            async (data) => {
                if (data.selectedActivities) {
                    setSelectedActivities(data.selectedActivities);
                }
                if (data.quran) {
                    setQuranStats(prev => ({
                        ...prev,
                        goalMinutes: data.quran.minutesDay || 15
                    }));
                }

                // Set Dhikr goals
                if (data.dikar && Array.isArray(data.dikar)) {
                    const totalGoal = data.dikar.reduce((sum, dhikr) => sum + (dhikr.counter || 0), 0);
                    setDhikrStats(prev => {
                        const dhikrProgress = prev.rawProgress || {};
                        const totalCompleted = data.dikar.reduce((sum, item) => {
                            return sum + Math.min(dhikrProgress[item.word] || 0, item.counter || 0);
                        }, 0);
                        return {
                            ...prev,
                            totalGoal,
                            totalCompleted,
                            goals: data.dikar
                        };
                    });
                }

                // Fetch journaling stats
                try {
                    const stats = await FirebaseService.getJournalStats();
                    setJournalStats(stats);
                } catch (error) {
                    console.error('Error fetching journal stats:', error);
                }
            },
            (error) => {
                console.error('Error listening to onboarding info:', error);
            }
        );

        // Listen to activity progress for real-time completion updates
        const unsubscribeProgress = FirebaseService.listenToActivityProgress(
            (progress) => {
                setActivityCompletion(progress);
            },
            (error) => {
                console.error('Error listening to activity progress:', error);
            }
        );

        // Listen to daily Quran stats
        const unsubscribeQuran = FirebaseService.listenToDailyQuran((stats) => {
            console.log('Daily Quran Stats Updated:', stats);
            setQuranStats(prev => ({
                ...prev,
                seconds: stats.seconds,
                streak: stats.streak
            }));
        });

        // Listen to daily Journal stats
        const unsubscribeJournal = FirebaseService.listenToDailyJournal((stats) => {
            console.log('Daily Journal Stats Updated:', stats);
            setJournalStats(stats);
        });

        // Listen to daily Dhikr stats
        const unsubscribeDhikr = FirebaseService.listenToDailyDhikr((progress) => {
            setDhikrStats(prev => {
                const goals = prev.goals || [];
                const totalCompleted = goals.reduce((sum, item) => {
                    return sum + Math.min(progress[item.word] || 0, item.counter || 0);
                }, 0);
                return {
                    ...prev,
                    rawProgress: progress,
                    totalCompleted
                };
            });
        });

        return () => {
            unsubscribePrayer();
            unsubscribeOnboarding();
            unsubscribeProgress();
            unsubscribeQuran();
            unsubscribeJournal();
            unsubscribeDhikr();
        };
    }, []);

    // DailyGrowthScreen displays real-time stats via Firebase listeners
    // Prayers & Quran are handled by real-time listeners above.
    // Dhikr & Journal use one-shot fetches — re-run on focus so back-navigation
    // from DhikrScreen or JournalScreen immediately reflects new progress.
    useFocusEffect(
        useCallback(() => {
            const refreshOnFocus = async () => {
                // Removed manual Dhikr and Journal fetches as they are now fully tracked via real-time listeners.
                // Listeners automatically push updates when screen is focused or data changes in the background.

                // Trigger widget refresh so home screen widgets reflect latest data
                WidgetService.reload();
            };
            refreshOnFocus();
        }, [])
    );

    // Format seconds to readable string
    const formatReadingTime = (totalSeconds) => {
        if (!totalSeconds) return '0 min read';
        const mins = Math.floor(totalSeconds / 60);
        const secs = totalSeconds % 60;
        if (mins === 0) return `${secs} sec read`;
        return `${mins} min ${secs} sec read`;
    };

    // Activity data with navigation actions
    const handleActivityPress = (activityTitle) => {
        switch (activityTitle) {
            case 'Prayer':
                navigation.navigate('PrayerTimes');
                break;
            case 'Quran':
                navigation.navigate('Quran');
                break;
            case 'Dhikr':
                navigation.navigate('Dhikr');
                break;
            case 'Journaling':
                navigation.navigate('Journal');
                break;
            default:
                break;
        }
    };

    const activities = [
        {
            id: 'prayers',
            icon: prayerIcon,
            title: 'Prayer',
            progress: prayerCompletion.percentage,
            progressColor: colors.rings.layer1,
            stat: prayerCompletion.stat,
            streak: null,
            description: 'Showing up regularly brings light to your day',
            buttonText: 'Review prayer times',
        },
        {
            id: 'quran',
            icon: quranIcon,
            title: 'Quran',
            progress: getQuranPercentage(),
            progressColor: colors.rings.layer2,
            stat: formatReadingTime(quranStats.seconds),
            streak: quranStats.streak,
            description: `Goal: ${quranStats.goalMinutes || 15} mins/day`,
            buttonText: 'Continue Reading',
        },
        {
            id: 'dhikr',
            icon: dhikrIcon,
            title: 'Dhikr',
            progress: getDhikrPercentage(),
            progressColor: colors.rings.layer3,
            stat: `${dhikrStats.totalCompleted} of ${dhikrStats.totalGoal}`,
            streak: dhikrStats.streak,
            description: 'Remembrance keeps the heart awake',
            buttonText: 'Continue Dhikr',
        },
        {
            id: 'journaling',
            icon: journalIcon,
            title: 'Journaling',
            progress: getJournalingPercentage(),
            progressColor: colors.rings.innerCircle,
            stat: journalStats.completedToday ? 'Entry completed' : 'Pending',
            streak: journalStats.streak,
            description: 'Reflection is a form of gratitude',
            buttonText: 'Write a Reflection',
        },
    ];

    // Filter activities based on user selection
    const displayedActivities = activities.filter(activity => selectedActivities[activity.id]);

    // Find the weakest activity for personalized message (fallback to first activity if list empty)
    const weakestActivity = displayedActivities.length > 0
        ? displayedActivities.reduce((min, act) => act.progress < min.progress ? act : min, displayedActivities[0])
        : activities[0]; // Fallback if nothing selected

    return (
        <LinearGradient
            colors={[colors.homeGradient.top, colors.homeGradient.top, colors.homeGradient.bottom]}
            locations={[0, 0.7, 1]}
            style={styles.container}
        >
            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
                    <Ionicons name="arrow-back" size={24} color={colors.text.black} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Your Daily Growth</Text>
                <View style={{ width: 40 }} />
            </View>

            <ScrollView
                style={styles.scrollView}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                {/* Progress Rings */}
                <View style={styles.ringsSection}>
                    <AJRRings
                        variant="detailed"
                        progress={overallProgress}
                        layer1Completed={prayerCompletion.percentage >= 100}
                        layer2Completed={getQuranPercentage() >= 100}
                        layer3Completed={getDhikrPercentage() >= 100}
                        layer1Progress={prayerCompletion.percentage}
                        layer2Progress={getQuranPercentage()}
                        layer3Progress={getDhikrPercentage()}
                        journalingProgress={getJournalingPercentage()}
                        layer1Visible={selectedActivities.prayers}
                        layer2Visible={selectedActivities.quran}
                        layer3Visible={selectedActivities.dhikr}
                        journalingVisible={selectedActivities.journaling}
                    />
                </View>

                {/* Activity Cards */}
                {displayedActivities.map((activity, index) => (
                    <ActivityCard
                        key={index}
                        icon={activity.icon}
                        title={activity.title}
                        progress={activity.progress}
                        progressColor={activity.progressColor}
                        // stat={activity.stat}
                        streak={activity.streak}
                        description={activity.description}
                        buttonText={activity.buttonText}
                        onButtonPress={() => handleActivityPress(activity.title)}
                    />
                ))}

                {/* Personalized Message Card - Only show if not all activities completed or if no activities selected */}
                {(!selectedActivities.prayers && !selectedActivities.quran && !selectedActivities.dhikr && !selectedActivities.journaling) ? (
                    <View style={styles.messageCard}>
                        <Text style={styles.messageGreeting}>Hey {userName},</Text>
                        <Text style={styles.messageText}>
                            You are not tracking anything. Click here to add new AJR activities.
                        </Text>
                        <TouchableOpacity
                            style={styles.messageButton}
                            onPress={() => navigation.navigate('SelectActivities', { fromSettings: true })}
                        >
                            <Text style={styles.messageButtonText}>My AJR Activities</Text>
                            <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
                        </TouchableOpacity>
                    </View>
                ) : weakestActivity.progress < 100 && (
                    <View style={styles.messageCard}>
                        <Text style={styles.messageGreeting}>Hey {userName},</Text>
                        <Text style={styles.messageText}>
                            Your {weakestActivity.title === 'Quran' ? 'Quran' : (weakestActivity.title === 'Journaling' ? 'journaling' : weakestActivity.title.toLowerCase())} could use a little love today. Spend a few moments connecting with it.
                        </Text>
                        <TouchableOpacity
                            style={styles.messageButton}
                            onPress={() => handleActivityPress(weakestActivity.title)}
                        >
                            <Text style={styles.messageButtonText}>Continue</Text>
                            <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
                        </TouchableOpacity>
                    </View>
                )}

                {/* Bottom Inspiration */}
                {(!(!selectedActivities.prayers && !selectedActivities.quran && !selectedActivities.dhikr && !selectedActivities.journaling)) && (
                    <View style={styles.inspirationSection}>
                        <View style={styles.inspirationIconWrapper}>
                            <Image source={note} style={styles.activityIcon} resizeMode="contain" />
                        </View>
                        <Text style={styles.inspirationText}>Growth happens one day at a time</Text>
                    </View>
                )}
            </ScrollView>
        </LinearGradient>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: horizontalPadding,
        paddingTop: screenHeight * 0.06,
        paddingBottom: spacing.md,
    },
    backButton: {
        width: wpx(40),
        height: hpx(40),
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        fontSize: rfs(18),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },

    scrollView: {
        flex: 1,
    },
    scrollContent: {
        paddingHorizontal: horizontalPadding,
        paddingBottom: spacing.xxl,
    },
    // Rings Section - matching HomeScreen exactly
    ringsSection: {
        alignItems: 'center',
        marginTop: spacing.xl,
        marginBottom: spacing.xl,
    },
    ringsContainer: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    ringsCenterText: {
        position: 'absolute',
        alignItems: 'center',
        justifyContent: 'center',
    },
    ringsPercentage: {
        fontSize: rfs(20),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
    },
    ringsLabel: {
        fontSize: rfs(14),
        color: colors.text.black,
        fontWeight: typography.fontWeight.regular,
    },
    // Activity Cards
    activityCard: {
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.lg,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
        padding: spacing.md,
        marginBottom: spacing.md,
    },
    activityHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: spacing.sm,
    },
    activityTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    activityIconWrapper: {
        width: wpx(40),
        height: hpx(40),
        backgroundColor: '#D8EAD7',
        borderRadius: borderRadius.sm,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: spacing.sm,
    },
    activityIcon: {
        width: wpx(22),
        height: hpx(22),
    },
    activityTitle: {
        fontSize: rfs(17),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    activityPercent: {
        fontSize: rfs(16),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    progressBarContainer: {
        height: hpx(6),
        backgroundColor: colors.rings.separator,
        borderRadius: wpx(3),
        marginBottom: spacing.sm,
        overflow: 'hidden',
    },
    progressBarFill: {
        height: '100%',
        borderRadius: wpx(3),
    },
    statRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: spacing.xs,
    },
    statText: {
        fontSize: rfs(13),
        color: colors.text.grey,
    },
    streakText: {
        fontSize: rfs(13),
        color: colors.text.grey,
    },
    activityDescription: {
        fontSize: rfs(13),
        color: colors.text.grey,
        marginBottom: spacing.md,
    },
    activityButton: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        backgroundColor: colors.primary.sage,
        borderRadius: borderRadius.sm,
        paddingVertical: spacing.sm,
        paddingHorizontal: spacing.md,
    },
    activityButtonText: {
        fontSize: rfs(13),
        fontWeight: typography.fontWeight.medium,
        color: '#FFFFFF',
        marginRight: spacing.xs,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    // Message Card
    messageCard: {
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.lg,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
        padding: spacing.lg,
        marginBottom: spacing.lg,
    },
    messageGreeting: {
        fontSize: rfs(17),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        marginBottom: spacing.xs,
    },
    messageText: {
        fontSize: rfs(14),
        color: colors.text.grey,
        lineHeight: rfs(20),
        marginBottom: spacing.md,
    },
    messageButton: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        backgroundColor: colors.primary.sage,
        borderRadius: borderRadius.sm,
        paddingVertical: spacing.sm,
        paddingHorizontal: spacing.md,
    },
    messageButtonText: {
        fontSize: rfs(13),
        fontWeight: typography.fontWeight.medium,
        color: '#FFFFFF',
        marginRight: spacing.xs,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    // Inspiration Section
    inspirationSection: {
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.lg,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
        alignItems: 'center',
        paddingVertical: spacing.lg,
    },
    inspirationIconWrapper: {
        width: wpx(50),
        height: hpx(50),
        borderRadius: borderRadius.sm,
        backgroundColor: 'rgba(122, 158, 127, 0.15)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: spacing.sm,
    },
    inspirationText: {
        fontSize: rfs(16),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
    },
});

export default DailyGrowthScreen;