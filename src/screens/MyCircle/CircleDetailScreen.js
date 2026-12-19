import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Dimensions,
    Image,
    Modal,
    Alert,
    ActivityIndicator,
    LayoutAnimation,
    Platform,
    UIManager,
    Share,
    useWindowDimensions,
    AppState,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, borderRadius } from '../../theme';
import FirebaseService from '../../services/FirebaseService';
import WidgetService from '../../services/WidgetService';
import * as Clipboard from 'expo-clipboard';
import AJRRings from '../../components/AJRRings';
import auth from '@react-native-firebase/auth';
import challengesData from '../../data/challanges.json';
import RamadanChallengeCard from '../../components/seasonal/RamadanChallengeCard';
import CollapsibleCard, { useOpenSections } from '../../components/CollapsibleCard';
import { seasonNow, onSeasonPreviewChange } from '../../components/seasonal/seasonClock';
import { getRamadanChallenge } from '../../services/islamicSeasons';
import { useSubscription } from '../../context';
import { wp, hp, fs as rfs, wpx, hpx } from '../../utils/responsive';
// Import notification icon


const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
const isSmallDevice = screenWidth < 375;
const horizontalPadding = isSmallDevice ? spacing.md : spacing.lg;

// Stat Card Component
const StatCard = ({ icon, value, label }) => (
    <View style={styles.statCard} accessible accessibilityLabel={`${value} ${label}`}>
        <Ionicons name={icon} size={18} color={colors.text.dark} />
        <Text style={styles.statValue} maxFontSizeMultiplier={1} numberOfLines={1}>{value}</Text>
        <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Text>
    </View>
);

// Sections the person can open and close (remembered on the phone)
const SECTION_DEFAULTS = { ramadan: true, progress: true, stats: false, encouragement: false, weekly: false, members: false };

// Enable LayoutAnimation on Android
if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
}

// Expandable Group Stat Item Component
const ExpandableGroupStatItem = ({ icon, text, iconColor = colors.primary.sage, count, members, expanded, onToggle, isNamed }) => (
    <View>
        <TouchableOpacity
            style={styles.groupStatItem}
            onPress={isNamed && members?.length > 0 ? onToggle : undefined}
            activeOpacity={isNamed && members?.length > 0 ? 0.7 : 1}
            disabled={!isNamed || !members?.length}
        >
            <View style={[styles.groupStatIconCircle, { backgroundColor: iconColor + '20' }]}>
                <Ionicons name={icon} size={16} color={iconColor} />
            </View>
            <View style={styles.groupStatTextContainer}>
                <Text style={styles.groupStatCount}>{count}</Text>
                <Text style={styles.groupStatText}>{text}</Text>
            </View>
            {isNamed && members?.length > 0 && (
                <Ionicons
                    name={expanded ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={colors.text.grey}
                />
            )}
        </TouchableOpacity>
        {expanded && isNamed && members?.length > 0 && (
            <View style={styles.expandedMemberList}>
                {members.map((member, idx) => (
                    <View key={member.userId || idx} style={styles.expandedMemberRow}>
                        <View style={styles.expandedMemberDot} />
                        <Text style={styles.expandedMemberName}>{member.name}</Text>
                    </View>
                ))}
            </View>
        )}
    </View>
);

// Encouragement Chip Component
const EncouragementChip = ({ text, onPress }) => (
    <TouchableOpacity style={styles.encouragementChip} onPress={onPress}>
        <Text style={styles.encouragementChipText}>{text}</Text>
    </TouchableOpacity>
);

// Intention Chip Component
const IntentionChip = ({ text, selected, onPress }) => (
    <TouchableOpacity
        style={[styles.intentionChip, selected && styles.intentionChipSelected]}
        onPress={onPress}
    >
        <Text style={[styles.intentionChipText, selected && styles.intentionChipTextSelected]}>
            {text}
        </Text>
    </TouchableOpacity>
);

// Member Row Component
const MemberRow = ({ name, role, isCreator, onRemove }) => (
    <View style={styles.memberRow}>
        <View style={styles.memberAvatar}>
            <Ionicons name="person" size={16} color={colors.primary.sage} />
        </View>
        <Text style={styles.memberName}>{name}</Text>
        {role === 'admin' && (
            <View style={styles.adminBadge}>
                <Text style={styles.adminBadgeText}>Admin</Text>
            </View>
        )}
        {isCreator && role !== 'admin' && onRemove && (
            <TouchableOpacity onPress={onRemove} style={styles.removeMemberButton}>
                <Ionicons name="close-circle" size={20} color={colors.text.grey} />
            </TouchableOpacity>
        )}
    </View>
);

// Legend Item Component - Just a key for the rings.
// Labels never break mid-word: they stay on one line (shrinking slightly in
// the worst case); the rings get smaller to make room (see ringSize).
const LEGEND_LABELS = ['Prayers', 'Quran', 'Dhikr', 'Journal'];
const LegendItem = ({ color, label }) => (
    <View style={styles.legendItem}>
        <View style={[styles.legendDot, { backgroundColor: color }]} />
        <Text style={styles.legendText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{label}</Text>
    </View>
);

const CircleDetailScreen = ({ navigation, route }) => {
    // Respect the phone's text size: keep the legend beside the rings and
    // shrink the rings just enough for the enlarged labels to fit.
    const { fontScale, width: windowWidth } = useWindowDimensions();
    const [progressRowWidth, setProgressRowWidth] = useState(0);
    const ringSize = useMemo(() => {
        const designSize = windowWidth < 375 ? 140 : 160;
        const minSize = Math.round(designSize * 0.75);
        if (!progressRowWidth) return designSize;
        // Widest label at the current text size (system text grows at most 1.3x)
        const effectiveScale = Math.min(fontScale, 1.3);
        const longestLabel = Math.max(...LEGEND_LABELS.map((l) => l.length));
        const labelWidth = longestLabel * rfs(12) * effectiveScale * 0.6;
        const legendWidth = wpx(12) + spacing.sm + labelWidth + spacing.xs * 2;
        const available = progressRowWidth - spacing.md - legendWidth;
        return Math.round(Math.max(minSize, Math.min(designSize, available)));
    }, [progressRowWidth, fontScale, windowWidth]);
    const circleId = route?.params?.circleId;
    const [openSections, toggleSection] = useOpenSections('circle.openSections', SECTION_DEFAULTS);

    // State
    const [circleData, setCircleData] = useState(null);
    const [members, setMembers] = useState([]);
    const [pendingMembers, setPendingMembers] = useState([]);
    const [streak, setStreak] = useState(0);
    const [inviteCode, setInviteCode] = useState('');
    const [loading, setLoading] = useState(true);
    const [showOptionsMenu, setShowOptionsMenu] = useState(false);
    const [actionLoading, setActionLoading] = useState(false);
    const [nudges, setNudges] = useState([]);
    const [showNudgeModal, setShowNudgeModal] = useState(false);
    const [sendingNudge, setSendingNudge] = useState(false);
    // Group activity stats state
    const [memberActivityStats, setMemberActivityStats] = useState(null);

    // Averaged ring percentages across all circle members
    const [circleRingAverages, setCircleRingAverages] = useState({
        prayers: 0, quran: 0, dhikr: 0, journal: 0, overall: 0,
    });

    // Weekly Challenge state
    const [challengeParticipants, setChallengeParticipants] = useState([]);
    const [joiningChallenge, setJoiningChallenge] = useState(false);
    const currentUserId = auth().currentUser?.uid;

    // Calculate which week's challenge to show (every 7 days of streak = next week, wrapping at 52)
    const currentChallengeWeek = useMemo(() => {
        const weekIndex = Math.floor(streak / 7) % challengesData.length;
        return weekIndex;
    }, [streak]);

    const currentChallenge = challengesData[currentChallengeWeek];
    const hasJoinedChallenge = challengeParticipants.includes(currentUserId);
    const totalMembers = members.length || 1;

    // Daily Ramadan Challenge replaces the Weekly Challenge during Ramadan
    const [ramadanChallenge, setRamadanChallenge] = useState(() => getRamadanChallenge(seasonNow()));
    useEffect(() => {
        const refresh = () => setRamadanChallenge((prev) => {
            const next = getRamadanChallenge(seasonNow());
            return prev?.key === next?.key ? prev : next;
        });
        const sub = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
        const stopPreview = onSeasonPreviewChange(refresh);
        const unfocus = navigation.addListener('focus', refresh);
        return () => { sub?.remove?.(); stopPreview(); unfocus(); };
    }, [navigation]);
    const challengeProgress = Math.round((challengeParticipants.length / totalMembers) * 100);
    const [expandedStat, setExpandedStat] = useState(null);

    // === AJR Rings State (same logic as HomeScreen) ===
    const [selectedActivities, setSelectedActivities] = useState({
        prayers: false,
        quran: false,
        dhikr: false,
        journaling: false,
    });
    const [quranStats, setQuranStats] = useState({ seconds: 0, goalMinutes: 15 });
    const [prayerStats, setPrayerStats] = useState({ completed: 0, total: 5 });
    const [dhikrStats, setDhikrStats] = useState({ totalGoal: 0, totalCompleted: 0 });
    const [journalStats, setJournalStats] = useState({ completedToday: false });
    const [activityCompletion, setActivityCompletion] = useState({
        prayers: false,
        quran: false,
        dhikr: false,
        journaling: false,
    });
    const [togglingActivity, setTogglingActivity] = useState(null);

    // Derived completion status (same as HomeScreen)
    const isPrayerCompleted = activityCompletion.prayers || (prayerStats.completed >= 5);
    const isQuranCompleted = activityCompletion.quran || (quranStats.seconds >= ((quranStats.goalMinutes || 15) * 60) && quranStats.seconds > 0);
    const isDhikrCompleted = activityCompletion.dhikr || (dhikrStats.totalGoal > 0 && dhikrStats.totalCompleted >= dhikrStats.totalGoal);
    const isJournalCompleted = activityCompletion.journaling || journalStats.completedToday;

    const getQuranPercentage = () => {
        const goalSeconds = (quranStats.goalMinutes || 15) * 60;
        const percentage = goalSeconds > 0 ? Math.min(Math.round((quranStats.seconds / goalSeconds) * 100), 100) : 0;
        return activityCompletion.quran ? 100 : percentage;
    };

    const getDhikrPercentage = () => {
        if (dhikrStats.totalGoal === 0) return 0;
        const percentage = Math.min(Math.round((dhikrStats.totalCompleted / dhikrStats.totalGoal) * 100), 100);
        return activityCompletion.dhikr ? 100 : percentage;
    };

    const getJournalingPercentage = () => {
        return activityCompletion.journaling ? 100 : (journalStats.completedToday ? 100 : 0);
    };

    const getPrayerPercentage = () => {
        const completed = prayerStats.completed || 0;
        const actualPercentage = Math.round((completed / 5) * 100);
        return activityCompletion.prayers ? 100 : actualPercentage;
    };

    const ajrProgress = useMemo(() => {
        let totalPercent = 0;
        let count = 0;
        if (selectedActivities.prayers) { totalPercent += getPrayerPercentage(); count++; }
        if (selectedActivities.quran) { totalPercent += getQuranPercentage(); count++; }
        if (selectedActivities.dhikr) { totalPercent += getDhikrPercentage(); count++; }
        if (selectedActivities.journaling) { totalPercent += getJournalingPercentage(); count++; }
        if (count === 0) return 0;
        return Math.round(totalPercent / count);
    }, [selectedActivities, prayerStats, quranStats, dhikrStats, journalStats, activityCompletion]);

    const handleToggleActivity = async (activity) => {
        if (!selectedActivities[activity]) return;
        setTogglingActivity(activity);
        try {
            const newStatus = !activityCompletion[activity];

            // Calculate the percentage for this ring after toggle
            let ringPercentage = 0;
            if (newStatus) {
                ringPercentage = 100;
            } else {
                if (activity === 'prayers') ringPercentage = getPrayerPercentage();
                else if (activity === 'quran') ringPercentage = getQuranPercentage();
                else if (activity === 'dhikr') ringPercentage = getDhikrPercentage();
                else if (activity === 'journaling') ringPercentage = getJournalingPercentage();
            }

            await FirebaseService.updateActivityCompletion(activity, newStatus, ringPercentage);
            WidgetService.invalidateCircleCache();
            // Refresh group stats + ring averages after toggling so UI updates immediately
            if (circleId) {
                Promise.all([
                    FirebaseService.getCircleMemberActivityStats(circleId),
                    FirebaseService.getCircleMemberRingAverages(circleId),
                ]).then(([stats, averages]) => {
                    setMemberActivityStats(stats);
                    setCircleRingAverages(averages);
                }).catch(() => { });
            }
        } catch (error) {
            console.error(`Error toggling ${activity}:`, error);
        } finally {
            setTogglingActivity(null);
        }
    };

    // State for intentions
    const [selectedIntentions, setSelectedIntentions] = useState(['Gratitude']);

    // State for invite modal
    const [showInviteModal, setShowInviteModal] = useState(false);

    const toggleExpandStat = useCallback((statKey) => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setExpandedStat(prev => prev === statKey ? null : statKey);
    }, []);

    useEffect(() => {
        const fetchDetails = async () => {
            if (!circleId) return;
            try {
                setLoading(true);
                const [details, activityStats, ringAverages] = await Promise.all([
                    FirebaseService.getCircleDetails(circleId),
                    FirebaseService.getCircleMemberActivityStats(circleId),
                    FirebaseService.getCircleMemberRingAverages(circleId),
                ]);
                setCircleData(details.circle);
                setMembers(details.members);
                setPendingMembers(details.pendingMembers || []);
                setStreak(details.streak);
                setInviteCode(details.circle.inviteCode || '');
                setMemberActivityStats(activityStats);
                setCircleRingAverages(ringAverages);

                // Initialize/fetch circle challenge doc and participants for current week
                const weekIndex = Math.floor(details.streak / 7) % challengesData.length;
                await FirebaseService.initOrGetCircleChallenge(circleId, weekIndex, details.members.length);
                const participants = await FirebaseService.getChallengeParticipants(circleId, weekIndex);
                setChallengeParticipants(participants);
            } catch (error) {
                console.error('Error fetching circle details:', error);
                Alert.alert('Error', 'Failed to load circle details.');
            } finally {
                setLoading(false);
            }
        };
        fetchDetails();
    }, [circleId]);

    useEffect(() => {
        if (!circleId) return;
        const unsubscribe = FirebaseService.listenToCircleNudges(circleId, (fetchedNudges) => {
            setNudges(fetchedNudges);
        });
        return () => unsubscribe();
    }, [circleId]);

    const NUDGE_OPTIONS = [
        "🌙 Hey everyone, let’s finish strong today.",
        "🔥 Let’s keep the streak alive.",
        "🤍 Every ring counts—keep going."
    ];

    const handleSendNudge = async (message) => {
        try {
            setSendingNudge(true);
            const currentUser = auth().currentUser;
            const memberMe = members.find(m => m.userId === currentUser?.uid);
            const senderName = memberMe?.name || 'Someone';

            await FirebaseService.sendCircleNudge(circleId, message, senderName);
            setShowNudgeModal(false);
        } catch (error) {
            Alert.alert('Error', 'Failed to send nudge. Please try again.');
        } finally {
            setSendingNudge(false);
        }
    };

    const handleInviteFriends = () => {
        const isOwner = circleData?.createdBy === auth().currentUser?.uid;
        if (isOwner) {
            if (members.length >= 15) {
                Alert.alert('Circle Full', 'Your circle has reached its 15-member limit.');
                return;
            }
        }
        setShowInviteModal(true);
    };

    // === AJR Rings Firebase Listeners (same as HomeScreen) ===
    useEffect(() => {
        const unsubscribePrayer = FirebaseService.listenToPrayerCompletion(
            (completion) => {
                const completedCount = Object.values(completion).filter(v => v).length;
                setPrayerStats({ completed: completedCount, total: 5 });
            },
            (error) => console.error(error)
        );

        const unsubscribeOnboarding = FirebaseService.listenToOnboardingInfo(
            (data) => {
                if (data.selectedActivities) {
                    setSelectedActivities(data.selectedActivities);
                }
                if (data.quran) {
                    setQuranStats(prev => ({ ...prev, goalMinutes: data.quran.minutesDay || 15 }));
                }
                if (data.dikar && Array.isArray(data.dikar)) {
                    const totalGoal = data.dikar.reduce((sum, dhikr) => sum + (dhikr.counter || 0), 0);
                    setDhikrStats(prev => ({ ...prev, totalGoal }));
                    FirebaseService.getDhikrProgress()
                        .then((dhikrProgress) => {
                            // Cap each dhikr at its own target to prevent overflow counting
                            const totalCompleted = data.dikar.reduce((sum, item) => {
                                return sum + Math.min(dhikrProgress[item.word] || 0, item.counter || 0);
                            }, 0);
                            setDhikrStats(prev => ({ ...prev, totalCompleted }));
                        })
                        .catch(e => setDhikrStats(prev => ({ ...prev, totalCompleted: 0 })));
                }
            },
            (error) => console.error('Error listening to onboarding info:', error)
        );

        const unsubscribeQuran = FirebaseService.listenToDailyQuran((stats) => {
            setQuranStats(prev => ({ ...prev, seconds: stats.seconds, streak: stats.streak }));
        });

        const unsubscribeJournal = FirebaseService.listenToDailyJournal((stats) => {
            setJournalStats(stats);
        });

        const unsubscribeProgress = FirebaseService.listenToActivityProgress(
            (progress) => setActivityCompletion(progress),
            (error) => { }
        );

        return () => {
            unsubscribeOnboarding();
            unsubscribeQuran();
            unsubscribeProgress();
            unsubscribePrayer();
            unsubscribeJournal();
        };
    }, []);

    const handleCopyCode = async () => {
        try {
            await Clipboard.setStringAsync(inviteCode);
            Alert.alert('Copied!', 'Invite code copied to clipboard.');
        } catch (e) {
            Alert.alert('Info', `Invite code: ${inviteCode}`);
        }
    };

    const isCreator = circleData?.createdBy === currentUserId;
    const isNamedCircle = circleData?.type === 'named';

    // === Circle Management Handlers ===

    const handleLeaveCircle = () => {
        Alert.alert(
            'Leave Circle',
            `Are you sure you want to leave "${circleData?.name}"? You will need to request to join again.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Leave',
                    style: 'destructive',
                    onPress: async () => {
                        setActionLoading(true);
                        try {
                            await FirebaseService.leaveCircle(circleId);
                            WidgetService.invalidateCircleCache();
                            Alert.alert('Left Circle', 'You have left the circle.');
                            navigation.goBack();
                        } catch (error) {
                            Alert.alert('Error', error.message || 'Failed to leave circle.');
                        } finally {
                            setActionLoading(false);
                        }
                    },
                },
            ]
        );
    };

    const handleDeleteCircle = () => {
        Alert.alert(
            'Delete Circle',
            `Are you sure you want to permanently delete "${circleData?.name}"? This will remove all members and cannot be undone.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        setActionLoading(true);
                        try {
                            await FirebaseService.deleteCircle(circleId);
                            WidgetService.invalidateCircleCache();
                            Alert.alert('Circle Deleted', 'The circle has been permanently deleted.');
                            navigation.goBack();
                        } catch (error) {
                            Alert.alert('Error', error.message || 'Failed to delete circle.');
                        } finally {
                            setActionLoading(false);
                        }
                    },
                },
            ]
        );
    };

    const handleRemoveMember = (member) => {
        Alert.alert(
            'Remove Member',
            `Are you sure you want to remove ${member.name} from the circle?`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Remove',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            await FirebaseService.removeMember(circleId, member.id);
                            setMembers(prev => prev.filter(m => m.id !== member.id));
                            setChallengeParticipants(prev => prev.filter(uid => uid !== member.userId));
                            WidgetService.invalidateCircleCache();
                            // Refresh group stats + ring averages so UI updates immediately
                            Promise.all([
                                FirebaseService.getCircleMemberActivityStats(circleId),
                                FirebaseService.getCircleMemberRingAverages(circleId),
                            ]).then(([stats, averages]) => {
                                setMemberActivityStats(stats);
                                setCircleRingAverages(averages);
                            }).catch(() => { });
                        } catch (error) {
                            Alert.alert('Error', error.message || 'Failed to remove member.');
                        }
                    },
                },
            ]
        );
    };

    const handleApproveRequest = async (member) => {
        // Optimistic UI Update
        setPendingMembers(prev => prev.filter(m => m.id !== member.id));
        setMembers(prev => [...prev, { ...member, status: 'approved' }]);
        setCircleData(prev => prev ? { ...prev, memberCount: (prev.memberCount || members.length) + 1 } : prev);

        try {
            await FirebaseService.approveJoinRequest(circleId, member.id);
            WidgetService.invalidateCircleCache();
            // Refresh group stats + ring averages so UI updates immediately
            Promise.all([
                FirebaseService.getCircleMemberActivityStats(circleId),
                FirebaseService.getCircleMemberRingAverages(circleId),
            ]).then(([stats, averages]) => {
                setMemberActivityStats(stats);
                setCircleRingAverages(averages);
            }).catch(() => { });
        } catch (error) {
            // Revert on error
            setPendingMembers(prev => [...prev, member]);
            setMembers(prev => prev.filter(m => m.id !== member.id));
            setCircleData(prev => prev ? { ...prev, memberCount: Math.max(0, (prev.memberCount || members.length) - 1) } : prev);
            Alert.alert('Error', error.message || 'Failed to approve request.');
        }
    };

    const handleDeclineRequest = async (member) => {
        Alert.alert(
            'Decline Request',
            `Decline ${member.name}'s request to join?`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Decline',
                    style: 'destructive',
                    onPress: async () => {
                        // Optimistic UI Update
                        setPendingMembers(prev => prev.filter(m => m.id !== member.id));
                        try {
                            await FirebaseService.declineJoinRequest(circleId, member.id);
                        } catch (error) {
                            // Revert on error
                            setPendingMembers(prev => [...prev, member]);
                            Alert.alert('Error', error.message || 'Failed to decline request.');
                        }
                    },
                },
            ]
        );
    };

    const handleShareInvite = async () => {
        try {
            await Share.share({
                message: `Assalamu Alaikum! 🌙\n\nJoin my circle "${circleData?.name}" on AJR app!\n\n📋 Invite Code: ${inviteCode}\n\nOpen the AJR app → My Circle → Join Circle → paste the code above.\n\nDownload AJR: https://apps.apple.com/app/ajr-deen-accountability/id6758246710`,
            });
        } catch (e) {
            console.error('Share error:', e);
        }
    };

    const handleOptionsPress = () => {
        if (isCreator) {
            Alert.alert(
                'Circle Options',
                null,
                [
                    { text: 'Share Invite', onPress: handleShareInvite },
                    { text: 'Delete Circle', style: 'destructive', onPress: handleDeleteCircle },
                    { text: 'Cancel', style: 'cancel' },
                ]
            );
        } else {
            Alert.alert(
                'Circle Options',
                null,
                [
                    { text: 'Share Invite', onPress: handleShareInvite },
                    { text: 'Leave Circle', style: 'destructive', onPress: handleLeaveCircle },
                    { text: 'Cancel', style: 'cancel' },
                ]
            );
        }
    };

    // Activity stats config for Group Stats section
    const activityStatsConfig = [
        {
            key: 'prayers',
            icon: 'moon-outline',
            label: 'prayed today',
            iconColor: colors.rings.layer1 || '#4CAF50',
        },
        {
            key: 'quran',
            icon: 'book-outline',
            label: 'read Quran',
            iconColor: colors.rings.layer2 || '#2196F3',
        },
        {
            key: 'dhikr',
            icon: 'heart-outline',
            label: 'recited Dhikr',
            iconColor: colors.rings.layer3 || '#FF9800',
        },
        {
            key: 'journaling',
            icon: 'pencil-outline',
            label: 'did Journaling',
            iconColor: colors.rings.innerCircle || '#9C27B0',
        },
    ];

    const intentions = ['Gratitude', 'Patience', 'Trust', 'Presence', 'Other'];

    const toggleIntention = (intention) => {
        if (selectedIntentions.includes(intention)) {
            setSelectedIntentions(selectedIntentions.filter(i => i !== intention));
        } else {
            setSelectedIntentions([...selectedIntentions, intention]);
        }
    };

    if (loading) {
        return (
            <LinearGradient
                colors={[colors.homeGradient.top, colors.homeGradient.bottom]}
                locations={[0, 1]}
                style={styles.container}
            >
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                    <ActivityIndicator size="large" color={colors.primary.sage} />
                </View>
            </LinearGradient>
        );
    }

    return (
        <LinearGradient
            colors={[colors.homeGradient.top, colors.homeGradient.bottom]}
            locations={[0, 1]}
            style={styles.container}
        >
            <ScrollView
                style={styles.scrollView}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                {/* Header */}
                <View style={styles.header}>
                    <TouchableOpacity
                        style={styles.backButton}
                        onPress={() => navigation.goBack()}
                    >
                        <Ionicons name="arrow-back" size={24} color={colors.text.black} />
                    </TouchableOpacity>

                    <Text style={styles.headerTitle}>My Circle</Text>

                    <TouchableOpacity
                        style={styles.backButton}
                        onPress={handleOptionsPress}
                    >
                        <Ionicons name="ellipsis-vertical" size={22} color={colors.text.black} />
                    </TouchableOpacity>
                </View>

                {/* Stats Row */}
                <View style={styles.statsRow}>
                    <StatCard icon="people-outline" value={circleData?.memberCount || members.length} label="Members" />
                    <StatCard icon="calendar-outline" value={streak} label="Day Streak" />
                    {/* <StatCard icon="checkmark-circle-outline" value={`${circle.progress}%`} label="Complete" /> */}
                </View>

                {/* Daily Ramadan Challenge (in Ramadan, instead of the Weekly Challenge) */}
                {ramadanChallenge && (
                    <View style={styles.section}>
                        <RamadanChallengeCard
                            challenge={ramadanChallenge}
                            members={members}
                            currentUserId={currentUserId}
                            expanded={openSections.ramadan}
                            onToggle={() => toggleSection('ramadan')}
                        />
                    </View>
                )}

                {/* Pending Requests (Creator only) */}
                {isCreator && pendingMembers.length > 0 && (
                    <View style={styles.section}>
                        <View style={styles.memberCard}>
                            <View style={styles.pendingHeaderRow}>
                                <Text style={styles.sectionTitle}>Pending Requests</Text>
                                <View style={styles.pendingBadge}>
                                    <Text maxFontSizeMultiplier={1} style={styles.pendingBadgeText}>{pendingMembers.length}</Text>
                                </View>
                            </View>
                            <View style={styles.Divider} />
                            {pendingMembers.map((member, index) => (
                                <View key={member.id || index} style={styles.pendingRequestRow}>
                                    <View style={styles.memberAvatar}>
                                        <Ionicons name="person" size={16} color={colors.primary.sage} />
                                    </View>
                                    <Text style={styles.pendingMemberName}>{member.name}</Text>
                                    <TouchableOpacity
                                        style={styles.approveButton}
                                        onPress={() => handleApproveRequest(member)}
                                    >
                                        <Ionicons name="checkmark" size={16} color="#fff" />
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={styles.declineButton}
                                        onPress={() => handleDeclineRequest(member)}
                                    >
                                        <Ionicons name="close" size={16} color={colors.text.grey} />
                                    </TouchableOpacity>
                                </View>
                            ))}
                        </View>
                    </View>
                )}

                {/* AJR Rings */}
                <View style={styles.section}>
                    <CollapsibleCard
                        title="Today's Group Progress"
                        summary={`${Math.round(circleRingAverages.overall || 0)}% complete`}
                        expanded={openSections.progress}
                        onToggle={() => toggleSection('progress')}
                    >
                        <View
                            style={styles.progressContent}
                            onLayout={(e) => setProgressRowWidth(e.nativeEvent.layout.width)}
                        >
                            <AJRRings
                                size={ringSize}
                                variant="detailed"
                                progress={circleRingAverages.overall}
                                layer1Completed={circleRingAverages.prayers >= 100}
                                layer2Completed={circleRingAverages.quran >= 100}
                                layer3Completed={circleRingAverages.dhikr >= 100}
                                layer1Progress={circleRingAverages.prayers}
                                layer2Progress={circleRingAverages.quran}
                                layer3Progress={circleRingAverages.dhikr}
                                journalingProgress={circleRingAverages.journal}
                                layer1Visible={true}
                                layer2Visible={true}
                                layer3Visible={true}
                                journalingVisible={true}
                            />
                            <View style={styles.legendContainer}>
                                <LegendItem
                                    color={colors.rings.layer1}
                                    label="Prayers"
                                />
                                <LegendItem
                                    color={colors.rings.layer2}
                                    label="Quran"
                                />
                                <LegendItem
                                    color={colors.rings.layer3}
                                    label="Dhikr"
                                />
                                <LegendItem
                                    color={colors.rings.innerCircle}
                                    label="Journal"
                                />
                            </View>
                        </View>
                    </CollapsibleCard>
                </View>

                {/* Group Stats */}
                <View style={styles.section}>
                    <CollapsibleCard
                        title="Group Stats"
                        summary={memberActivityStats
                            ? `${memberActivityStats.prayers?.count || 0} prayed · ${memberActivityStats.quran?.count || 0} Quran · ${memberActivityStats.dhikr?.count || 0} Dhikr · ${memberActivityStats.journaling?.count || 0} Journal`
                            : null}
                        expanded={openSections.stats}
                        onToggle={() => toggleSection('stats')}
                    >
                        {memberActivityStats ? (
                            activityStatsConfig.map((config, index) => {
                                const stat = memberActivityStats[config.key] || { count: 0, members: [] };
                                const isLast = index === activityStatsConfig.length - 1;
                                return (
                                    <View key={config.key}>
                                        <ExpandableGroupStatItem
                                            icon={config.icon}
                                            text={config.label}
                                            iconColor={config.iconColor}
                                            count={stat.count}
                                            members={stat.members}
                                            expanded={expandedStat === config.key}
                                            onToggle={() => toggleExpandStat(config.key)}
                                            isNamed={isNamedCircle}
                                        />

                                        {!isLast && <View style={styles.Divider} />}
                                    </View>
                                );
                            })
                        ) : (
                            <ActivityIndicator size="small" color={colors.primary.sage} style={{ paddingVertical: spacing.md }} />
                        )}
                    </CollapsibleCard>
                </View>

                {/* Encouragement Actions */}
                {/* Encouragement Actions / Nudges */}
                <View style={styles.section}>
                    <CollapsibleCard
                        title="Group Encouragement"
                        summary={nudges.length ? `${nudges.length} ${nudges.length === 1 ? 'nudge' : 'nudges'}` : 'No nudges yet'}
                        expanded={openSections.encouragement}
                        onToggle={() => toggleSection('encouragement')}
                        action={(
                            <TouchableOpacity
                                style={styles.activeBadge}
                                onPress={() => setShowNudgeModal(true)}
                                accessibilityRole="button"
                                accessibilityLabel="Send a nudge"
                            >
                                <Text style={styles.activeBadgeText} numberOfLines={1}>+ Nudge</Text>
                            </TouchableOpacity>
                        )}
                    >

                        {nudges.length > 0 ? (
                            <View style={styles.nudgesList}>
                                {nudges.map((nudge) => {
                                    const isMe = nudge.senderId === auth().currentUser?.uid;
                                    return (
                                        <View key={nudge.id} style={[styles.nudgeBubble, isMe ? styles.nudgeBubbleMe : styles.nudgeBubbleOther]}>
                                            {!isMe && <Text style={styles.nudgeSenderName}>{nudge.senderName}</Text>}
                                            <Text style={styles.nudgeText}>{nudge.message}</Text>
                                        </View>
                                    );
                                })}
                            </View>
                        ) : (
                            <Text style={styles.noNudgesText}>No nudges yet. Be the first to encourage the group!</Text>
                        )}
                    </CollapsibleCard>
                </View>

                {/* Weekly Challenge (outside Ramadan) */}
                {currentChallenge && !ramadanChallenge && (
                    <View style={styles.section}>
                        <CollapsibleCard
                            title="Weekly Challenge"
                            summary={hasJoinedChallenge ? `Joined · ${currentChallenge.Title}` : currentChallenge.Title}
                            expanded={openSections.weekly}
                            onToggle={() => toggleSection('weekly')}
                        >
                            <View style={styles.challengeContent}>
                                <View style={styles.challengeHeader}>
                                    <View style={styles.challengeIconContainer}>
                                        <Ionicons name="book-outline" size={18} color={colors.primary.sage} />
                                    </View>
                                    <View style={styles.challengeInfo}>
                                        <Text style={styles.challengeTitle}>{currentChallenge.Title}</Text>
                                        <Text style={styles.challengeWeekLabel}>Week {currentChallenge.Week}</Text>
                                    </View>
                                </View>
                                <Text style={styles.challengeGuidance}>{currentChallenge.Guidance}</Text>
                                <View style={styles.challengeTextContainer}>
                                    <Ionicons name="flag-outline" size={14} color={colors.primary.sage} style={{ marginTop: 2 }} />
                                    <Text style={styles.challengeText}>{currentChallenge.Challenge}</Text>
                                </View>
                                <View style={styles.Divider} />
                                <View style={styles.challengeProgressRow}>
                                    <Text style={styles.challengeProgressLabel}>{challengeParticipants.length}/{totalMembers} joined</Text>
                                    <Text style={styles.challengeProgressPercent}>{challengeProgress}%</Text>
                                </View>
                                <View style={styles.challengeProgressBarContainer}>
                                    <View style={[styles.challengeProgressBar, { width: `${challengeProgress}%` }]} />
                                </View>
                                <TouchableOpacity
                                    style={[styles.joinChallengeButton, hasJoinedChallenge && styles.joinedChallengeButton]}
                                    onPress={async () => {
                                        if (hasJoinedChallenge || joiningChallenge) return;
                                        setJoiningChallenge(true);
                                        try {
                                            await FirebaseService.joinWeeklyChallenge(circleId, currentChallengeWeek);
                                            setChallengeParticipants(prev => [...prev, currentUserId]);
                                        } catch (e) {
                                            console.error('Join challenge error:', e);
                                            Alert.alert('Error', 'Failed to join challenge.');
                                        } finally {
                                            setJoiningChallenge(false);
                                        }
                                    }}
                                    disabled={hasJoinedChallenge || joiningChallenge}
                                    activeOpacity={0.7}
                                >
                                    {joiningChallenge ? (
                                        <ActivityIndicator size="small" color={colors.text.dark} />
                                    ) : (
                                        <>
                                            <Ionicons
                                                name={hasJoinedChallenge ? 'checkmark-circle' : 'add-circle-outline'}
                                                size={16}
                                                color={hasJoinedChallenge ? '#11B468' : colors.text.dark}
                                            />
                                            <Text style={[styles.joinChallengeText, hasJoinedChallenge && styles.joinedChallengeText]}>
                                                {hasJoinedChallenge ? 'Joined' : 'Join Challenge'}
                                            </Text>
                                        </>
                                    )}
                                </TouchableOpacity>
                            </View>
                        </CollapsibleCard>
                    </View>
                )}

                {/* What intention are you holding this week? */}
                {/* <View style={styles.section}>
                    <View style={styles.intentionCard}>
                        <Text style={styles.intentionTitle}>What intention are you holding this week?</Text>
                        <View style={styles.intentionChipsContainer}>
                            {intentions.map((intention, index) => (
                                <IntentionChip
                                    key={index}
                                    text={intention}
                                    selected={selectedIntentions.includes(intention)}
                                    onPress={() => toggleIntention(intention)}
                                />
                            ))}
                        </View>
                    </View>
                </View> */}



                {/* Member List */}
                <View style={styles.section}>
                    <CollapsibleCard
                        title="Member List"
                        summary={`${members.length} ${members.length === 1 ? 'member' : 'members'}`}
                        expanded={openSections.members}
                        onToggle={() => toggleSection('members')}
                    >
                        {members.map((member, index) => (
                            <MemberRow
                                key={member.id || index}
                                name={member.name}
                                role={member.role}
                                isCreator={isCreator}
                                onRemove={() => handleRemoveMember(member)}
                            />
                        ))}
                    </CollapsibleCard>
                </View>

                {/* Invite Friends Button */}
                <TouchableOpacity style={styles.inviteButton} onPress={handleInviteFriends}>
                    <Text style={styles.inviteButtonText}>Invite Friends</Text>
                    <Ionicons name="share-social" size={20} color={colors.text.primary} />
                </TouchableOpacity>

                {/* Share Invite Link Modal */}
                <Modal
                    visible={showInviteModal}
                    transparent={true}
                    animationType="fade"
                    onRequestClose={() => setShowInviteModal(false)}
                >
                    <TouchableOpacity
                        style={styles.modalOverlay}
                        activeOpacity={1}
                        onPress={() => setShowInviteModal(false)}
                    >
                        <View style={styles.modalContainer}>
                            <Text style={styles.modalTitle}>Share Invite Link</Text>
                            <Text style={styles.modalSubtitle}>Share Invite Link</Text>

                            <Text style={styles.modalInputLabel}>Link</Text>
                            <View style={styles.modalLinkContainer}>
                                <Ionicons name="link-outline" size={18} color={colors.text.grey} />
                                <Text style={styles.modalLinkText}>{inviteCode}</Text>
                            </View>

                            <TouchableOpacity
                                style={styles.modalCopyButton}
                                onPress={handleCopyCode}
                            >
                                <Text style={styles.modalCopyText}>Copy Code</Text>
                                <Ionicons name="copy-outline" size={18} color={colors.text.primary} />
                            </TouchableOpacity>
                        </View>
                    </TouchableOpacity>
                </Modal>

                {/* Footer Message */}
                {/* <View style={styles.footerContainer}>
                    <View style={styles.footerIconContainer}>
                        <Image
                            source={require('../../../assets/images/habits.png')}
                            style={styles.footerIcon}
                            resizeMode="contain"
                        />
                    </View>
                    <Text style={styles.footerText}>
                        Every effort counts. May Allah accept from all of us.
                    </Text>
                </View> */}

                {/* Nudge Selection Modal */}
                <Modal
                    visible={showNudgeModal}
                    transparent={true}
                    animationType="slide"
                    onRequestClose={() => setShowNudgeModal(false)}
                >
                    <View style={styles.nudgeModalOverlay}>
                        <View style={styles.nudgeModalContainer}>
                            <View style={styles.nudgeModalHeader}>
                                <Text style={styles.nudgeModalTitle}>Send Encouragement</Text>
                                <TouchableOpacity onPress={() => setShowNudgeModal(false)}>
                                    <Ionicons name="close" size={24} color={colors.text.black} />
                                </TouchableOpacity>
                            </View>
                            <Text style={styles.nudgeModalSubtitle}>Choose a message to send to the group</Text>

                            {NUDGE_OPTIONS.map((option, index) => (
                                <TouchableOpacity
                                    key={index}
                                    style={styles.nudgeOptionBtn}
                                    onPress={() => handleSendNudge(option)}
                                    disabled={sendingNudge}
                                >
                                    <Text style={styles.nudgeOptionText}>{option}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    </View>
                </Modal>

            </ScrollView>
        </LinearGradient>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
    },
    scrollView: {
        flex: 1,
    },
    scrollContent: {
        paddingHorizontal: horizontalPadding,
        paddingTop: screenHeight * 0.06,
        paddingBottom: spacing.xxl * 1.75,
    },
    // Header
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: spacing.lg,
    },
    backButton: {
        width: wpx(40),
        height: hpx(40),
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        fontSize: rfs(20),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },

    // Stats Row
    statsRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: spacing.md,
    },
    statCard: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.xs,
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.lg,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
        paddingVertical: spacing.sm,
        paddingHorizontal: spacing.sm,
        marginHorizontal: spacing.xxs,
    },
    statValue: {
        fontSize: rfs(17),
        fontWeight: typography.fontWeight.bold,
        color: colors.text.black,
    },
    statLabel: {
        fontSize: typography.fontSize.xs,
        color: colors.text.grey,
        flexShrink: 1,
    },
    // Section
    section: {
        marginBottom: spacing.md,
    },
    sectionTitle: {
        fontSize: rfs(17),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        marginBottom: spacing.md,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    // Progress Card
    Divider: {
        height: hpx(1),
        backgroundColor: colors.border.grey,
        marginBottom: spacing.sm,
        marginHorizontal: spacing.xxs
    },
    progressContent: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: spacing.xs,
        gap: spacing.md,
    },
    legendContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'flex-start',
        padding: spacing.xs,
    },
    legendItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: spacing.xs,
        marginBottom: spacing.xs,
        flexWrap: 'nowrap',
        width: '100%',
    },
    legendDot: {
        width: wpx(12),
        height: hpx(12),
        borderRadius: wpx(6),
        marginRight: spacing.sm,
    },
    legendText: {
        fontSize: rfs(12),
        color: colors.text.black,
        flexShrink: 1,
    },
    legendTextInactive: {
        color: colors.text.grey,
    },
    // Group Stats Card
    groupStatItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: spacing.sm + 2,
        // borderBottomWidth: wpx(1),
        // borderBottomColor: colors.border.light,
    },
    groupStatIconCircle: {
        width: wpx(32),
        height: hpx(32),
        borderRadius: wpx(16),
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: spacing.sm,
    },
    groupStatTextContainer: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: wpx(4),
    },
    groupStatCount: {
        fontSize: rfs(17),
        fontWeight: typography.fontWeight.bold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    groupStatText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.dark,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    expandedMemberList: {
        paddingLeft: wpx(44),
        paddingBottom: spacing.sm,
    },
    expandedMemberRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: spacing.xxs + 2,
    },
    expandedMemberDot: {
        width: wpx(6),
        height: hpx(6),
        borderRadius: wpx(3),
        backgroundColor: colors.primary.sage,
        marginRight: spacing.sm,
    },
    expandedMemberName: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    // Encouragement Card
    chipsContainer: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: spacing.sm,
    },
    encouragementChip: {
        backgroundColor: colors.cards.mint,
        borderRadius: borderRadius.sm,
        paddingVertical: spacing.xs,
        paddingHorizontal: spacing.md,
        borderWidth: wpx(1),
        borderColor: colors.border.grey,
    },
    encouragementChipText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.dark,
    },
    // Challenge Card
    challengeHeaderRow: {
        flexDirection: 'row',
        flexWrap: 'wrap', // with large system text the action moves to its own line
        justifyContent: 'space-between',
        alignItems: 'center',
        columnGap: spacing.sm,
    },
    headerRowTitle: {
        flexShrink: 1,
    },
    headerRowAction: {
        flexShrink: 0,
        marginBottom: spacing.md, // same as sectionTitle so both align when wrapped
    },
    challengeContent: {
        marginTop: spacing.xs,
    },
    challengeHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: spacing.md,
    },
    challengeIconContainer: {
        width: wpx(36),
        height: hpx(36),
        borderRadius: wpx(8),
        backgroundColor: colors.cards.mint,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: spacing.sm,
    },
    challengeInfo: {
        flex: 1,
    },
    challengeTitle: {
        fontSize: rfs(16),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        marginBottom: hpx(2),
    },
    challengeWeekLabel: {
        fontSize: typography.fontSize.xs,
        color: colors.text.grey,
    },
    challengeGuidance: {
        fontSize: rfs(13),
        color: colors.text.dark,
        lineHeight: rfs(20),
        marginBottom: spacing.md,
    },
    challengeTextContainer: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        backgroundColor: colors.cards.mint,
        borderRadius: borderRadius.lg,
        padding: spacing.sm,
        marginBottom: spacing.md,
        gap: spacing.xs,
    },
    challengeText: {
        flex: 1,
        fontSize: rfs(13),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        lineHeight: rfs(20),
    },
    activeBadge: {
        backgroundColor: colors.cards.mint,
        borderRadius: borderRadius.sm,
        paddingVertical: spacing.xxs,
        paddingHorizontal: spacing.xs,
    },
    activeBadgeText: {
        fontSize: typography.fontSize.xs,
        fontWeight: typography.fontWeight.medium,
        color: '#11B468',
    },
    challengeProgressRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: spacing.xs,
    },
    challengeProgressLabel: {
        fontSize: typography.fontSize.xs,
        color: colors.text.grey,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    challengeProgressPercent: {
        fontSize: typography.fontSize.xs,
        fontWeight: typography.fontWeight.medium,
        color: colors.text.grey,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    challengeProgressBarContainer: {
        height: hpx(6),
        backgroundColor: colors.border.light,
        borderRadius: wpx(3),
        overflow: 'hidden',
        marginBottom: spacing.md,
    },
    challengeProgressBar: {
        height: '100%',
        backgroundColor: colors.primary.sage,
        borderRadius: wpx(3),
    },
    joinChallengeButton: {
        flexDirection: 'row',
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.lg,
        borderWidth: wpx(1.5),
        borderColor: colors.border.grey,
        paddingVertical: spacing.sm,
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.xs,
    },
    joinedChallengeButton: {
        borderColor: '#11B468',
        backgroundColor: '#11B46810',
    },
    joinChallengeText: {
        fontSize: typography.fontSize.sm,
        fontWeight: typography.fontWeight.medium,
        color: colors.text.dark,
    },
    joinedChallengeText: {
        color: '#11B468',
    },
    // Intention Card
    intentionCard: {
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.xl,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
        padding: spacing.md,
    },
    intentionTitle: {
        fontSize: rfs(16),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        marginBottom: spacing.md,
    },
    intentionChipsContainer: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: spacing.sm,
    },
    intentionChip: {
        backgroundColor: colors.text.primary,
        borderRadius: borderRadius.sm,
        paddingVertical: spacing.xs,
        paddingHorizontal: spacing.md,
        borderWidth: wpx(1),
        borderColor: colors.border.grey,
    },
    intentionChipSelected: {
        backgroundColor: colors.cards.mint,
        borderColor: colors.primary.sage,
    },
    intentionChipText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.dark,
    },
    intentionChipTextSelected: {
        color: colors.primary.darkSage,
        fontWeight: typography.fontWeight.medium,
    },
    // Member Card
    memberCard: {
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.xl,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
        padding: spacing.md,
    },
    memberRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: spacing.sm,
    },
    memberAvatar: {
        width: wpx(32),
        height: hpx(32),
        borderRadius: wpx(16),
        backgroundColor: colors.primary.light,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: spacing.sm,
    },
    memberName: {
        fontSize: typography.fontSize.sm,
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    showMoreButton: {
        paddingVertical: spacing.sm,
        alignItems: 'center',
    },
    showMoreText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
    },
    // Invite Button
    inviteButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.button.primary,
        borderRadius: borderRadius.lg,
        paddingVertical: spacing.md,
        marginBottom: spacing.xxl,
        gap: spacing.xs,
    },
    inviteButtonText: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.primary,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    // Footer
    footerContainer: {
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        padding: spacing.md,
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.xl,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
    },
    footerIconContainer: {
        width: wpx(32),
        height: hpx(32),
        borderRadius: wpx(8),
        backgroundColor: colors.cards.mint,
        alignItems: 'center',
        justifyContent: 'center',
    },
    footerIcon: {
        width: wpx(20),
        height: hpx(20),
    },
    footerText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.dark,
        flex: 1,
    },
    // Share Invite Link Modal Styles
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: spacing.lg,
    },
    modalContainer: {
        backgroundColor: '#fff',
        borderRadius: borderRadius.xl,
        padding: spacing.lg,
        width: '100%',
        maxWidth: wpx(340),
    },
    modalTitle: {
        fontSize: rfs(20),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        textAlign: 'center',
        marginBottom: spacing.xs,
    },
    modalSubtitle: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        textAlign: 'center',
        marginBottom: spacing.lg,
    },
    modalInputLabel: {
        fontSize: typography.fontSize.sm,
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        marginBottom: spacing.xs,
    },
    modalLinkContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.lg,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.md,
        marginBottom: spacing.lg,
        borderWidth: wpx(1),
        borderColor: colors.border.light,
    },
    modalLinkText: {
        flex: 1,
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        marginLeft: spacing.sm,
    },
    modalCopyButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.button.primary,
        borderRadius: borderRadius.lg,
        paddingVertical: spacing.md,
        gap: spacing.xs,
    },
    modalCopyText: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.primary,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    // Admin Badge & Member Management
    adminBadge: {
        backgroundColor: colors.cards.mint,
        borderRadius: borderRadius.sm,
        paddingVertical: hpx(2),
        paddingHorizontal: spacing.xs,
        marginLeft: spacing.xs,
    },
    adminBadgeText: {
        fontSize: rfs(10),
        fontWeight: typography.fontWeight.medium,
        color: colors.primary.sage,
    },
    removeMemberButton: {
        marginLeft: 'auto',
        padding: spacing.xxs,
    },
    // Pending Requests
    pendingHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: spacing.md,
    },
    pendingBadge: {
        backgroundColor: '#FF6B6B20',
        borderRadius: wpx(12),
        width: wpx(24),
        height: hpx(24),
        alignItems: 'center',
        justifyContent: 'center',
    },
    pendingBadgeText: {
        fontSize: rfs(12),
        fontWeight: typography.fontWeight.bold,
        color: '#FF6B6B',
    },
    pendingRequestRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: spacing.sm,
    },
    pendingMemberName: {
        fontSize: typography.fontSize.sm,
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        flex: 1,
    },
    approveButton: {
        width: wpx(32),
        height: hpx(32),
        borderRadius: wpx(16),
        backgroundColor: colors.primary.sage,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: spacing.xs,
    },
    declineButton: {
        width: wpx(32),
        height: hpx(32),
        borderRadius: wpx(16),
        backgroundColor: colors.border.light,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: spacing.xs,
    },
    // Nudges
    nudgesList: {
        marginTop: spacing.sm,
        gap: spacing.sm,
    },
    noNudgesText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        textAlign: 'center',
        marginVertical: spacing.md,
    },
    nudgeBubble: {
        padding: spacing.md,
        borderRadius: borderRadius.lg,
        maxWidth: '85%',
    },
    nudgeBubbleMe: {
        backgroundColor: colors.cards.mint,
        alignSelf: 'flex-end',
        borderBottomRightRadius: wpx(4),
    },
    nudgeBubbleOther: {
        backgroundColor: '#f0f0f0',
        alignSelf: 'flex-start',
        borderBottomLeftRadius: wpx(4),
    },
    nudgeSenderName: {
        fontSize: rfs(11),
        color: colors.text.grey,
        marginBottom: hpx(2),
        fontWeight: typography.fontWeight.medium,
    },
    nudgeText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.black,
    },
    nudgeModalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
    },
    nudgeModalContainer: {
        backgroundColor: '#fff',
        borderTopLeftRadius: borderRadius.xl,
        borderTopRightRadius: borderRadius.xl,
        padding: spacing.lg,
        paddingBottom: spacing.xxl * 2,
    },
    nudgeModalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: spacing.xs,
    },
    nudgeModalTitle: {
        fontSize: rfs(20),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    nudgeModalSubtitle: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        marginBottom: spacing.lg,
    },
    nudgeOptionBtn: {
        backgroundColor: colors.primary.light,
        borderWidth: wpx(1.5),
        borderColor: colors.border.light,
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        marginBottom: spacing.md,
    },
    nudgeOptionText: {
        fontSize: typography.fontSize.md,
        color: colors.text.dark,
        fontWeight: typography.fontWeight.medium,
    },
});

export default CircleDetailScreen;
