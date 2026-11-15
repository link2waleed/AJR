/**
 * Warns when the phone's settings stop prayer notifications from showing
 * (notifications off for AJR, hidden on iOS, or an Android category turned
 * off). Shows nothing when all is well or no prayer is switched on.
 *
 * Re-checks when the screen gains focus, when the user comes back from the
 * phone's Settings, and whenever `refreshKey` changes.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking, AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import NotificationService from '../services/NotificationService';
import { colors } from '../theme';
import { fs as rfs, wpx, hpx } from '../utils/responsive';

const NotificationHealthBanner = ({ refreshKey, style }) => {
    const [problem, setProblem] = useState(null);

    const check = useCallback(async () => {
        setProblem(await NotificationService.getDeliveryProblem());
    }, []);

    useFocusEffect(useCallback(() => { check(); }, [check]));
    useEffect(() => { check(); }, [check, refreshKey]);
    useEffect(() => {
        const sub = AppState.addEventListener('change', (state) => { if (state === 'active') check(); });
        return () => sub.remove();
    }, [check]);

    if (!problem) return null;

    const onPress = async () => {
        if (problem.reason === 'not-asked') {
            const granted = await NotificationService.requestPermissions();
            if (granted) await NotificationService.resyncPrayerNotifications();
            check();
            return;
        }
        Linking.openSettings().catch(() => { });
    };

    return (
        <View style={[styles.card, style]} accessibilityRole="alert">
            <View style={styles.row}>
                <Ionicons name="notifications-off-outline" size={22} color={WARN} style={styles.icon} />
                <View style={styles.textBlock}>
                    <Text style={styles.title}>{problem.title}</Text>
                    <Text style={styles.message}>{problem.message}</Text>
                </View>
            </View>
            <TouchableOpacity style={styles.button} onPress={onPress} activeOpacity={0.8} accessibilityRole="button">
                <Text style={styles.buttonText}>{problem.reason === 'not-asked' ? 'Allow notifications' : 'Open Settings'}</Text>
            </TouchableOpacity>
        </View>
    );
};

const WARN = '#9A5B13';

const styles = StyleSheet.create({
    card: {
        backgroundColor: '#FBF1E1',
        borderColor: '#E8C99A',
        borderWidth: 1,
        borderRadius: wpx(14),
        padding: wpx(14),
        marginBottom: hpx(14),
    },
    row: {
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    icon: {
        marginRight: wpx(10),
        marginTop: hpx(1),
    },
    textBlock: {
        flex: 1,
        flexShrink: 1,
    },
    title: {
        fontSize: rfs(15),
        fontWeight: '600',
        color: WARN,
        marginBottom: hpx(3),
        flexShrink: 1,
    },
    message: {
        fontSize: rfs(13),
        lineHeight: rfs(18),
        color: colors.text.black,
        flexShrink: 1,
    },
    button: {
        alignSelf: 'flex-start',
        marginTop: hpx(10),
        marginLeft: wpx(32),
        backgroundColor: WARN,
        borderRadius: wpx(10),
        paddingVertical: hpx(8),
        paddingHorizontal: wpx(14),
    },
    buttonText: {
        color: '#FFFFFF',
        fontSize: rfs(14),
        fontWeight: '600',
    },
});

export default NotificationHealthBanner;
