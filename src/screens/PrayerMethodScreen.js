import React, { useState, useEffect, useCallback } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    Dimensions,
    Alert,
    ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, borderRadius } from '../theme';
import StorageService from '../services/StorageService';
import PrayerTimeService from '../services/PrayerTimeService';
import { wpx, hpx, fs as rfs } from '../utils/responsive';

const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
const horizontalPadding = screenWidth < 375 ? spacing.md : spacing.lg;
const PREVIEW_PRAYERS = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

const OptionRow = ({ title, subtitle, selected, badge, onPress, isLast }) => (
    <>
        <TouchableOpacity style={styles.optionRow} onPress={onPress} activeOpacity={0.7}>
            <View style={styles.optionTextContainer}>
                <Text style={[styles.optionTitle, selected && styles.optionTitleSelected]}>{title}</Text>
                {subtitle ? <Text style={styles.optionSubtitle}>{subtitle}</Text> : null}
                {badge ? (
                    <View style={styles.badge}>
                        <Ionicons name="checkmark-circle" size={12} color={colors.primary.darkSage} />
                        <Text style={styles.badgeText}>{badge}</Text>
                    </View>
                ) : null}
            </View>
            <Ionicons
                name={selected ? 'radio-button-on' : 'radio-button-off'}
                size={22}
                color={selected ? colors.primary.darkSage : '#BDBDBD'}
            />
        </TouchableOpacity>
        {!isLast && <View style={styles.separator} />}
    </>
);

const PrayerMethodScreen = ({ navigation }) => {
    const [location, setLocation] = useState(null);
    const [baseSettings, setBaseSettings] = useState(null);
    const [method, setMethod] = useState('auto');
    const [savedMethod, setSavedMethod] = useState('auto');
    const [highLat, setHighLat] = useState('auto');
    const [savedHighLat, setSavedHighLat] = useState('auto');
    const [preview, setPreview] = useState(null);
    const [saving, setSaving] = useState(false);

    const methods = PrayerTimeService.listMethods();
    const highLatRules = Object.entries(PrayerTimeService.HIGH_LATITUDE_RULES);

    useEffect(() => {
        const load = async () => {
            const [storedMethod, storedHighLat, loc] = await Promise.all([
                StorageService.getCalculationMethod(),
                StorageService.getHighLatitudeRule(),
                StorageService.getLocation(),
            ]);
            setMethod(storedMethod);
            setSavedMethod(storedMethod);
            setHighLat(storedHighLat);
            setSavedHighLat(storedHighLat);
            if (loc?.latitude && loc?.longitude) {
                setLocation(loc);
                setBaseSettings(await PrayerTimeService.getCalculationSettings(loc.latitude, loc.longitude));
            }
        };
        load();
    }, []);

    // Live preview of today's times with the selected (unsaved) options
    const refreshPreview = useCallback(async () => {
        if (!location || !baseSettings) return;
        const isAuto = method === 'auto';
        const methodKey = isAuto ? baseSettings.recommendedMethodKey : method;
        const useLondonTimetable = isAuto && PrayerTimeService.isInLondon(location.latitude, location.longitude);
        try {
            const day = await PrayerTimeService.getPrayerTimesForDate(location.latitude, location.longitude, new Date(), {
                settings: { ...baseSettings, methodKey, isAutoMethod: isAuto, useLondonTimetable, highLatitudeRule: highLat },
            });
            setPreview(day);
        } catch (e) {
            console.warn('PrayerMethodScreen: preview failed', e);
            setPreview(null);
        }
    }, [location, baseSettings, method, highLat]);

    useEffect(() => {
        refreshPreview();
    }, [refreshPreview]);

    const hasChanges = method !== savedMethod || highLat !== savedHighLat;

    const handleSave = async () => {
        setSaving(true);
        try {
            await StorageService.saveCalculationMethod(method);
            await StorageService.saveHighLatitudeRule(highLat);
            await PrayerTimeService.applySettingsChange();
            setSavedMethod(method);
            setSavedHighLat(highLat);
            Alert.alert('Saved', 'Your prayer times and notifications have been updated.');
        } catch (e) {
            console.error('PrayerMethodScreen: save failed', e);
            Alert.alert('Error', 'Could not save. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const recommendedLabel = baseSettings
        ? (baseSettings.useLondonTimetable ? 'London Unified Prayer Timetable' : (methods.find((m) => m.key === baseSettings.recommendedMethodKey)?.label || ''))
        : '';
    const autoSubtitle = baseSettings
        ? `${baseSettings.country || 'Your location'} → ${recommendedLabel}`
        : 'Uses the official method for your country';
    const isHighLatitude = location && Math.abs(location.latitude) >= 45;

    return (
        <View style={styles.container}>
            <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                <View style={styles.header}>
                    <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()} activeOpacity={0.7}>
                        <Ionicons name="chevron-back" size={24} color={colors.text.black} />
                    </TouchableOpacity>
                    <Text style={styles.headerTitle}>Calculation Method</Text>
                    <View style={styles.headerRight} />
                </View>

                <View style={styles.infoCard}>
                    <Ionicons name="information-circle-outline" size={22} color={colors.primary.sage} style={styles.infoIcon} />
                    <Text style={styles.infoText}>
                        Prayer times are calculated on your device, so they work offline. Automatic uses the convention of your
                        country's religious authority. If your masjid follows a different timetable, choose its method here or
                        fine-tune with Custom Prayer Adjustments.
                    </Text>
                </View>

                {/* Preview */}
                <Text style={styles.sectionTitle}>TODAY WITH THESE SETTINGS</Text>
                <View style={styles.card}>
                    {preview ? (
                        <View style={styles.previewRow}>
                            {PREVIEW_PRAYERS.map((p) => (
                                <View key={p} style={styles.previewItem}>
                                    <Text style={styles.previewName}>{p}</Text>
                                    <Text style={styles.previewTime}>{preview.timings[p]}</Text>
                                </View>
                            ))}
                        </View>
                    ) : location ? (
                        <ActivityIndicator style={{ padding: spacing.md }} color={colors.primary.darkSage} />
                    ) : (
                        <Text style={styles.emptyText}>Enable location to preview prayer times.</Text>
                    )}
                    {preview ? (
                        <Text style={styles.previewFooter}>
                            {preview.methodLabel} · {preview.school === 1 ? 'Hanafi' : 'Standard'} Asr
                        </Text>
                    ) : null}
                </View>

                {/* Methods */}
                <Text style={styles.sectionTitle}>CALCULATION METHOD</Text>
                <View style={styles.card}>
                    <OptionRow
                        title="Automatic (recommended)"
                        subtitle={autoSubtitle}
                        selected={method === 'auto'}
                        onPress={() => setMethod('auto')}
                    />
                    {methods.map((m, i) => (
                        <OptionRow
                            key={m.key}
                            title={m.label}
                            subtitle={m.region}
                            badge={m.verified ? 'Verified against official timetable' : null}
                            selected={method === m.key}
                            onPress={() => setMethod(m.key)}
                            isLast={i === methods.length - 1}
                        />
                    ))}
                </View>

                {/* High latitude */}
                <Text style={styles.sectionTitle}>HIGH LATITUDE RULE</Text>
                <Text style={styles.sectionHint}>
                    {isHighLatitude
                        ? 'At your latitude twilight can last all night in summer, so Fajr and Isha are limited by this rule.'
                        : 'Only affects locations far from the equator (above ~48°).'}
                </Text>
                <View style={styles.card}>
                    {highLatRules.map(([key, rule], i) => (
                        <OptionRow
                            key={key}
                            title={rule.label}
                            subtitle={rule.description}
                            selected={highLat === key}
                            onPress={() => setHighLat(key)}
                            isLast={i === highLatRules.length - 1}
                        />
                    ))}
                </View>

                <TouchableOpacity
                    style={[styles.saveButton, !hasChanges && styles.saveButtonDisabled]}
                    activeOpacity={hasChanges ? 0.7 : 1}
                    disabled={!hasChanges || saving}
                    onPress={handleSave}
                >
                    <Text style={[styles.saveButtonText, !hasChanges && styles.saveButtonTextDisabled]}>
                        {saving ? 'Saving...' : 'Save'}
                    </Text>
                </TouchableOpacity>
            </ScrollView>
        </View>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.primary.light },
    scrollView: { flex: 1 },
    scrollContent: {
        paddingHorizontal: horizontalPadding,
        paddingTop: screenHeight * 0.06,
        paddingBottom: spacing.xxl + 20,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: spacing.lg,
    },
    backButton: {
        width: wpx(40),
        height: hpx(40),
        borderRadius: wpx(20),
        backgroundColor: 'rgba(255,255,255,0.7)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        fontSize: rfs(20),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    headerRight: { width: wpx(40) },
    infoCard: {
        flexDirection: 'row',
        backgroundColor: 'rgba(122, 158, 127, 0.08)',
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        marginBottom: spacing.lg,
        borderWidth: wpx(1),
        borderColor: 'rgba(122, 158, 127, 0.15)',
    },
    infoIcon: { marginRight: spacing.sm, marginTop: hpx(1) },
    infoText: { flex: 1, fontSize: rfs(13), color: colors.text.grey, lineHeight: rfs(19) },
    sectionTitle: {
        fontSize: rfs(13),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.grey,
        marginBottom: spacing.sm,
        letterSpacing: rfs(0.5),
    },
    sectionHint: {
        fontSize: rfs(12),
        color: colors.text.grey,
        marginBottom: spacing.sm,
        lineHeight: rfs(17),
    },
    card: {
        backgroundColor: 'rgba(255,255,255,0.62)',
        borderWidth: wpx(1),
        borderColor: '#ffffff',
        borderRadius: borderRadius.xl,
        overflow: 'hidden',
        marginBottom: spacing.lg,
    },
    optionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: spacing.md,
        paddingHorizontal: spacing.md,
    },
    optionTextContainer: { flex: 1, marginRight: spacing.sm },
    optionTitle: {
        fontSize: rfs(15),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
    },
    optionTitleSelected: { color: colors.primary.darkSage, fontWeight: typography.fontWeight.semibold },
    optionSubtitle: { fontSize: rfs(12), color: colors.text.grey, marginTop: hpx(2) },
    badge: { flexDirection: 'row', alignItems: 'center', marginTop: hpx(4) },
    badgeText: { fontSize: rfs(11), color: colors.primary.darkSage, marginLeft: wpx(4), flexShrink: 1 },
    separator: {
        height: hpx(1),
        backgroundColor: 'rgba(0,0,0,0.04)',
        marginHorizontal: spacing.md,
    },
    previewRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        paddingHorizontal: spacing.sm,
        paddingTop: spacing.md,
    },
    previewItem: { width: '33.33%', alignItems: 'center', marginBottom: spacing.sm },
    previewName: { fontSize: rfs(12), color: colors.text.grey },
    previewTime: {
        fontSize: rfs(17),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        marginTop: hpx(2),
    },
    previewFooter: {
        fontSize: rfs(11),
        color: colors.text.grey,
        textAlign: 'center',
        paddingBottom: spacing.md,
        paddingHorizontal: spacing.md,
    },
    emptyText: { fontSize: rfs(13), color: colors.text.grey, padding: spacing.md, textAlign: 'center' },
    saveButton: {
        backgroundColor: colors.primary.darkSage,
        borderRadius: borderRadius.lg,
        paddingVertical: spacing.md + 2,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: spacing.md,
    },
    saveButtonDisabled: { backgroundColor: 'rgba(90, 122, 95, 0.3)' },
    saveButtonText: {
        fontSize: rfs(16),
        fontWeight: typography.fontWeight.semibold,
        color: '#FFFFFF',
    },
    saveButtonTextDisabled: { color: 'rgba(255,255,255,0.5)' },
});

export default PrayerMethodScreen;
