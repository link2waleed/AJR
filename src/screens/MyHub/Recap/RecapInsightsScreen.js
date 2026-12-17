import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, SafeAreaView, ScrollView, ActivityIndicator } from 'react-native';
import HomeGradient from '../../../components/HomeGradient';
import { RECAP_ITEMS, formatMinutes, formatNumber } from '../../../services/recap/recapStats';
import { R, Card, RoundButton, ScreenTitle, DarkBanner, useRecap } from './RecapUI';

const TABS = { prayer: 'Prayer', dhikr: 'Dhikr', quran: 'Quran', journal: 'Journal' };
const daysText = (n) => `${formatNumber(n)} ${n === 1 ? 'day' : 'days'}`;

/** Big number, its caption, three smaller stats, a breakdown and the insight, per tab. */
const viewFor = (tab, recap) => {
    const { prayer, dhikr, quran, journal, range } = recap;
    const per = range.period === 'year' ? 'month' : 'week';
    if (tab === 'prayer') {
        return {
            big: formatNumber(prayer.logged),
            bigCaption: prayer.logged === 1 ? 'prayer logged' : 'prayers logged',
            stats: [
                [formatNumber(prayer.fullDays), prayer.fullDays === 1 ? 'day completed' : 'days completed'],
                [String(prayer.avgPerDay), 'average per day'],
                [daysText(prayer.longestFullStreak), 'completed-day streak'],
            ],
            breakdownTitle: `By prayer, out of ${prayer.outOf}`,
            rows: prayer.byPrayer.map((p) => ({ label: p.name, value: p.count, max: prayer.outOf, text: String(p.count) })),
            insight: prayer.insight,
        };
    }
    if (tab === 'dhikr') {
        const top = dhikr.byName.slice(0, 6);
        return {
            big: formatNumber(dhikr.total),
            bigCaption: dhikr.total === 1 ? 'repetition' : 'repetitions',
            stats: [
                [daysText(dhikr.activeDays), 'with dhikr'],
                [formatNumber(dhikr.avgPerActiveDay), 'average on those days'],
                [daysText(dhikr.longestStreak), 'longest streak'],
            ],
            breakdownTitle: 'By dhikr',
            rows: top.map((d) => ({ label: d.name, value: d.count, max: top[0]?.count || 1, text: formatNumber(d.count) })),
            empty: 'No dhikr counted yet.',
            insight: dhikr.insight,
        };
    }
    if (tab === 'quran') {
        const max = Math.max(1, ...quran.trend.map((w) => w.minutes));
        return {
            big: formatMinutes(quran.minutes),
            bigCaption: 'spent reading',
            stats: [
                [daysText(quran.activeDays), 'reading days'],
                [daysText(quran.goalMetDays), 'goal met'],
                [daysText(quran.longestStreak), 'longest streak'],
            ],
            breakdownTitle: `Reading time by ${per}`,
            rows: quran.trend.map((w) => ({ label: w.label, value: w.minutes, max, text: formatMinutes(w.minutes) })),
            insight: quran.insight,
        };
    }
    const max = Math.max(1, journal.guided, journal.free, journal.reflections);
    return {
        big: formatNumber(journal.entries),
        bigCaption: journal.entries === 1 ? 'entry completed' : 'entries completed',
        stats: [
            [daysText(journal.activeDays), 'days journaled'],
            [formatNumber(journal.reflections), 'Quran reflections'],
            [daysText(journal.longestStreak), 'longest streak'],
        ],
        breakdownTitle: 'By kind of entry',
        rows: [
            { label: 'Guided', value: journal.guided, max, text: formatNumber(journal.guided) },
            { label: 'Free writing', value: journal.free, max, text: formatNumber(journal.free) },
            { label: 'Quran reflections', value: journal.reflections, max, text: formatNumber(journal.reflections) },
        ],
        insight: journal.insight,
    };
};

const RecapInsightsScreen = ({ navigation, route }) => {
    const { selection } = route.params;
    const [tab, setTab] = useState(route.params?.tab || 'prayer');
    const { recap, loading, error } = useRecap(selection, RECAP_ITEMS);
    const view = recap ? viewFor(tab, recap) : null;

    return (
        <HomeGradient>
            <SafeAreaView style={styles.safe}>
                <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
                    <ScreenTitle
                        title="Insights"
                        subtitle={recap?.range.label || ''}
                        right={<RoundButton icon="chevron-back" label="Back" onPress={() => navigation.goBack()} />}
                    />

                    <View style={styles.tabs}>
                        {Object.entries(TABS).map(([id, label]) => (
                            <TouchableOpacity
                                key={id}
                                style={[styles.tab, tab === id && styles.tabOn]}
                                onPress={() => setTab(id)}
                                accessibilityRole="tab"
                                accessibilityState={{ selected: tab === id }}
                            >
                                <Text style={[styles.tabText, tab === id && styles.tabTextOn]} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>

                    {loading ? (
                        <View style={styles.center}><ActivityIndicator color={R.deep} /></View>
                    ) : error || !view ? (
                        <View style={styles.center}><Text style={styles.muted}>Could not load your insights. Check your connection and try again.</Text></View>
                    ) : (
                        <>
                            <Card>
                                <View style={styles.bigRow}>
                                    <Text style={styles.big}>{view.big}</Text>
                                    <Text style={styles.bigCaption}>{view.bigCaption}</Text>
                                </View>
                                <View style={styles.statsRow}>
                                    {view.stats.map(([value, label], i) => {
                                        // The streak (last figure) is centred in its column
                                        const centred = i === view.stats.length - 1;
                                        return (
                                        <View key={label} style={[styles.stat, centred && styles.statCentred]}>
                                            <Text style={[styles.statValue, centred && styles.textCentred]}>{value}</Text>
                                            <Text style={[styles.statLabel, centred && styles.textCentred]}>{label}</Text>
                                        </View>
                                        );
                                    })}
                                </View>
                            </Card>

                            <Card>
                                <Text style={styles.breakdownTitle}>{view.breakdownTitle}</Text>
                                {view.rows.length === 0 ? (
                                    <Text style={styles.muted}>{view.empty}</Text>
                                ) : view.rows.map((row) => (
                                    <View key={row.label} style={styles.row}>
                                        <View style={styles.rowHead}>
                                            <Text style={styles.rowLabel}>{row.label}</Text>
                                            <Text style={styles.rowValue}>{row.text}</Text>
                                        </View>
                                        <View style={styles.track}>
                                            <View style={[styles.fill, row.value < row.max && styles.fillPart, { width: `${Math.min(100, (row.value / (row.max || 1)) * 100)}%` }]} />
                                        </View>
                                    </View>
                                ))}
                            </Card>

                            <DarkBanner text={view.insight} italic />
                        </>
                    )}
                </ScrollView>
            </SafeAreaView>
        </HomeGradient>
    );
};

const styles = StyleSheet.create({
    safe: { flex: 1 },
    scroll: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 40 },
    tabs: {
        flexDirection: 'row',
        backgroundColor: 'rgba(255,255,255,0.6)',
        borderColor: 'rgba(255,255,255,0.9)',
        borderWidth: 1.5,
        borderRadius: 26,
        padding: 4,
        marginBottom: 14,
    },
    tab: { flex: 1, paddingVertical: 10, borderRadius: 22, alignItems: 'center' },
    tabOn: { backgroundColor: R.deep },
    tabText: { fontSize: 14, color: R.ink, fontWeight: '500' },
    tabTextOn: { color: '#FFFFFF', fontWeight: '600' },
    center: { minHeight: 260, alignItems: 'center', justifyContent: 'center' },
    muted: { color: R.muted, fontSize: 14, textAlign: 'center', flexShrink: 1 },
    bigRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', marginBottom: 14 },
    big: { fontSize: 46, fontWeight: '700', color: R.ink, marginRight: 10 },
    bigCaption: { fontSize: 14, color: R.muted, flexShrink: 1 },
    statsRow: { flexDirection: 'row', gap: 10 },
    stat: { flex: 1, flexShrink: 1 },
    statCentred: { alignItems: 'center' },
    textCentred: { textAlign: 'center' },
    statValue: { fontSize: 17, fontWeight: '600', color: R.ink, flexShrink: 1 },
    statLabel: { fontSize: 11, color: R.muted, marginTop: 2, flexShrink: 1 },
    breakdownTitle: { fontSize: 16, fontWeight: '600', color: R.ink, marginBottom: 12, flexShrink: 1 },
    row: { marginBottom: 12 },
    rowHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
    rowLabel: { fontSize: 14, color: R.ink, flexShrink: 1, paddingRight: 8 },
    rowValue: { fontSize: 14, fontWeight: '600', color: R.ink, flexShrink: 1 },
    track: { height: 6, borderRadius: 3, backgroundColor: R.track, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 3, backgroundColor: R.deep },
    fillPart: { backgroundColor: R.sageMid },
});

export default RecapInsightsScreen;
