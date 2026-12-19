/**
 * A card with a tappable header that shows or hides its content ("drop-down"),
 * used on the Circle page so sections don't each take up a whole screen.
 *
 * - `summary` is shown in the header while the card is closed (e.g. "2 members").
 * - `action` (e.g. "+ Send Nudge") stays in the header whether open or closed.
 * - useOpenSections remembers on the phone which cards each person left open.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, LayoutAnimation } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, borderRadius } from '../theme';
import { fs as rfs, wpx, hpx } from '../utils/responsive';

const animate = () => LayoutAnimation.configureNext(LayoutAnimation.create(180, 'easeInEaseOut', 'opacity'));

/**
 * Which sections are open: { [key]: boolean }, starting from `defaults` and then
 * what this person chose last time (saved under `storageKey`).
 */
export const useOpenSections = (storageKey, defaults) => {
    const [open, setOpen] = useState(defaults);

    useEffect(() => {
        let live = true;
        AsyncStorage.getItem(storageKey)
            .then((raw) => {
                const saved = raw ? JSON.parse(raw) : null;
                if (live && saved && typeof saved === 'object') setOpen((current) => ({ ...current, ...saved }));
            })
            .catch(() => { });
        return () => { live = false; };
    }, [storageKey]);

    const toggle = useCallback((key) => {
        animate();
        setOpen((current) => {
            const next = { ...current, [key]: !current[key] };
            AsyncStorage.setItem(storageKey, JSON.stringify(next)).catch(() => { });
            return next;
        });
    }, [storageKey]);

    return [open, toggle];
};

const CollapsibleCard = ({ title, summary, action, expanded, onToggle, children, style }) => (
    <View style={[styles.card, style]}>
        <View style={styles.headerRow}>
            <TouchableOpacity
                style={styles.headerTouch}
                onPress={onToggle}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                accessibilityLabel={summary && !expanded ? `${title}, ${summary}` : title}
                accessibilityHint={expanded ? 'Hides this section' : 'Shows this section'}
            >
                <Text style={styles.title}>{title}</Text>
                {!expanded && !!summary && <Text style={styles.summary} numberOfLines={1}>{summary}</Text>}
            </TouchableOpacity>
            {action}
            <TouchableOpacity
                onPress={onToggle}
                hitSlop={12}
                style={styles.chevron}
                importantForAccessibility="no"
                accessibilityElementsHidden
            >
                <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={colors.text.grey} />
            </TouchableOpacity>
        </View>
        {expanded && (
            <View style={styles.body}>
                <View style={styles.divider} />
                {children}
            </View>
        )}
    </View>
);

const styles = StyleSheet.create({
    card: {
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.xl,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm + hpx(2),
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
    },
    headerTouch: {
        flex: 1,
        flexShrink: 1,
        paddingVertical: hpx(4),
    },
    title: {
        fontSize: rfs(16),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        flexShrink: 1,
    },
    summary: {
        fontSize: typography.fontSize.xs,
        color: colors.text.grey,
        marginTop: hpx(2),
        flexShrink: 1,
    },
    chevron: {
        paddingLeft: spacing.xxs,
    },
    body: {
        marginTop: spacing.xs,
    },
    divider: {
        height: hpx(1),
        backgroundColor: colors.border.grey,
        marginBottom: spacing.sm,
        marginHorizontal: spacing.xxs,
    },
});

export default CollapsibleCard;
