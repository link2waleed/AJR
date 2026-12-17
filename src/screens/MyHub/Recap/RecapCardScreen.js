import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, SafeAreaView, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import HomeGradient from '../../../components/HomeGradient';
import { MONTH_NAMES } from '../../../services/recap/recapStats';
import { R, RoundButton, AjrMark, ItemIcon, useRecap } from './RecapUI';

/** The shareable card itself (also what gets saved as an image). */
export const RecapShareCard = ({ card }) => (
    <LinearGradient colors={[R.cardTop, R.cardBottom]} style={styles.card}>
        <View style={styles.cardHead}>
            <View style={styles.brand}>
                <AjrMark size={18} />
                <Text maxFontSizeMultiplier={1} style={styles.brandText}>AJR</Text>
            </View>
            <View style={styles.tag}><Text maxFontSizeMultiplier={1} style={styles.tagText}>My Ibadah</Text></View>
        </View>

        <Text maxFontSizeMultiplier={1} style={styles.titleTop}>{card.titleTop}</Text>
        <Text maxFontSizeMultiplier={1} style={styles.titleBottom}>{card.titleBottom}</Text>
        <Text maxFontSizeMultiplier={1} style={styles.period}>{card.subtitle}</Text>

        <View style={styles.stats}>
            {card.items.map((item) => (
                <View key={item.id} style={[styles.stat, card.items.length === 1 && { width: '100%' }]}>
                    <View style={styles.statLabelRow}>
                        <ItemIcon id={item.id} size={13} />
                        <Text maxFontSizeMultiplier={1} style={styles.statLabel}>{item.label}</Text>
                    </View>
                    <Text maxFontSizeMultiplier={1} style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{item.value}</Text>
                    <Text maxFontSizeMultiplier={1} style={styles.statCaption}>{item.caption}</Text>
                </View>
            ))}
        </View>

        <View style={styles.activity}>
            <View style={styles.activityText}>
                <Text maxFontSizeMultiplier={1} style={styles.activityNumber}>
                    {card.daysActive}<Text style={styles.activityOutOf}>/{card.outOf}</Text>
                </Text>
                <Text maxFontSizeMultiplier={1} style={styles.activityCaption}>days with activity</Text>
            </View>
            <View style={[styles.dots, card.dots.length > 35 && styles.dotsSmall]}>
                {card.dots.map((on, i) => (
                    // large-text-ok: fixed-size dots, no text
                    <View key={i} style={[styles.dot, card.dots.length > 35 && styles.dotSmall, on ? styles.dotOn : styles.dotOff]} />
                ))}
            </View>
        </View>

        <Text maxFontSizeMultiplier={1} style={styles.blessing}>{card.blessing}</Text>

        <View style={styles.cardFoot}>
            <Text maxFontSizeMultiplier={1} style={styles.footText}>ajrapp.com</Text>
            <Text maxFontSizeMultiplier={1} style={styles.footText}>My Ibadah Recap</Text>
        </View>
    </LinearGradient>
);

const RecapCardScreen = ({ navigation, route }) => {
    const { selection, show } = route.params;
    const { recap, loading, error } = useRecap(selection, show);
    const shotRef = useRef(null);
    const [busy, setBusy] = useState(false);

    const shareImage = async (title) => {
        if (!recap || busy) return;
        let uri;
        setBusy(true);
        try {
            if (!(await Sharing.isAvailableAsync())) {
                Alert.alert('Sharing unavailable', 'Sharing is not available on this device.');
                return;
            }
            const shot = await shotRef.current.capture();
            // A readable file name for WhatsApp / Files, e.g. AJR-My-Ibadah-November-2026.png
            uri = `${FileSystem.cacheDirectory}AJR-My-Ibadah-${recap.range.label.replace(/\s+/g, '-')}.png`;
            await FileSystem.deleteAsync(uri, { idempotent: true });
            await FileSystem.copyAsync({ from: shot, to: uri });
        } catch (e) {
            console.warn('Recap: image failed', e?.message);
            Alert.alert('Could not create the image', 'Please try again.');
            return;
        } finally {
            // Only the capture is "busy": on iOS the share promise may not settle
            // when the sheet is closed by tapping outside it.
            setBusy(false);
        }
        Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: title })
            .catch((e) => console.warn('Recap: share failed', e?.message));
    };

    const monthLabel = selection.period === 'year' ? 'Year' : MONTH_NAMES[selection.month];

    return (
        <HomeGradient>
            <SafeAreaView style={styles.safe}>
                <View style={styles.header}>
                    <RoundButton icon="chevron-back" label="Back" onPress={() => navigation.goBack()} />
                    <View style={styles.periodPill}>
                        <View style={styles.periodOn}><Text style={styles.periodOnText}>{monthLabel}</Text></View>
                        <Text style={styles.periodYear}>{selection.year}</Text>
                    </View>
                    {/* Saves through the share sheet ("Save Image" / "Save to device") */}
                    <RoundButton icon="download-outline" label="Save image" onPress={() => shareImage('Save your recap')} disabled={!recap || busy} />
                </View>

                <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
                    {loading ? (
                        <View style={styles.center}><ActivityIndicator color={R.deep} /></View>
                    ) : error || !recap ? (
                        <View style={styles.center}>
                            <Text style={styles.errorText}>Could not load your recap. Check your connection and try again.</Text>
                        </View>
                    ) : (
                        <ViewShot ref={shotRef} options={{ format: 'png', quality: 1, result: 'tmpfile' }} style={styles.shot}>
                            <RecapShareCard card={recap.card} />
                        </ViewShot>
                    )}
                </ScrollView>

                <View style={styles.actions}>
                    <TouchableOpacity style={styles.action} onPress={() => navigation.navigate('RecapInsights', { selection })} disabled={!recap}>
                        <Text style={styles.actionText}>Insights</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.action} onPress={() => navigation.navigate('RecapConsistency', { selection })} disabled={!recap}>
                        <Text style={styles.actionText}>Consistency</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.action, styles.share]} onPress={() => shareImage('Share your recap')} disabled={!recap || busy}>
                        {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="share-outline" size={16} color="#FFFFFF" />}
                        <Text style={[styles.actionText, styles.shareText]}>Share</Text>
                    </TouchableOpacity>
                </View>
            </SafeAreaView>
        </HomeGradient>
    );
};

const styles = StyleSheet.create({
    safe: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12 },
    periodPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.75)', borderRadius: 22, padding: 4, flexShrink: 1, marginHorizontal: 8 },
    periodOn: { backgroundColor: '#FFFFFF', borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8, flexShrink: 1 },
    periodOnText: { fontSize: 14, color: R.ink, fontWeight: '500', flexShrink: 1 },
    periodYear: { fontSize: 14, color: R.ink, paddingHorizontal: 14, flexShrink: 1 },
    scroll: { paddingHorizontal: 20, paddingBottom: 24, flexGrow: 1 },
    center: { flex: 1, minHeight: 300, alignItems: 'center', justifyContent: 'center' },
    errorText: { color: R.muted, textAlign: 'center', fontSize: 15, paddingHorizontal: 24 },
    shot: { borderRadius: 24, overflow: 'hidden' },
    card: { borderRadius: 24, padding: 20, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.9)' },
    cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    brandText: { fontSize: 16, color: R.deep, letterSpacing: 1, fontFamily: 'LibreBaskerville_400Regular' },
    tag: { backgroundColor: 'rgba(255,255,255,0.85)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
    tagText: { fontSize: 12, color: R.ink },
    titleTop: { fontSize: 30, fontWeight: '600', color: R.title },
    titleBottom: { fontSize: 30, fontWeight: '600', color: R.ink, marginTop: -2 },
    period: { fontSize: 13, color: R.muted, marginTop: 6, marginBottom: 16 },
    stats: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        backgroundColor: 'rgba(255,255,255,0.6)',
        borderRadius: 20,
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.95)',
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 2,
    },
    stat: { width: '50%', marginBottom: 14, paddingRight: 8 },
    statLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    statLabel: { fontSize: 12, color: R.muted, flexShrink: 1 },
    statValue: { fontSize: 30, fontWeight: '700', color: R.ink, marginTop: 2 },
    statCaption: { fontSize: 11, color: R.muted },
    activity: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: R.deep,
        borderRadius: 20,
        padding: 16,
        marginTop: 14,
    },
    activityText: { flexShrink: 1, marginRight: 12 },
    activityNumber: { fontSize: 28, fontWeight: '700', color: '#FFFFFF' },
    activityOutOf: { fontSize: 15, fontWeight: '400', color: 'rgba(255,255,255,0.8)' },
    activityCaption: { fontSize: 12, color: 'rgba(255,255,255,0.85)', marginTop: 2 },
    // 7 dots a row (a week) for a month, 13 for a year's weeks; rows start at the left
    dots: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, width: 7 * 10 + 6 * 4 },
    dotsSmall: { gap: 3, width: 13 * 6 + 12 * 3 },
    dot: { width: 10, height: 10, borderRadius: 5 },
    dotSmall: { width: 6, height: 6, borderRadius: 3 },
    dotOn: { backgroundColor: '#FFFFFF' },
    dotOff: { backgroundColor: 'rgba(255,255,255,0.28)' },
    blessing: { fontSize: 14, fontStyle: 'italic', color: R.muted, lineHeight: 20, marginTop: 16 },
    cardFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 22 },
    footText: { fontSize: 11, color: R.muted, flexShrink: 1 },
    actions: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingBottom: 12, paddingTop: 4 },
    action: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: 'rgba(255,255,255,0.75)',
        borderRadius: 24,
        paddingVertical: 14,
    },
    actionText: { fontSize: 15, color: R.ink, fontWeight: '500', flexShrink: 1 },
    share: { backgroundColor: R.deep },
    shareText: { color: '#FFFFFF', fontWeight: '600' },
});

export default RecapCardScreen;
