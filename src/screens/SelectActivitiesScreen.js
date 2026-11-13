import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Dimensions,
    ScrollView,
    Image,
    Alert,
    ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GradientBackground, Button } from '../components';
import { colors, typography, spacing, borderRadius, shadows } from '../theme';
import FirebaseService from '../services/FirebaseService';
import auth from '@react-native-firebase/auth';
import { wp, hp, fs as rfs, wpx, hpx } from '../utils/responsive';

const { width: screenWidth, height: screenHeight } = Dimensions.get('window');

// Responsive breakpoints
const isSmallDevice = screenWidth < 375;
const horizontalPadding = isSmallDevice ? spacing.md : spacing.lg;

const activities = [
    {
        id: 'prayers',
        title: 'Prayers',
        subtitle: 'Show Prayers on Dashboard',
        icon: require('../../assets/images/habits.png'),
    },
    {
        id: 'dhikr',
        title: 'Dhikr',
        subtitle: 'Show Dhikr on Dashboard',
        icon: require('../../assets/images/dhikr.png'),
    },
    {
        id: 'quran',
        title: 'Quran',
        subtitle: 'Show Quran on Dashboard',
        icon: require('../../assets/images/quran-pak.png'),
    },
    {
        id: 'journaling',
        title: 'Journaling',
        subtitle: 'Show Journaling on Dashboard',
        icon: require('../../assets/images/journal.png'),
    },
];

const RadioButton = ({ selected, onPress, label }) => (
    <TouchableOpacity style={styles.radioContainer} onPress={onPress} activeOpacity={0.7}>
        <Text style={[styles.radioLabel, selected && styles.radioLabelSelected]}>{label}</Text>
        <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
            {selected && <View style={styles.radioInner} />}
        </View>
    </TouchableOpacity>
);

const ActivityCard = ({ activity, selectedValue, onSelect }) => (
    <View style={[styles.card]}>
        <View style={styles.cardIconContainer}>
            <Image source={activity.icon} style={styles.cardIcon} resizeMode="contain" />
        </View>
        <View style={styles.cardContent}>
            <Text style={styles.cardTitle}>{activity.title}</Text>
            <Text style={styles.cardSubtitle}>{activity.subtitle}</Text>
        </View>
        <View style={styles.radioGroup}>
            <RadioButton
                selected={selectedValue === 'yes'}
                onPress={() => onSelect('yes')}
                label="Yes"
            />
            <RadioButton
                selected={selectedValue === 'no'}
                onPress={() => onSelect('no')}
                label="No"
            />
        </View>
    </View>
);

const SelectActivitiesScreen = ({ navigation, route }) => {
    const [selections, setSelections] = useState({
        prayers: 'yes',
        dhikr: 'yes',
        quran: 'yes',
        journaling: 'yes',
    });
    const [loading, setLoading] = useState(false);
    const [initialLoading, setInitialLoading] = useState(true);
    const [userName, setUserName] = useState('User');

    useEffect(() => {
        const user = auth().currentUser;
        if (user) {
            const displayName = user.email?.split('@')[0] || 'User';
            setUserName(displayName);
        }

        const loadUserPreferences = async () => {
            try {
                const info = await FirebaseService.getOnboardingInfo();
                const acts = info?.selectedActivities;
                if (acts) {
                    setSelections({
                        prayers: acts.prayers ? 'yes' : 'no',
                        quran: acts.quran ? 'yes' : 'no',
                        dhikr: acts.dhikr ? 'yes' : 'no',
                        journaling: acts.journaling ? 'yes' : 'no',
                    });
                }
            } catch (error) {
                console.error('Failed to load user activity preferences:', error);
            } finally {
                setInitialLoading(false);
            }
        };
        loadUserPreferences();
    }, []);

    const handleSelect = (activityId, value) => {
        setSelections(prev => ({ ...prev, [activityId]: value }));
    };

    const handleContinue = async () => {
        const fromSettings = route?.params?.fromSettings || false;
        setLoading(true);
        try {
            // Save selected activities to Firebase
            await FirebaseService.updateSelectedActivities(selections);
            // Navigate to activity setup flow based on selections
            if (selections.prayers === 'yes') {
                navigation.navigate('PrayerSetup', { activities: selections, fromSettings });
            } else if (selections.quran === 'yes') {
                navigation.navigate('QuranGoal', { activities: selections, fromSettings });
            } else if (selections.dhikr === 'yes') {
                navigation.navigate('DhikrGoal', { activities: selections, fromSettings });
            } else if (selections.journaling === 'yes') {
                await FirebaseService.saveJournalingGoals(true);
                navigation.navigate(fromSettings ? 'FinalSetup' : 'Subscription', { activities: selections, fromSettings });
            } else {
                // If no activities selected, skip circle/subscription when from settings
                navigation.navigate(fromSettings ? 'FinalSetup' : 'Subscription', { activities: selections });
            }
        } catch (error) {
            console.error('Error saving activities:', error);
            Alert.alert('Error', 'Failed to save your activity selection. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    const handleBack = () => {
        Alert.alert(
            'Go Back',
            'Are you sure? You will lose your activity selection.',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Go Back',
                    onPress: () => navigation.goBack(),
                    style: 'destructive',
                },
            ]
        );
    };

    if (initialLoading) {
        return (
            <View style={[styles.container, styles.loaderContainer]}>
                <ActivityIndicator size="large" color={colors.primary.darkSage} />
                <Text style={styles.loadingText}>Loading your preferences...</Text>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            {/* Back Button */}
            <TouchableOpacity
                style={styles.backButton}
                onPress={handleBack}
                disabled={loading}
            >
                <Ionicons name="arrow-back" size={24} color={colors.text.black} />
            </TouchableOpacity>

            <ScrollView
                style={styles.scrollView}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                {/* Header */}
                <View style={styles.headerContainer}>
                    <Text style={styles.title}>Personalize your dashboard by</Text>
                    <Text style={styles.title}>choosing your AJR Activities</Text>
                </View>

                {/* Subtitle */}
                <Text style={styles.subtitle}>
                    Select the activities you want to see and track in one place
                </Text>

                {/* Activity Cards */}
                <View style={styles.cardsContainer}>
                    {activities.map((activity) => (
                        <ActivityCard
                            key={activity.id}
                            activity={activity}
                            selectedValue={selections[activity.id]}
                            onSelect={(value) => handleSelect(activity.id, value)}
                        />
                    ))}
                </View>
            </ScrollView>

            {/* Continue Button */}
            <View style={styles.buttonContainer}>
                <Button
                    title={loading ? "Saving..." : "Continue"}
                    onPress={handleContinue}
                    icon="arrow-forward"
                    disabled={loading}
                />
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.primary.light,
        marginTop: spacing.md,
    },
    loaderContainer: {
        justifyContent: 'center',
        alignItems: 'center',
    },
    loadingText: {
        marginTop: spacing.md,
        fontSize: rfs(14),
        color: colors.text.grey,
    },
    backButton: {
        position: 'absolute',
        top: spacing.lg,
        left: spacing.md,
        padding: spacing.sm,
        zIndex: 10,
    },
    scrollView: {
        flex: 1,
    },
    scrollContent: {
        paddingHorizontal: horizontalPadding,
        paddingTop: screenHeight * 0.08,
        paddingBottom: spacing.md,
    },
    headerContainer: {
        alignItems: 'center',
        marginBottom: spacing.md,
    },
    title: {
        fontSize: rfs(24),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        textAlign: 'center',
        lineHeight: rfs(32),
    },
    subtitle: {
        fontSize: rfs(15),
        color: colors.text.grey,
        textAlign: 'center',
        marginBottom: spacing.xl,
        paddingHorizontal: spacing.md,
    },
    cardsContainer: {
        marginBottom: spacing.lg,
    },
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255,255,255,0.62)',
        borderWidth: wpx(1),
        borderColor: '#ffffff',
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        marginBottom: spacing.sm,
    },
    cardIconContainer: {
        width: wpx(44),
        height: hpx(44),
        borderRadius: borderRadius.md,
        backgroundColor: colors.accent.icon,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: spacing.md,
    },
    cardIcon: {
        width: wpx(24),
        height: hpx(24),
    },
    cardContent: {
        flex: 1,
    },
    cardTitle: {
        fontSize: rfs(16),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        marginBottom: hpx(2),
    },
    cardSubtitle: {
        fontSize: rfs(12),
        color: colors.text.grey,
    },
    radioGroup: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    radioContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginLeft: spacing.sm,
    },
    radioLabel: {
        fontSize: rfs(14),
        color: colors.text.darkMuted,
        marginRight: spacing.xs,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    radioLabelSelected: {
        color: colors.primary.sage,
        fontWeight: typography.fontWeight.medium,
    },
    radioOuter: {
        width: wpx(20),
        height: hpx(20),
        borderRadius: wpx(10),
        borderWidth: wpx(2),
        borderColor: '#D0D0D0',
        alignItems: 'center',
        justifyContent: 'center',
    },
    radioOuterSelected: {
        borderColor: colors.primary.sage,
    },
    radioInner: {
        width: wpx(10),
        height: hpx(10),
        borderRadius: wpx(5),
        backgroundColor: colors.primary.sage,
    },
    buttonContainer: {
        paddingHorizontal: horizontalPadding,
        paddingBottom: spacing.xxl,
        paddingTop: spacing.md,
    },
});

export default SelectActivitiesScreen;
