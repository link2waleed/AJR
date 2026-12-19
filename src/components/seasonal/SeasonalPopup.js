/**
 * Seasonal pop-ups on Home:
 *  - 'ramadan-welcome'  (1 Ramadan): greeting and a link to donate to AJR
 *  - 'last-ten-nights'  (19 Ramadan): prepare a du'a list in the Journal
 *  - 'white-days'       (the 12th of a month): fast the 13th, 14th and 15th
 * Which one is due, and whether it has been seen, is decided by the caller.
 */
import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, ScrollView, Linking } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { LeafBranch, StoneArch, Crescent, Ornament, GOLD, DEEP_GREEN, CREAM } from './SeasonalArt';
import { SUPPORT_AJR_URL } from './seasonalLinks';

const SERIF_BOLD = 'LibreBaskerville_700Bold';

const fmtDay = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** "Tue 22 – Thu 24 Dec": the three White Days from `start` (the 13th). */
export const whiteDaysRange = (start) => {
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 2, 12);
    return `${fmtDay(start)} – ${fmtDay(end)}`;
};

const CloseButton = ({ onPress, color }) => (
    <TouchableOpacity onPress={onPress} style={styles.close} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12}>
        <Ionicons name="close" size={26} color={color} />
    </TouchableOpacity>
);

const Light = ({ children }) => (
    <View style={styles.card}>
        <LinearGradient colors={['#FBF4E8', '#F3E5CC', '#EEDCBF']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <LeafBranch style={styles.leaves} width={170} height={150} color="#8F9E6C" opacity={0.35} />
        <StoneArch style={styles.arch} width={120} height={300} tone="#FBF6EC" shade="#DCCBAA" opacity={0.9} />
        {children}
    </View>
);

const Dark = ({ children }) => (
    <View style={styles.card}>
        <LinearGradient colors={['#123629', '#1D4636', '#2A5444']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <StoneArch style={styles.arch} width={120} height={300} tone="#C9BB9C" shade="#6E6754" opacity={0.75} />
        {children}
    </View>
);

const Heading = ({ title, color }) => (
    <View style={styles.heading}>
        <Crescent size={34} color={GOLD} />
        <Text style={[styles.title, { color }]} maxFontSizeMultiplier={1.15}>{title}</Text>
        <Ornament width={90} color={GOLD} style={styles.ornament} />
    </View>
);

const RamadanWelcome = ({ onClose }) => {
    const support = () => Linking.openURL(SUPPORT_AJR_URL).catch(() => { });
    return (
        <Light>
            <CloseButton onPress={onClose} color={DEEP_GREEN} />
            <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
                <Heading title="Ramadan Mubarak" color={DEEP_GREEN} />
                <Text style={styles.greeting}>Assalamu Alaikum, AJR family.</Text>
                <Text style={styles.text}>
                    Thank you for being part of our community and for striving to stay consistent and intentional in your journey towards Allah.
                </Text>
                <Text style={styles.text}>
                    May Allah accept your fasting, prayers and duas, forgive our shortcomings and bring us closer to Him this Ramadan. Ameen.
                </Text>

                <View style={styles.supportRow}>
                    <View style={styles.supportRule} />
                    <Text style={styles.supportLabel}>SUPPORT AJR</Text>
                    <View style={styles.supportRule} />
                </View>
                <Text style={styles.textSmall}>
                    Help us continue building and improving AJR for a more intentional and connected Muslim community.
                </Text>
                <TouchableOpacity style={styles.outlineDark} onPress={support} accessibilityRole="link">
                    <Text style={styles.outlineDarkText}>Support AJR</Text>
                </TouchableOpacity>
            </ScrollView>
        </Light>
    );
};

const LastTenNights = ({ onClose, onCreateDuaList }) => (
    <Dark>
        <CloseButton onPress={onClose} color={CREAM} />
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <Heading title="The Last Ten Nights" color={CREAM} />
            <Text style={[styles.text, styles.onDark]}>
                The last ten nights of Ramadan are approaching, a blessed time to turn to Allah with your duas.
            </Text>
            <Text style={[styles.text, styles.onDark]}>
                Visit your Journal to prepare your personal dua list, so your intentions are ready for these special nights.
            </Text>
            <Text style={[styles.text, styles.onDark]}>
                May Allah allow us to reach them and grant our duas. Ameen.
            </Text>
            <TouchableOpacity style={styles.primaryLight} onPress={onCreateDuaList} accessibilityRole="button">
                <Text style={styles.primaryLightText}>Create My Dua List</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.outlineLight} onPress={onClose} accessibilityRole="button">
                <Text style={styles.outlineLightText}>Maybe Later</Text>
            </TouchableOpacity>
        </ScrollView>
    </Dark>
);

/** ﷺ at text size (the ligature is drawn far larger than the text around it). */
const Salawat = () => <Text style={styles.salawat}>ﷺ</Text>;

const WhiteDays = ({ onClose, monthName, startsOn }) => (
    <Light>
        <CloseButton onPress={onClose} color={DEEP_GREEN} />
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <Heading title="The White Days" color={DEEP_GREEN} />
            {startsOn ? <Text style={styles.greeting}>{whiteDaysRange(startsOn)}</Text> : null}
            <Text style={styles.text}>
                The White Days, the 13th, 14th and 15th of {monthName || 'the Islamic month'}, begin tomorrow. It is a Sunnah of the Prophet <Salawat /> to fast these three days each month.
            </Text>
            <Text style={styles.text}>
                Make your intention tonight and prepare for suhoor. May Allah accept it from you. Ameen.
            </Text>
            <TouchableOpacity style={styles.primaryDark} onPress={onClose} accessibilityRole="button">
                <Text style={styles.primaryDarkText}>In shā’ Allāh</Text>
            </TouchableOpacity>
        </ScrollView>
    </Light>
);

const SeasonalPopup = ({ popup, onClose, onCreateDuaList }) => (
    <Modal
        visible={!!popup}
        transparent
        animationType="fade"
        onRequestClose={onClose}
        statusBarTranslucent
        onShow={() => { if (__DEV__) console.log('[SEASONAL] pop-up on screen', popup?.id); }}
    >
        <View style={styles.backdrop}>
            {popup?.id === 'ramadan-welcome' && <RamadanWelcome onClose={onClose} />}
            {popup?.id === 'last-ten-nights' && <LastTenNights onClose={onClose} onCreateDuaList={onCreateDuaList} />}
            {popup?.id === 'white-days' && <WhiteDays onClose={onClose} monthName={popup.monthName} startsOn={popup.startsOn} />}
        </View>
    </Modal>
);

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(18,30,25,0.55)', justifyContent: 'center', paddingHorizontal: 18, paddingVertical: 50 },
    card: { borderRadius: 30, overflow: 'hidden', maxHeight: '100%', borderWidth: 3, borderColor: 'rgba(255,255,255,0.85)' },
    leaves: { position: 'absolute', left: -10, top: -8 },
    arch: { position: 'absolute', right: -22, top: 0 },
    close: { position: 'absolute', top: 16, right: 16, zIndex: 2 },
    body: { paddingHorizontal: 26, paddingTop: 36, paddingBottom: 26 },
    heading: { alignItems: 'center', marginBottom: 14 },
    title: { fontFamily: SERIF_BOLD, fontSize: 32, lineHeight: 40, textAlign: 'center', marginTop: 8, flexShrink: 1 },
    ornament: { marginTop: 12 },
    greeting: { fontSize: 16, fontWeight: '700', color: '#1E2A25', textAlign: 'center', marginBottom: 8, flexShrink: 1 },
    text: { fontSize: 15, lineHeight: 22, color: '#2E3A35', textAlign: 'center', marginBottom: 12, flexShrink: 1 },
    textSmall: { fontSize: 14, lineHeight: 20, color: '#2E3A35', textAlign: 'center', marginBottom: 12, flexShrink: 1 },
    onDark: { color: '#F1E9DA' },
    salawat: { fontSize: 11, lineHeight: 22 },
    primaryDark: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        backgroundColor: DEEP_GREEN, borderRadius: 28, paddingVertical: 15, paddingHorizontal: 16, marginTop: 10,
    },
    primaryDarkText: { color: CREAM, fontSize: 15, fontWeight: '600', flexShrink: 1, textAlign: 'center' },
    supportRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10, marginBottom: 8 },
    supportRule: { flex: 1, height: 1, backgroundColor: 'rgba(30,42,37,0.25)' },
    supportLabel: { marginHorizontal: 12, letterSpacing: 3, fontSize: 13, fontWeight: '700', color: '#1E2A25', flexShrink: 1 },
    outlineDark: { borderWidth: 1.5, borderColor: '#1E2A25', borderRadius: 28, paddingVertical: 13, alignItems: 'center', marginTop: 4 },
    outlineDarkText: { fontSize: 16, fontWeight: '700', color: '#1E2A25', flexShrink: 1 },
    primaryLight: { backgroundColor: '#F4EAD6', borderRadius: 30, paddingVertical: 16, alignItems: 'center', marginTop: 14 },
    primaryLightText: { fontSize: 17, fontWeight: '700', color: '#1E2A25', flexShrink: 1 },
    outlineLight: { borderWidth: 1.5, borderColor: 'rgba(241,233,218,0.7)', borderRadius: 30, paddingVertical: 14, alignItems: 'center', marginTop: 12 },
    outlineLightText: { fontSize: 16, color: '#F1E9DA', flexShrink: 1 },
});

export default SeasonalPopup;
