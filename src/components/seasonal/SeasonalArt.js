/**
 * Small decorative pieces drawn in code: the gold crescent and the gold ornament rule. The banner and pop-up backgrounds
 * are images from the AJR mock-ups (assets/images/seasonal).
 */
import React from 'react';
import { View, Image, StyleSheet } from 'react-native';
import moon from '../../../assets/images/moon.png';

export const GOLD = '#C9A45C';
export const DEEP_GREEN = '#1F4A3D';
export const CREAM = '#F5ECDD';

/** Gold crescent (the AJR moon, tinted). */
export const Crescent = ({ size = 22, color = GOLD, style }) => (
    <Image source={moon} style={[{ width: size, height: size, tintColor: color }, style]} resizeMode="contain" />
);

/** Gold rule with a small diamond in the middle. */
export const Ornament = ({ width = 120, color = GOLD, style }) => (
    <View style={[styles.ornament, { width }, style]} pointerEvents="none">
        <View style={[styles.rule, { backgroundColor: color }]} />
        <View style={[styles.diamond, { borderColor: color }]} />
        <View style={[styles.rule, { backgroundColor: color }]} />
    </View>
);

const styles = StyleSheet.create({
    ornament: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
    rule: { flex: 1, height: 1 },
    diamond: { width: 7, height: 7, borderWidth: 1, transform: [{ rotate: '45deg' }], marginHorizontal: 6 },
});
