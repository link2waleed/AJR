/**
 * Decorative pieces for the Ramadan / Eid banners and pop-ups, drawn in code so no
 * image files are needed (the designer's painted artwork can replace them later):
 * a leafy branch, a stone arch, a gold crescent and the gold ornament rule.
 */
import React from 'react';
import { View, Image, StyleSheet } from 'react-native';
import Svg, { Path, Ellipse, G, Rect, Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import moon from '../../../assets/images/moon.png';

export const GOLD = '#C9A45C';
export const GOLD_LIGHT = '#E2C88F';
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

/** A stone arch with a column, standing on the right edge. */
export const StoneArch = ({ width = 110, height = 130, tone = '#EADFCB', shade = '#CDBFA6', opacity = 0.9, style }) => (
    <Svg width={width} height={height} viewBox="0 0 110 130" style={style} pointerEvents="none">
        <Defs>
            <SvgGradient id="stone" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={shade} stopOpacity={opacity} />
                <Stop offset="1" stopColor={tone} stopOpacity={opacity} />
            </SvgGradient>
        </Defs>
        {/* arch opening: outer stone band */}
        <Path d="M10 130 V58 C10 22 40 4 70 4 C92 4 110 14 110 14 V130 H92 V60 C92 36 80 24 66 24 C46 24 28 40 28 62 V130 Z" fill="url(#stone)" />
        {/* column capital and shaft */}
        <Rect x={84} y={52} width={26} height={8} rx={1} fill={tone} opacity={opacity} />
        <Rect x={88} y={60} width={22} height={70} fill={tone} opacity={opacity * 0.95} />
        <Rect x={88} y={60} width={4} height={70} fill={shade} opacity={opacity * 0.6} />
    </Svg>
);

/** Small white blossoms (Eid). */
export const Blossoms = ({ width = 70, height = 60, style }) => {
    const flowers = [[18, 40, 7], [34, 30, 9], [50, 44, 7], [28, 50, 5], [56, 26, 6]];
    return (
        <Svg width={width} height={height} viewBox="0 0 70 60" style={style} pointerEvents="none">
            {flowers.map(([x, y, r], i) => (
                <G key={i}>
                    {[0, 72, 144, 216, 288].map((a) => (
                        <Ellipse key={a} cx={x} cy={y - r * 0.6} rx={r * 0.42} ry={r * 0.62} fill="#FFFDF8" opacity={0.95} transform={`rotate(${a} ${x} ${y})`} />
                    ))}
                    <Circle cx={x} cy={y} r={r * 0.28} fill={GOLD_LIGHT} />
                </G>
            ))}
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
