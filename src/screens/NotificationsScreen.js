import React, { useState, useEffect, useCallback } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Switch,
    ScrollView,
    Dimensions,
    Image,
    ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, borderRadius } from '../theme';
import FirebaseService from '../services/FirebaseService';
import NotificationService from '../services/NotificationService';
import StorageService from '../services/StorageService';
import NotificationPermissionModal from '../components/NotificationPermissionModal';
import NotificationHealthBanner from '../components/NotificationHealthBanner';

import fajrIcon from '../../assets/images/fajr.png';
import duhurIcon from '../../assets/images/duhur.png';
import asrIcon from '../../assets/images/asr.png';
import maghribIcon from '../../assets/images/mughrib.png';
import ishaIcon from '../../assets/images/isha.png';
import { wp, hp, fs as rfs, wpx, hpx } from '../utils/responsive';

const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
const isSmallDevice = screenWidth < 375;
const horizontalPadding = isSmallDevice ? spacing.md : spacing.lg;

const prayers = [
    { id: 'fajr', dbKey: 'fajr', name: 'Fajr', icon: fajrIcon },
    { id: 'duhur', dbKey: 'dhuhr', name: 'Duhur', icon: duhurIcon },
    { id: 'asr', dbKey: 'asr', name: 'Asr', icon: asrIcon },
    { id: 'maghrib', dbKey: 'maghrib', name: 'Maghrib', icon: maghribIcon },
    { id: 'isha', dbKey: 'isha', name: 'Isha', icon: ishaIcon },
];

const SOUND_MODES = [
    { id: 'athan', label: 'Athan', icon: 'volume-high-outline', description: 'Athan call' },
    { id: 'beep', label: 'Beep', icon: 'notifications-outline', description: 'Short beep' },
    { id: 'vibration', label: 'Vibration', icon: 'phone-portrait-outline', description: 'Vibrate only' },
    { id: 'silent', label: 'Silent', icon: 'volume-mute-outline', description: 'Visual only' },
];

const NEXT_PRAYER_MAP = {
    fajr: 'Dhuhr',
    duhur: 'Asr',
    asr: 'Maghrib',
    maghrib: 'Isha',
    isha: 'Fajr',
};

const DEFAULT_SETTINGS = {
    fajr: { enabled: false, soundMode: 'athan', reminderEnabled: false },
    duhur: { enabled: false, soundMode: 'athan', reminderEnabled: false },
    asr: { enabled: false, soundMode: 'athan', reminderEnabled: false },
    maghrib: { enabled: false, soundMode: 'athan', reminderEnabled: false },
    isha: { enabled: false, soundMode: 'athan', reminderEnabled: false },
    sunrise: {}, // { enabled } once the user chooses; until then it follows the prayers
};

// ── Per-Prayer Expandable Card ──────────────────────────────────────────────
const PrayerCard = ({ prayer, settings, onSettingChange }) => {
    const isEnabled = settings.enabled;
    const currentMode = SOUND_MODES.find(m => m.id === settings.soundMode) || SOUND_MODES[0];
    const nextPrayer = NEXT_PRAYER_MAP[prayer.id];

    const cycleSoundMode = () => {
        const currentIndex = SOUND_MODES.findIndex(m => m.id === settings.soundMode);
        const nextIndex = (currentIndex + 1) % SOUND_MODES.length;
        onSettingChange(prayer.id, 'soundMode', SOUND_MODES[nextIndex].id);
    };

    return (
        <View style={styles.prayerCard}>
            {/* Header row: icon, name, enable switch */}
            <View style={styles.prayerHeader}>
                <Image source={prayer.icon} style={styles.prayerIcon} resizeMode="contain" />
                <Text style={styles.prayerName}>{prayer.name}</Text>
                <View style={styles.prayerControls}>
                    <Switch
                        value={isEnabled}
                        onValueChange={(value) => onSettingChange(prayer.id, 'enabled', value)}
                        trackColor={{ false: '#E0E0E0', true: colors.primary.sage }}
                        thumbColor="#FFFFFF"
                        ios_backgroundColor="#E0E0E0"
                    />
                </View>
            </View>

            {/* Expanded settings when enabled */}
            {isEnabled && (
                <View style={styles.prayerDetails}>
                    {/* Sound Mode */}
                    <View style={styles.settingRow}>
                        <View style={styles.settingTextContainer}>
                            <Text style={styles.settingLabel}>Sound Mode</Text>
                            <Text style={styles.settingSubtext}>{currentMode.description}</Text>
                        </View>
                        <TouchableOpacity
                            style={styles.soundModeButton}
                            onPress={cycleSoundMode}
                            activeOpacity={0.7}
                        >
                            <Ionicons name={currentMode.icon} size={17} color="#FFFFFF" />
                            <Text style={styles.soundModeButtonText}>{currentMode.label}</Text>
                        </TouchableOpacity>
                    </View>

                    {/* 20-min Reminder */}
                    <View style={styles.settingRow}>
                        <View style={styles.settingTextContainer}>
                            <Text style={styles.settingLabel}>20-min Reminder</Text>
                            <Text style={styles.settingSubtext}>Alert when 20 min left for {prayer.name}</Text>
                        </View>
                        <Switch
                            value={settings.reminderEnabled}
                            onValueChange={(value) => onSettingChange(prayer.id, 'reminderEnabled', value)}
                            trackColor={{ false: '#E0E0E0', true: colors.primary.sage }}
                            thumbColor="#FFFFFF"
                            ios_backgroundColor="#E0E0E0"
                        />
                    </View>
                </View>
            )}
        </View>
    );
};

// ── Sunrise card: on/off only — always the beep sound, no reminder ──────────
const SunriseCard = ({ enabled, onChange }) => (
    <View style={styles.prayerCard}>
        <View style={styles.prayerHeader}>
            <View style={styles.sunriseIconBox}>
                <Ionicons name="partly-sunny-outline" size={20} color="#6F806F" />
            </View>
            <View style={styles.sunriseText}>
                <Text style={styles.prayerNameInline}>Sunrise</Text>
                <Text style={styles.settingSubtext}>Beep when the sun rises (Fajr time ends)</Text>
            </View>
            <View style={styles.prayerControls}>
                <Switch
                    value={enabled}
                    onValueChange={onChange}
                    trackColor={{ false: '#E0E0E0', true: colors.primary.sage }}
                    thumbColor="#FFFFFF"
                    ios_backgroundColor="#E0E0E0"
                    accessibilityLabel="Sunrise notification"
                />
            </View>
        </View>
    </View>
);

// ── White Days card: a reminder the evening before the 13th of each month ────
const WhiteDaysCard = ({ enabled, onChange }) => (
    <View style={styles.prayerCard}>
        <View style={styles.prayerHeader}>
            <View style={styles.sunriseIconBox}>
                <Ionicons name="moon-outline" size={20} color="#6F806F" />
            </View>
            <View style={styles.sunriseText}>
                <Text style={styles.prayerNameInline}>White Days</Text>
                <Text style={styles.settingSubtext}>Reminder at 7 pm the evening before the 13th, 14th and 15th of each Islamic month (not in Ramadan)</Text>
            </View>
            <View style={styles.prayerControls}>
                <Switch
                    value={enabled}
                    onValueChange={onChange}
                    trackColor={{ false: '#E0E0E0', true: colors.primary.sage }}
                    thumbColor="#FFFFFF"
                    ios_backgroundColor="#E0E0E0"
                    accessibilityLabel="White Days reminder"
                />
            </View>
        </View>
    </View>
);

// ── Main Screen ─────────────────────────────────────────────────────────────
const NotificationsScreen = ({ navigation, route }) => {
    const source = route?.params?.source || 'home';

    const [prayerSettings, setPrayerSettings] = useState(DEFAULT_SETTINGS);
    const [loading, setLoading] = useState(true);
    const [showPermModal, setShowPermModal] = useState(false);
    const [healthKey, setHealthKey] = useState(0); // bump to re-check the phone settings warning
    const [whiteDaysOn, setWhiteDaysOn] = useState(true);

    useEffect(() => {
        NotificationService.isWhiteDaysReminderOn().then(setWhiteDaysOn).catch(() => { });
    }, []);

    const handleWhiteDaysChange = (value) => {
        setWhiteDaysOn(value);
        NotificationService.setWhiteDaysReminder(value).catch(() => { });
    };

    useEffect(() => {
        const loadSettings = async () => {
            try {
                const info = await FirebaseService.getOnboardingInfo();
                const prayer = info?.prayer || {};
                const globalSoundMode = prayer.soundMode || 'athan';

                const parsePrayer = (val, fallbackSound) => {
                    if (val && typeof val === 'object') {
                        return {
                            enabled: val.enabled ?? false,
                            soundMode: val.soundMode || fallbackSound,
                            reminderEnabled: val.reminderEnabled ?? false,
                        };
                    }
                    return { enabled: val ?? false, soundMode: fallbackSound, reminderEnabled: false };
                };

                setPrayerSettings({
                    fajr: parsePrayer(prayer.fajr, globalSoundMode),
                    duhur: parsePrayer(prayer.dhuhr, globalSoundMode),
                    asr: parsePrayer(prayer.asr, globalSoundMode),
                    maghrib: parsePrayer(prayer.maghrib, globalSoundMode),
                    isha: parsePrayer(prayer.isha, globalSoundMode),
                    sunrise: typeof prayer.sunrise?.enabled === 'boolean' ? { enabled: prayer.sunrise.enabled } : {},
                });
            } catch (err) {
                console.error('NotificationsScreen: failed to load prayer settings', err);
            } finally {
                setLoading(false);
            }
        };

        loadSettings();
    }, []);

    const saveToDb = useCallback(async (updatedSettings) => {
        try {
            // Start the account save (applied to Firestore's local copy at once) but
            // don't wait for the server: offline it only completes once back online.
            const accountSave = FirebaseService.savePrayerSettings({
                fajr: { enabled: updatedSettings.fajr.enabled, soundMode: updatedSettings.fajr.soundMode, reminderEnabled: updatedSettings.fajr.reminderEnabled },
                dhuhr: { enabled: updatedSettings.duhur.enabled, soundMode: updatedSettings.duhur.soundMode, reminderEnabled: updatedSettings.duhur.reminderEnabled },
                asr: { enabled: updatedSettings.asr.enabled, soundMode: updatedSettings.asr.soundMode, reminderEnabled: updatedSettings.asr.reminderEnabled },
                maghrib: { enabled: updatedSettings.maghrib.enabled, soundMode: updatedSettings.maghrib.soundMode, reminderEnabled: updatedSettings.maghrib.reminderEnabled },
                isha: { enabled: updatedSettings.isha.enabled, soundMode: updatedSettings.isha.soundMode, reminderEnabled: updatedSettings.isha.reminderEnabled },
                sunrise: updatedSettings.sunrise,
                soundMode: updatedSettings.fajr.soundMode, // backward compat global key
            });
            accountSave.catch(() => { }); // reported below; avoid an early unhandled-rejection warning

            // Times are calculated on the device from the saved location;
            // cached timings are only a fallback when no location is saved.
            const fullData = await StorageService.getFullTimings();
            await NotificationService.schedulePrayerNotifications(
                {
                    fajr: updatedSettings.fajr,
                    dhuhr: updatedSettings.duhur,  // NotificationService expects 'dhuhr' key
                    asr: updatedSettings.asr,
                    maghrib: updatedSettings.maghrib,
                    isha: updatedSettings.isha,
                    sunrise: updatedSettings.sunrise,
                },
                fullData?.timings,
                fullData?.timezone
            );
            setHealthKey((k) => k + 1); // re-check the phone settings warning
            await accountSave;
        } catch (err) {
            console.error('NotificationsScreen: failed to save prayer settings', err);
        }
    }, []);

    const handleSettingChange = async (prayerId, setting, value) => {
        if (setting === 'enabled' && value === true) {
            const granted = await NotificationService.requestPermissions();
            if (!granted) {
                setShowPermModal(true);
                return;
            }
        }
        const updated = {
            ...prayerSettings,
            [prayerId]: { ...prayerSettings[prayerId], [setting]: value },
        };
        setPrayerSettings(updated);
        saveToDb(updated);
    };

    return (
        <View style={[styles.container, { backgroundColor: colors.primary.light }]}>
            <View style={{ flex: 1 }}>
                <ScrollView
                    style={styles.scrollView}
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={false}
                >
                    {/* ── Header ── */}
                    <View style={styles.header}>
                        <TouchableOpacity
                            style={styles.backButton}
                            onPress={() => navigation.goBack()}
                            activeOpacity={0.7}
                        >
                            <Ionicons name="arrow-back" size={24} color={colors.text.black} />
                        </TouchableOpacity>
                        <View style={styles.headerCenter}>
                            <Text style={styles.headerTitle}>Notifications</Text>
                        </View>
                        <View style={{ width: 40 }} />
                    </View>

                    {/* ── Subtitle ── */}
                    <Text style={styles.subtitle}>
                        Choose which prayers to receive notifications for and customize the sound for each
                    </Text>

                    {/* ── Warns if phone settings block prayer notifications ── */}
                    <NotificationHealthBanner refreshKey={healthKey} />

                    {/* ── Prayer Cards ── */}
                    {loading ? (
                        <View style={styles.loaderContainer}>
                            <ActivityIndicator size="large" color={colors.primary.darkSage} />
                        </View>
                    ) : (
                        <View style={styles.cardsContainer}>
                            {prayers.map((prayer) => (
                                <React.Fragment key={prayer.id}>
                                    <PrayerCard
                                        prayer={prayer}
                                        settings={prayerSettings[prayer.id]}
                                        onSettingChange={handleSettingChange}
                                    />
                                    {/* Sunrise sits between Fajr and Duhur, as in the day */}
                                    {prayer.id === 'fajr' && (
                                        <SunriseCard
                                            enabled={NotificationService.isSunriseOn(prayerSettings)}
                                            onChange={(value) => handleSettingChange('sunrise', 'enabled', value)}
                                        />
                                    )}
                                </React.Fragment>
                            ))}
                            <WhiteDaysCard enabled={whiteDaysOn} onChange={handleWhiteDaysChange} />
                        </View>
                    )}

                    {/* ── Sound Mode Legend ── */}
                    {!loading && (
                        <View style={styles.legendBox}>
                            <Text style={styles.legendTitle}>Sound Modes</Text>
                            {SOUND_MODES.map((mode) => (
                                <View key={mode.id} style={styles.legendRow}>
                                    <View style={styles.legendIconWrap}>
                                        <Ionicons name={mode.icon} size={16} color={colors.primary.sage} />
                                    </View>
                                    <Text style={styles.legendLabel}>{mode.label}</Text>
                                    <Text style={styles.legendDesc}> — {mode.description}</Text>
                                </View>
                            ))}
                        </View>
                    )}
                </ScrollView>
            </View>

            {/* Permission Modal */}
            <NotificationPermissionModal
                visible={showPermModal}
                onClose={() => setShowPermModal(false)}
            />
        </View>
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
        paddingBottom: spacing.xxl * 2,
    },

    // Header
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: spacing.sm,
    },
    backButton: {
        width: wpx(40),
        height: hpx(40),
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerCenter: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        flex: 1, // title takes the middle space and wraps with large system text
        justifyContent: 'center',
    },
    headerTitle: {
        fontSize: rfs(20),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
    },

    subtitle: {
        fontSize: rfs(14),
        color: colors.text.grey,
        textAlign: 'center',
        marginBottom: spacing.xl,
        paddingHorizontal: spacing.md,
    },

    loaderContainer: {
        paddingTop: spacing.xxl,
        alignItems: 'center',
    },

    cardsContainer: {
        marginBottom: spacing.md,
    },

    // ── Prayer card ──
    prayerCard: {
        backgroundColor: 'rgba(255,255,255,0.62)',
        borderWidth: wpx(1),
        borderColor: '#ffffff',
        borderRadius: borderRadius.lg,
        marginBottom: spacing.sm,
        overflow: 'hidden',
    },
    prayerHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: spacing.md,
    },
    prayerIcon: {
        width: wpx(36),
        height: hpx(36),
        marginRight: spacing.md,
    },
    sunriseIconBox: {
        width: wpx(36),
        height: wpx(36),
        borderRadius: wpx(8),
        backgroundColor: '#D9EEDA',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: spacing.md,
    },
    sunriseText: {
        flex: 1,
        flexShrink: 1,
        marginRight: spacing.sm,
    },
    prayerNameInline: {
        fontSize: rfs(16),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        flexShrink: 1,
    },
    prayerName: {
        flex: 1,
        fontSize: rfs(16),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
    },
    prayerControls: {
        flexDirection: 'row',
        alignItems: 'center',
    },

    // ── Expanded details ──
    prayerDetails: {
        paddingHorizontal: spacing.md,
        paddingBottom: spacing.md,
        borderTopWidth: wpx(1),
        borderTopColor: 'rgba(0,0,0,0.04)',
    },
    settingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: spacing.sm + 2,
    },
    settingTextContainer: {
        flex: 1,
        marginRight: spacing.sm,
    },
    settingLabel: {
        fontSize: rfs(14),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
    },
    settingSubtext: {
        fontSize: rfs(12),
        color: colors.text.grey,
        marginTop: hpx(2),
    },

    // ── Sound mode button ──
    soundModeButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.primary.sage,
        borderRadius: borderRadius.md,
        paddingVertical: spacing.xs + 2,
        paddingHorizontal: spacing.sm + 2,
        gap: wpx(6),
    },
    soundModeButtonText: {
        fontSize: rfs(13),
        fontWeight: typography.fontWeight.semibold,
        color: '#FFFFFF',
        flexShrink: 1, // wrap instead of overflowing with large system text
    },

    // ── Legend ──
    legendBox: {
        backgroundColor: 'rgba(255,255,255,0.5)',
        borderWidth: wpx(1),
        borderColor: '#ffffff',
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        marginBottom: spacing.xl,
    },
    legendTitle: {
        fontSize: rfs(15),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        marginBottom: spacing.sm,
    },
    legendRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: hpx(4),
    },
    legendIconWrap: {
        width: wpx(28),
        height: hpx(28),
        borderRadius: wpx(14),
        backgroundColor: 'rgba(122,158,127,0.1)',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: spacing.sm,
    },
    legendLabel: {
        fontSize: rfs(13),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    legendDesc: {
        fontSize: rfs(13),
        color: colors.text.grey,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
});

export default NotificationsScreen;
