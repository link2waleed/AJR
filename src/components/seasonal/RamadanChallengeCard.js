/**
 * Daily Ramadan Challenge card for a Circle (replaces the Weekly Challenge in Ramadan).
 * A Ramadan artwork header (same art as the Home banner), today's challenge from the
 * AJR list, who in the Circle has done it (live), and a button to mark it done or undo.
 * With `onToggle`, tapping the header folds it to one line (title + done button).
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import FirebaseService from '../../services/FirebaseService';
import { Crescent, Ornament, GOLD, DEEP_GREEN, CREAM } from './SeasonalArt';

const HEADER_ART = require('../../../assets/images/seasonal/banner-ramadan.jpg');
const HEADER_ASPECT = 1100 / 218;
const INK = '#1E2A25';
const MUTED = '#5E6B65';
const initial = (name) => (String(name || '').trim()[0] || '?').toUpperCase();

const RamadanChallengeCard = ({ challenge, members = [], currentUserId, expanded = true, onToggle }) => {
    const [completed, setCompleted] = useState(new Set());
    const [saving, setSaving] = useState(false);
    const memberIds = members.map((m) => m.userId).filter(Boolean);
    const idsKey = memberIds.join(',');

    useEffect(() => {
        if (!challenge) return undefined;
        return FirebaseService.listenToRamadanChallenge(challenge.key, memberIds, setCompleted);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [challenge?.key, idsKey]);

    if (!challenge) return null;
    const total = Math.max(memberIds.length, 1);
    const doneCount = memberIds.filter((id) => completed.has(id)).length;
    const isDone = completed.has(currentUserId);
    const percent = Math.round((doneCount / total) * 100);

    const toggle = async () => {
        if (saving) return;
        setSaving(true);
        // Show it straight away; the live listener confirms
        const flip = (prev, add) => {
            const next = new Set(prev);
            if (add) next.add(currentUserId); else next.delete(currentUserId);
            return next;
        };
        setCompleted((prev) => flip(prev, !isDone));
        try {
            await FirebaseService.setRamadanChallengeDone(challenge.key, !isDone);
        } catch (e) {
            console.error('Ramadan challenge update failed:', e);
            setCompleted((prev) => flip(prev, isDone));
            Alert.alert('Error', 'Could not update the challenge. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const Header = onToggle ? TouchableOpacity : View;
    const headerProps = onToggle ? {
        onPress: onToggle,
        activeOpacity: 0.85,
        accessibilityRole: 'button',
        accessibilityState: { expanded },
        accessibilityLabel: `Daily Ramadan Challenge, Day ${challenge.day} of 30`,
        accessibilityHint: expanded ? 'Hides the challenge details' : 'Shows the challenge details',
    } : { accessibilityRole: 'header' };

    return (
        <View style={styles.card}>
            <Header style={styles.header} {...headerProps}>
                <Image source={HEADER_ART} style={styles.headerArt} resizeMode="cover" />
                <View style={styles.headerRow}>
                    <Crescent size={14} />
                    <Text style={styles.kicker} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1}>
                        Daily Ramadan Challenge
                    </Text>
                </View>
                <Text style={styles.day} maxFontSizeMultiplier={1}>Day {challenge.day} of 30</Text>
                {onToggle && (
                    <View style={styles.chevron}>
                        <View style={styles.chevronCircle}>
                            <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={CREAM} />
                        </View>
                    </View>
                )}
            </Header>

            {!expanded && (
                <View style={styles.compact}>
                    <View style={styles.compactText}>
                        <Text style={styles.compactTitle} numberOfLines={1}>{challenge.title}</Text>
                        <Text style={styles.progressLabel}>{doneCount} of {total} completed today</Text>
                    </View>
                    <TouchableOpacity
                        style={[styles.compactButton, isDone && styles.compactButtonDone]}
                        onPress={toggle}
                        disabled={saving}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityState={{ checked: isDone }}
                        accessibilityLabel={isDone ? 'Completed today' : 'Mark as completed'}
                        accessibilityHint={isDone ? 'Marks today’s challenge as not done' : 'Marks today’s challenge as done'}
                    >
                        {saving ? (
                            <ActivityIndicator size="small" color={isDone ? DEEP_GREEN : CREAM} />
                        ) : (
                            <>
                                <Ionicons name={isDone ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={isDone ? GOLD : CREAM} />
                                <Text style={isDone ? styles.compactButtonTextDone : styles.compactButtonText}>{isDone ? 'Done' : 'Mark done'}</Text>
                            </>
                        )}
                    </TouchableOpacity>
                </View>
            )}

            {expanded && <View style={styles.body}>
                <Text style={styles.title}>{challenge.title}</Text>
                <Ornament width={72} color={GOLD} style={styles.ornament} />
                <Text style={styles.action}>{challenge.action}</Text>

                <View style={styles.progressRow}>
                    <Text style={styles.progressLabel}>{doneCount} of {total} completed today</Text>
                    <Text maxFontSizeMultiplier={1} style={styles.progressPercent}>{percent}%</Text>
                </View>
                <View style={styles.bar}>
                    <View style={[styles.barFill, { width: `${percent}%` }]} />
                </View>

                {members.length > 0 && (
                    <View style={styles.members} accessibilityLabel={`${doneCount} of ${total} members completed today`}>
                        {members.slice(0, 8).map((m) => {
                            const done = completed.has(m.userId);
                            return (
                                <View key={m.userId || m.name} style={[styles.avatar, done && styles.avatarDone]}>
                                    <Text maxFontSizeMultiplier={1} style={[styles.avatarText, done && styles.avatarTextDone]}>{initial(m.name)}</Text>
                                    {done && (
                                        <View style={styles.tick}>
                                            <Ionicons name="checkmark" size={9} color="#FFFFFF" />
                                        </View>
                                    )}
                                </View>
                            );
                        })}
                        {members.length > 8 && <Text style={styles.more}>+{members.length - 8}</Text>}
                    </View>
                )}

                <TouchableOpacity
                    style={[styles.button, isDone && styles.buttonDone]}
                    onPress={toggle}
                    disabled={saving}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityState={{ checked: isDone }}
                    accessibilityHint={isDone ? 'Marks today’s challenge as not done' : 'Marks today’s challenge as done'}
                >
                    {saving ? (
                        <ActivityIndicator size="small" color={isDone ? DEEP_GREEN : CREAM} />
                    ) : isDone ? (
                        <>
                            <Ionicons name="checkmark-circle" size={20} color={GOLD} />
                            <Text style={styles.buttonTextDone}>Completed today</Text>
                            <Text style={styles.undo}>· Undo</Text>
                        </>
                    ) : (
                        <>
                            <Ionicons name="ellipse-outline" size={18} color={CREAM} />
                            <Text style={styles.buttonText}>Mark as completed</Text>
                        </>
                    )}
                </TouchableOpacity>
            </View>}
        </View>
    );
};

const styles = StyleSheet.create({
    card: {
        borderRadius: 24,
        overflow: 'hidden',
        backgroundColor: '#FBF5EA',
        borderWidth: 1.5,
        borderColor: '#FFFFFF',
    },
    header: { width: '100%', aspectRatio: HEADER_ASPECT, justifyContent: 'center', alignItems: 'center', paddingHorizontal: '20%' },
    // pinned to the edges: a 100% width would only cover the space inside the padding
    headerArt: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, width: undefined, height: undefined },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
    kicker: { color: GOLD, fontSize: 12, fontWeight: '700', letterSpacing: 1.4, textTransform: 'uppercase', flexShrink: 1 },
    day: { color: CREAM, fontFamily: 'LibreBaskerville_400Regular', fontSize: 15, marginTop: 4 },
    chevron: { position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center' },
    chevronCircle: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(8, 43, 28, 0.75)', alignItems: 'center', justifyContent: 'center' },
    compact: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 12 },
    compactText: { flex: 1, flexShrink: 1 },
    compactTitle: { fontFamily: 'LibreBaskerville_400Regular', color: DEEP_GREEN, fontSize: 16, marginBottom: 2, flexShrink: 1 },
    compactButton: {
        flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0,
        backgroundColor: DEEP_GREEN, borderRadius: 18, paddingVertical: 8, paddingHorizontal: 14,
    },
    compactButtonDone: { backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: GOLD },
    compactButtonText: { color: CREAM, fontSize: 13, fontWeight: '700', flexShrink: 1 },
    compactButtonTextDone: { color: DEEP_GREEN, fontSize: 13, fontWeight: '700', flexShrink: 1 },
    body: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20 },
    title: { fontFamily: 'LibreBaskerville_400Regular', color: DEEP_GREEN, fontSize: 22, lineHeight: 30, textAlign: 'center', flexShrink: 1 },
    ornament: { alignSelf: 'center', marginTop: 8, marginBottom: 12 },
    action: { color: INK, fontSize: 15, lineHeight: 22, textAlign: 'center', marginBottom: 18, flexShrink: 1 },
    progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
    progressLabel: { color: MUTED, fontSize: 13, flexShrink: 1 },
    progressPercent: { color: '#B08A3E', fontSize: 13, fontWeight: '700', marginLeft: 8, flexShrink: 1 },
    bar: { height: 6, borderRadius: 3, backgroundColor: '#EADFC9', overflow: 'hidden' },
    barFill: { height: 6, borderRadius: 3, backgroundColor: GOLD },
    members: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
    avatar: {
        width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
        backgroundColor: '#EFE6D4', borderWidth: 1.5, borderColor: '#E2D5BB',
    },
    avatarDone: { backgroundColor: '#F4E3BC', borderColor: GOLD },
    avatarText: { color: MUTED, fontSize: 13, fontWeight: '700' },
    avatarTextDone: { color: '#7A5B1E' },
    tick: {
        position: 'absolute', right: -3, bottom: -3, width: 15, height: 15, borderRadius: 8,
        backgroundColor: DEEP_GREEN, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#FBF5EA',
    },
    more: { color: MUTED, fontSize: 13, alignSelf: 'center', flexShrink: 1 },
    button: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        backgroundColor: DEEP_GREEN, borderRadius: 26, paddingVertical: 14, marginTop: 18,
    },
    buttonDone: { backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: GOLD },
    buttonText: { color: CREAM, fontSize: 15, fontWeight: '700', flexShrink: 1 },
    buttonTextDone: { color: DEEP_GREEN, fontSize: 15, fontWeight: '700', flexShrink: 1 },
    undo: { color: MUTED, fontSize: 14, flexShrink: 1 },
});

export default RamadanChallengeCard;
