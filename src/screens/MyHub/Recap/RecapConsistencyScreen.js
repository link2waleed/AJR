import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, SafeAreaView, ScrollView, ActivityIndicator } from 'react-native';
import HomeGradient from '../../../components/HomeGradient';
import { RECAP_ITEMS, ITEM_LABELS, MONTH_NAMES, MONTH_SHORT } from '../../../services/recap/recapStats';
import { R, Card, RoundButton, ScreenTitle, DarkBanner, useRecap } from './RecapUI';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** Shade for a day: none, some, most, or every tracked ring. */
const shade = (count, total) => {
    if (!count) return null;
    if (count >= total) return 'all';
    return count >= Math.ceil(total / 2) ? 'most' : 'some';
};
const SHADES = {
    all: { backgroundColor: R.deep, color: '#FFFFFF' },
    most: { backgroundColor: R.sageMid, color: '#FFFFFF' },
    some: { backgroundColor: R.sageLight, color: R.ink },
};

const dayCaption = (key, info, total) => {
    const [, m, d] = key.split('-').map(Number);
    const date = `${d} ${MONTH_NAMES[m - 1]}`;
    if (!info) return `${date} · Not in this recap`;
    if (!info.categories) return `${date} · No activity`;
    const names = info.items.map((i) => ITEM_LABELS[i]).join(', ');
    return `${date} · Activity in ${info.categories} of ${total} ${total === 1 ? 'category' : 'categories'}: ${names}`;
};

const MonthCalendar = ({ year, month, byKey, total, selected, onSelect }) => {
    const first = new Date(year, month, 1, 12).getDay();
    const count = new Date(year, month + 1, 0, 12).getDate();
    const cells = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
    return (
        <>
            <View style={styles.weekRow}>
                {WEEKDAYS.map((w, i) => (
                    <View key={i} style={styles.cell}><Text maxFontSizeMultiplier={1} style={styles.weekday}>{w}</Text></View>
                ))}
            </View>
            <View style={styles.grid}>
                {cells.map((day, i) => {
                    if (!day) return <View key={`b${i}`} style={styles.cell} />;
                    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                    const info = byKey[key];
                    const s = info ? shade(info.categories, total) : null;
                    const look = s ? SHADES[s] : null;
                    return (
                        <View key={key} style={styles.cell}>
                            <TouchableOpacity
                                style={[styles.day, !info && styles.dayOut, look && { backgroundColor: look.backgroundColor }, selected === key && styles.daySelected]}
                                onPress={() => onSelect(key)}
                                accessibilityLabel={dayCaption(key, info, total)}
                            >
                                <Text maxFontSizeMultiplier={1} style={[styles.dayText, look && { color: look.color }, !info && styles.dayTextOut]}>{day}</Text>
                            </TouchableOpacity>
                        </View>
                    );
                })}
            </View>
        </>
    );
};

/** Year view: one row of small squares per month. */
const YearGrid = ({ year, byKey, total, onSelect, selected }) => (
    <View>
        {MONTH_SHORT.map((label, m) => {
            const count = new Date(year, m + 1, 0, 12).getDate();
            return (
                <View key={label} style={styles.yearRow}>
                    <Text maxFontSizeMultiplier={1} style={styles.yearLabel}>{label}</Text>
                    <View style={styles.yearCells}>
                        {Array.from({ length: count }, (_, i) => {
                            const key = `${year}-${String(m + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
                            const info = byKey[key];
                            const s = info ? shade(info.categories, total) : null;
                            return (
                                <TouchableOpacity
                                    key={key}
                                    onPress={() => onSelect(key)}
                                    style={[styles.yearCell, s && { backgroundColor: SHADES[s].backgroundColor }, !info && styles.dayOut, selected === key && styles.yearCellSelected]}
                                    accessibilityLabel={dayCaption(key, info, total)}
                                />
                            );
                        })}
                    </View>
                </View>
            );
        })}
    </View>
);

const RecapConsistencyScreen = ({ navigation, route }) => {
    const { selection } = route.params;
    const { recap, loading, error } = useRecap(selection, RECAP_ITEMS);
    const c = recap?.consistency;
    const byKey = useMemo(() => Object.fromEntries((c?.perDay || []).map((d) => [d.key, d])), [c]);
    const lastActive = useMemo(() => [...(c?.perDay || [])].reverse().find((d) => d.categories > 0)?.key, [c]);
    const [picked, setPicked] = useState(null);
    const selected = picked || lastActive || c?.perDay[c.perDay.length - 1]?.key;
    const isYear = selection.period === 'year';
    const maxTotal = Math.max(1, ...(c?.trend || []).map((t) => t.total));

    return (
        <HomeGradient>
            <SafeAreaView style={styles.safe}>
                <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
                    <ScreenTitle
                        title="Consistency"
                        subtitle={recap?.range.label || ''}
                        right={<RoundButton icon="chevron-back" label="Back" onPress={() => navigation.goBack()} />}
                    />

                    {loading ? (
                        <View style={styles.center}><ActivityIndicator color={R.deep} /></View>
                    ) : error || !c ? (
                        <View style={styles.center}><Text style={styles.muted}>Could not load your recap. Check your connection and try again.</Text></View>
                    ) : (
                        <>
                            <Card style={styles.statsCard}>
                                <View style={styles.stat}>
                                    <Text style={styles.statValue}>{c.daysActive}<Text style={styles.statOutOf}>/{c.outOf}</Text></Text>
                                    <Text style={styles.statLabel}>days active</Text>
                                </View>
                                <View style={styles.stat}>
                                    <Text style={styles.statValue}>{c.longestStreak} {c.longestStreak === 1 ? 'day' : 'days'}</Text>
                                    <Text style={styles.statLabel}>longest streak</Text>
                                </View>
                                <View style={styles.stat}>
                                    <Text style={styles.statValue}>{c.currentStreak} {c.currentStreak === 1 ? 'day' : 'days'}</Text>
                                    <Text style={styles.statLabel}>current streak</Text>
                                </View>
                            </Card>

                            <Card>
                                {isYear ? (
                                    <YearGrid year={selection.year} byKey={byKey} total={c.categoryCount} selected={selected} onSelect={setPicked} />
                                ) : (
                                    <MonthCalendar year={selection.year} month={selection.month} byKey={byKey} total={c.categoryCount} selected={selected} onSelect={setPicked} />
                                )}
                                {selected ? <Text style={styles.caption}>{dayCaption(selected, byKey[selected], c.categoryCount)}</Text> : null}
                            </Card>

                            <Card>
                                <Text style={styles.cardTitle}>{isYear ? 'Monthly trend' : 'Weekly trend'}</Text>
                                <View style={styles.bars}>
                                    {c.trend.map((t) => {
                                        const full = t.total > 0 && t.active === t.total;
                                        return (
                                            <View key={t.label} style={styles.barCol}>
                                                <Text maxFontSizeMultiplier={1} style={styles.barValue}>{t.active}/{t.total}</Text>
                                                <View style={styles.barSlot}>
                                                    <View style={[
                                                        styles.bar,
                                                        full ? styles.barFull : styles.barPart,
                                                        { height: `${Math.max(6, (t.active / maxTotal) * 100)}%` },
                                                        !t.active && styles.barEmpty,
                                                    ]} />
                                                </View>
                                                <Text maxFontSizeMultiplier={1} style={styles.barLabel}>{t.label}</Text>
                                            </View>
                                        );
                                    })}
                                </View>
                            </Card>

                            {c.milestone ? <DarkBanner label="Milestone" text={c.milestone} icon="checkmark" /> : null}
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
    center: { minHeight: 260, alignItems: 'center', justifyContent: 'center' },
    muted: { color: R.muted, fontSize: 14, textAlign: 'center', flexShrink: 1 },
    statsCard: { flexDirection: 'row', gap: 8 },
    stat: { flex: 1, flexShrink: 1 },
    statValue: { fontSize: 20, fontWeight: '700', color: R.ink, flexShrink: 1 },
    statOutOf: { fontSize: 13, fontWeight: '400', color: R.muted },
    statLabel: { fontSize: 11, color: R.muted, marginTop: 2, flexShrink: 1 },
    weekRow: { flexDirection: 'row' },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    // 14.28% not 100/7: rounding made 7 cells overflow the row and wrap after 6
    cell: { width: '14.28%', alignItems: 'center', paddingVertical: 4 },
    weekday: { fontSize: 12, color: R.muted, fontWeight: '600' },
    day: {
        width: 34,
        height: 34,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.8)',
    },
    dayOut: { opacity: 0.35 },
    daySelected: { borderWidth: 2, borderColor: R.ink },
    dayText: { fontSize: 13, color: R.ink, fontWeight: '500' },
    dayTextOut: { color: R.muted },
    caption: { fontSize: 12, color: R.muted, textAlign: 'center', marginTop: 10, flexShrink: 1 },
    yearRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 5 },
    yearLabel: { width: 32, fontSize: 11, color: R.muted, flexShrink: 1 },
    yearCells: { flex: 1, flexDirection: 'row', flexWrap: 'nowrap', gap: 1.5 },
    yearCell: { flex: 1, aspectRatio: 0.7, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.85)' },
    yearCellSelected: { borderWidth: 1, borderColor: R.ink },
    cardTitle: { fontSize: 16, fontWeight: '600', color: R.ink, marginBottom: 12, flexShrink: 1 },
    bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
    barCol: { flex: 1, alignItems: 'center' },
    barValue: { fontSize: 11, color: R.ink, marginBottom: 4 },
    barSlot: { height: 64, width: '100%', justifyContent: 'flex-end' },
    bar: { width: '100%', borderRadius: 8 },
    barFull: { backgroundColor: R.deep },
    barPart: { backgroundColor: R.sageMid },
    barEmpty: { backgroundColor: R.track },
    barLabel: { fontSize: 10, color: R.muted, marginTop: 4 },
});

export default RecapConsistencyScreen;
