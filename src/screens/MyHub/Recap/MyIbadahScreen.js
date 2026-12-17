import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, SafeAreaView, ScrollView, Switch, ActivityIndicator } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import HomeGradient from '../../../components/HomeGradient';
import { RECAP_ITEMS, ITEM_LABELS, MONTH_SHORT, formatMinutes, formatNumber, defaultRecapMonth } from '../../../services/recap/recapStats';
import { loadRecapProfile } from '../../../services/recap/recapData';
import { R, Card, RoundButton, ScreenTitle, useRecap } from './RecapUI';

const SHOW_KEY = 'recap.showOnCard';

/** Months from the account's first month (at most 12 back) to this month. */
const monthChoices = (since, today = new Date()) => {
    const out = [];
    for (let i = 11; i >= 0; i--) {
        const d = new Date(today.getFullYear(), today.getMonth() - i, 1, 12);
        if (since && new Date(since.getFullYear(), since.getMonth(), 1, 12) > d) continue;
        out.push({ period: 'month', year: d.getFullYear(), month: d.getMonth(), label: `${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}` });
    }
    return out;
};

const yearChoices = (since, today = new Date()) => {
    const first = Math.max(since ? since.getFullYear() : today.getFullYear(), today.getFullYear() - 4);
    const out = [];
    for (let y = first; y <= today.getFullYear(); y++) out.push({ period: 'year', year: y, month: null, label: String(y) });
    return out;
};

const sameSelection = (a, b) => a && b && a.period === b.period && a.year === b.year && a.month === b.month;

const itemSummary = (id, recap) => {
    if (!recap) return '';
    const marked = recap[id]?.markedDays || 0;
    const amount = itemAmount(id, recap);
    return marked ? `${amount} · ${marked} ${marked === 1 ? 'day' : 'days'} marked done` : amount;
};

const itemAmount = (id, recap) => {
    if (id === 'prayer') return `${formatNumber(recap.prayer.logged)} ${recap.prayer.logged === 1 ? 'prayer' : 'prayers'} logged`;
    if (id === 'dhikr') return `${formatNumber(recap.dhikr.total)} ${recap.dhikr.total === 1 ? 'repetition' : 'repetitions'}`;
    if (id === 'quran') return `${formatMinutes(recap.quran.minutes)} spent reading`;
    return `${formatNumber(recap.journal.entries)} ${recap.journal.entries === 1 ? 'entry' : 'entries'} completed`;
};

const MyIbadahScreen = ({ navigation }) => {
    const [profile, setProfile] = useState(null);
    const [period, setPeriod] = useState('month');
    const [selection, setSelection] = useState(null);
    const [show, setShow] = useState(RECAP_ITEMS);
    const chipsRef = useRef(null);

    useEffect(() => {
        let live = true;
        (async () => {
            const p = await loadRecapProfile();
            let saved = null;
            try { saved = JSON.parse(await AsyncStorage.getItem(SHOW_KEY)); } catch (e) { /* first time */ }
            if (!live) return;
            setProfile(p);
            if (Array.isArray(saved)) setShow(RECAP_ITEMS.filter((i) => saved.includes(i)));
            setSelection(defaultRecapMonth(monthChoices(p.since)));
        })();
        return () => { live = false; };
    }, []);

    const choices = useMemo(
        () => (period === 'year' ? yearChoices(profile?.since) : monthChoices(profile?.since)),
        [period, profile],
    );

    const switchPeriod = (next) => {
        if (next === period) return;
        setPeriod(next);
        const list = next === 'year' ? yearChoices(profile?.since) : monthChoices(profile?.since);
        setSelection(next === 'year' ? list[list.length - 1] : defaultRecapMonth(list));
    };

    const toggle = (id) => {
        const next = show.includes(id) ? show.filter((i) => i !== id) : RECAP_ITEMS.filter((i) => i === id || show.includes(i));
        setShow(next);
        AsyncStorage.setItem(SHOW_KEY, JSON.stringify(next)).catch(() => { });
    };

    // Totals beside each toggle (all four, whatever is switched on)
    const { recap, loading, error } = useRecap(selection, RECAP_ITEMS);

    const generate = () => {
        if (!selection || !show.length) return;
        navigation.navigate('RecapCard', { selection, show });
    };

    return (
        <HomeGradient>
            <SafeAreaView style={styles.safe}>
                <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
                    <View style={styles.backRow}>
                        <RoundButton icon="chevron-back" label="Back" onPress={() => navigation.goBack()} />
                    </View>
                    <ScreenTitle
                        title="My AJR Highlights"
                        subtitle="Your worship, at a glance."
                        titleStyle={styles.serifTitle}
                        subtitleStyle={styles.serifSubtitle}
                    />

                    <Card>
                        <Text style={styles.cardTitle}>Period</Text>
                        <View style={styles.segment}>
                            {[['month', 'Monthly'], ['year', 'Yearly']].map(([id, label]) => (
                                <TouchableOpacity
                                    key={id}
                                    style={[styles.segmentItem, period === id && styles.segmentOn]}
                                    onPress={() => switchPeriod(id)}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: period === id }}
                                >
                                    <Text style={[styles.segmentText, period === id && styles.segmentTextOn]}>{label}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                        <ScrollView
                            ref={chipsRef}
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.chips}
                            onContentSizeChange={() => chipsRef.current?.scrollToEnd({ animated: false })}
                        >
                            {choices.map((c) => {
                                const on = sameSelection(c, selection);
                                return (
                                    <TouchableOpacity
                                        key={c.label}
                                        style={[styles.chip, on && styles.chipOn]}
                                        onPress={() => setSelection(c)}
                                        accessibilityRole="button"
                                        accessibilityState={{ selected: on }}
                                    >
                                        <Text style={[styles.chipText, on && styles.chipTextOn]}>{c.label}</Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    </Card>

                    <Card>
                        <View style={styles.showHeader}>
                            <Text style={styles.cardTitle}>Show on card</Text>
                            <Text style={styles.count}>{show.length} of {RECAP_ITEMS.length}</Text>
                        </View>
                        {RECAP_ITEMS.map((id, i) => (
                            <View key={id} style={[styles.toggleRow, i > 0 && styles.toggleDivider]}>
                                <View style={styles.toggleText}>
                                    <Text style={styles.toggleLabel}>{ITEM_LABELS[id]}</Text>
                                    <Text style={styles.toggleSub}>
                                        {loading ? 'Counting…' : error ? 'Not available offline' : itemSummary(id, recap)}
                                    </Text>
                                </View>
                                <Switch
                                    value={show.includes(id)}
                                    onValueChange={() => toggle(id)}
                                    trackColor={{ false: '#D5DDD9', true: R.deep }}
                                    thumbColor="#FFFFFF"
                                    ios_backgroundColor="#D5DDD9"
                                    accessibilityLabel={`Show ${ITEM_LABELS[id]} on card`}
                                />
                            </View>
                        ))}
                    </Card>

                    <TouchableOpacity
                        style={[styles.generate, (!selection || !show.length) && { opacity: 0.5 }]}
                        onPress={generate}
                        disabled={!selection || !show.length}
                        accessibilityRole="button"
                    >
                        <Text style={styles.generateText}>Generate My Highlights</Text>
                        <View style={styles.generateArrow}>
                            {loading && selection ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />}
                        </View>
                    </TouchableOpacity>
                    <Text style={styles.footnote}>
                        {show.length ? 'Hidden totals stay in your private insights.' : 'Turn on at least one item to make a card'}
                    </Text>
                </ScrollView>
            </SafeAreaView>
        </HomeGradient>
    );
};

const styles = StyleSheet.create({
    safe: { flex: 1 },
    scroll: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 40 },
    backRow: { marginBottom: 12 },
    // Serif header, as in the "My AJR Highlights" design
    serifTitle: { fontFamily: 'LibreBaskerville_400Regular', fontWeight: 'normal', fontSize: 32, lineHeight: 42, color: R.deep },
    serifSubtitle: { fontFamily: 'LibreBaskerville_400Regular', fontWeight: 'normal', fontSize: 17, lineHeight: 26, color: R.muted, marginTop: 4 },
    cardTitle: { fontSize: 16, fontWeight: '600', color: R.ink, marginBottom: 12, flexShrink: 1 },
    segment: { flexDirection: 'row', backgroundColor: 'rgba(230,236,233,0.9)', borderRadius: 16, padding: 4, marginBottom: 12 },
    segmentItem: { flex: 1, paddingVertical: 10, borderRadius: 13, alignItems: 'center' },
    segmentOn: { backgroundColor: '#FFFFFF' },
    segmentText: { fontSize: 15, color: R.muted, flexShrink: 1 },
    segmentTextOn: { color: R.ink, fontWeight: '500' },
    chips: { gap: 8, paddingRight: 4 },
    chip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: 'rgba(230,236,233,0.9)' },
    chipOn: { backgroundColor: R.deep },
    chipText: { fontSize: 14, color: R.ink },
    chipTextOn: { color: '#FFFFFF', fontWeight: '600' },
    showHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
    count: { fontSize: 13, color: R.muted, marginLeft: 8, flexShrink: 1 },
    toggleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
    toggleDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(0,0,0,0.08)' },
    toggleText: { flex: 1, flexShrink: 1, paddingRight: 12 },
    toggleLabel: { fontSize: 15, color: R.ink, flexShrink: 1 },
    toggleSub: { fontSize: 12, color: R.muted, marginTop: 2, flexShrink: 1 },
    generate: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: R.deep,
        borderRadius: 24,
        paddingVertical: 14,
        paddingLeft: 22,
        paddingRight: 12,
        marginTop: 8,
    },
    generateText: { flex: 1, flexShrink: 1, color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
    generateArrow: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(255,255,255,0.18)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    footnote: { textAlign: 'center', fontSize: 12, color: R.muted, marginTop: 10 },
});

export default MyIbadahScreen;
