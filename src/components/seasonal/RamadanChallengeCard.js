/**
 * Daily Ramadan Challenge card for a Circle (replaces the Weekly Challenge in Ramadan).
 * Shows today's challenge from the AJR list, how many members completed it today
 * (live), and a button to mark it done, or undo it.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import FirebaseService from '../../services/FirebaseService';
import { LeafBranch, Crescent, GOLD, CREAM } from './SeasonalArt';

const RamadanChallengeCard = ({ challenge, memberIds, currentUserId }) => {
    const [completed, setCompleted] = useState(new Set());
    const [saving, setSaving] = useState(false);
    const idsKey = (memberIds || []).join(',');

    useEffect(() => {
        if (!challenge) return undefined;
        return FirebaseService.listenToRamadanChallenge(challenge.key, memberIds, setCompleted);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [challenge?.key, idsKey]);

    if (!challenge) return null;
    const total = Math.max(memberIds?.length || 0, 1);
    const doneCount = (memberIds || []).filter((id) => completed.has(id)).length;
    const isDone = completed.has(currentUserId);
    const percent = Math.round((doneCount / total) * 100);

    const toggle = async () => {
        if (saving) return;
        setSaving(true);
        // Show it straight away; the live listener confirms
        setCompleted((prev) => {
            const next = new Set(prev);
            if (isDone) next.delete(currentUserId); else next.add(currentUserId);
            return next;
        });
        try {
            await FirebaseService.setRamadanChallengeDone(challenge.key, !isDone);
        } catch (e) {
            console.error('Ramadan challenge update failed:', e);
            setCompleted((prev) => {
                const next = new Set(prev);
                if (isDone) next.add(currentUserId); else next.delete(currentUserId);
                return next;
            });
            Alert.alert('Error', 'Could not update the challenge. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <View style={styles.card}>
            <LinearGradient colors={['#173D31', '#24503F', '#30594A']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
            <LeafBranch width={110} height={94} color="#C2B27A" opacity={0.3} style={styles.leaves} />

            <View style={styles.header}>
                <View style={styles.headerLeft}>
                    <Crescent size={18} />
                    <Text style={styles.kicker}>Daily Ramadan Challenge</Text>
                </View>
                <View style={styles.dayBadge}>
                    <Text maxFontSizeMultiplier={1} style={styles.dayBadgeText}>Day {challenge.day} of 30</Text>
                </View>
            </View>

            <Text style={styles.title}>{challenge.title}</Text>
            <Text style={styles.action}>{challenge.action}</Text>

            <View style={styles.progressRow}>
                <Text style={styles.progressLabel}>{doneCount} of {total} completed today</Text>
                <Text maxFontSizeMultiplier={1} style={styles.progressPercent}>{percent}%</Text>
            </View>
            <View style={styles.bar}>
                <View style={[styles.barFill, { width: `${percent}%` }]} />
            </View>

            <TouchableOpacity
                style={[styles.button, isDone && styles.buttonDone]}
                onPress={toggle}
                disabled={saving}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ checked: isDone }}
                accessibilityHint={isDone ? 'Marks today’s challenge as not done' : 'Marks today’s challenge as done'}
            >
                {saving ? (
                    <ActivityIndicator size="small" color={isDone ? CREAM : '#1E2A25'} />
                ) : (
                    <>
                        <Ionicons name={isDone ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={isDone ? GOLD : '#1E2A25'} />
                        <Text style={[styles.buttonText, isDone && styles.buttonTextDone]}>
                            {isDone ? 'Completed · tap to undo' : 'Mark as completed'}
                        </Text>
                    </>
                )}
            </TouchableOpacity>
        </View>
    );
};

const styles = StyleSheet.create({
    card: { borderRadius: 24, overflow: 'hidden', padding: 18, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.85)' },
    leaves: { position: 'absolute', right: -14, top: -10, transform: [{ scaleX: -1 }] },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
    headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
    kicker: { color: GOLD, fontSize: 13, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', flexShrink: 1 },
    dayBadge: { backgroundColor: 'rgba(245,236,221,0.14)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4, marginLeft: 8 },
    dayBadgeText: { color: CREAM, fontSize: 12, fontWeight: '600' },
    title: { fontFamily: 'LibreBaskerville_400Regular', color: CREAM, fontSize: 21, lineHeight: 28, marginBottom: 8, flexShrink: 1 },
    action: { color: '#E4DCCB', fontSize: 15, lineHeight: 22, marginBottom: 16, flexShrink: 1 },
    progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
    progressLabel: { color: '#E4DCCB', fontSize: 13, flexShrink: 1 },
    progressPercent: { color: GOLD, fontSize: 13, fontWeight: '700', marginLeft: 8, flexShrink: 1 },
    bar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(245,236,221,0.18)', overflow: 'hidden', marginBottom: 16 },
    barFill: { height: 6, borderRadius: 3, backgroundColor: GOLD },
    button: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        backgroundColor: '#F4EAD6', borderRadius: 26, paddingVertical: 13,
    },
    buttonDone: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: 'rgba(201,164,92,0.8)' },
    buttonText: { color: '#1E2A25', fontSize: 15, fontWeight: '700', flexShrink: 1 },
    buttonTextDone: { color: CREAM },
});

export default RamadanChallengeCard;
