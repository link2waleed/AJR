/**
 * Small decorative pieces drawn in code: a leafy branch (Circle challenge card),
 * the gold crescent and the gold ornament rule. The banner and pop-up backgrounds
 * are images from the AJR mock-ups (assets/images/seasonal).
 */
import React from 'react';
import { View, Image, StyleSheet } from 'react-native';
import Svg, { Path, Ellipse, G } from 'react-native-svg';
import moon from '../../../assets/images/moon.png';

export const GOLD = '#C9A45C';
export const DEEP_GREEN = '#1F4A3D';
export const CREAM = '#F5ECDD';

/** A branch of leaves coming in from the top-left corner. */
export const LeafBranch = ({ width = 140, height = 120, color = '#B7C98E', opacity = 0.55, style }) => {
    const leaves = [
        [28, 20, -35], [44, 34, 25], [58, 30, -50], [70, 48, 15], [84, 46, -40],
        [96, 64, 20], [108, 62, -45], [118, 80, 10], [36, 46, 70], [62, 64, 60],
    ];
    return (
        <Svg width={width} height={height} viewBox="0 0 140 120" style={style} pointerEvents="none">
            <G opacity={opacity}>
                <Path d="M0 6 C 40 20, 80 40, 130 92" stroke={color} strokeWidth={1.6} fill="none" />
                {leaves.map(([x, y, r], i) => (
                    <Ellipse key={i} cx={x} cy={y} rx={11} ry={4.2} fill={color} transform={`rotate(${r} ${x} ${y})`} />
                ))}
            </G>
        </Svg>
    );
};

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
