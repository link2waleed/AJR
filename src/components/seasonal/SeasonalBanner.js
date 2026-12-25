/**
 * Home greeting for Ramadan ("Ramadan Mubarak") and the two Eids ("Eid Mubarak").
 * Which one, if any, comes from services/islamicSeasons.
 *
 * It has no box of its own: the crescent, rules, glow and title sit straight on the
 * Home background, in the gap between the date card and the next-prayer card. The Eids
 * add a star and a scatter of gold dots. Everything is drawn in code, so it stays
 * sharp on every screen and follows the day / evening theme.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { spacing } from '../../theme';
import { wpx } from '../../utils/responsive';

// Drawing area, measured from the design: as wide as the cards, as tall as the gap between them
const W = 345;
const H = 108;
const MOON = { x: 172.5, y: 25 };

const COLORS = {
    day: { title: '#1B5244', gold: '#B98A3C', moon: '#B5853A', glow: 0.5 },
    evening: { title: '#FFFFFF', gold: '#E3C587', moon: '#F0DDB0', glow: 0.14 },
};

// Gold dots for the Eids: [x, y, radius, opacity]
const DOTS = [
    [110.5, 12.2, 1.9, 1], [241.2, 10.4, 1.5, 1], [280.7, 31.1, 1.9, 1], [69.3, 29.3, 1.4, 1],
    [35.4, 53.4, 1.6, 1], [318.4, 58.6, 1.5, 1], [90.1, 9.5, 0.9, 0.9], [151.7, 10.7, 1, 0.9],
    [222, 8.9, 1, 0.9], [259.8, 9.8, 0.9, 0.6], [253.7, 19.5, 0.9, 0.8], [197.2, 5.2, 0.9, 0.8],
    [115.7, 33.3, 0.9, 0.9], [206.1, 34.2, 0.9, 0.9], [231.4, 30.2, 0.8, 0.8], [61.7, 22.6, 0.8, 0.8],
    [82.4, 34.2, 0.8, 0.7], [108.7, 28.7, 0.8, 0.8], [67.2, 17.1, 0.8, 0.6], [84.6, 14.7, 0.8, 0.7],
    [99.5, 17.4, 0.8, 0.6], [131.6, 14, 0.8, 0.6], [207.9, 16.5, 0.8, 0.6], [264.7, 17.4, 0.8, 0.6],
    [136.8, 34.2, 0.7, 0.6], [191.7, 29.3, 0.8, 0.8], [268.4, 28.1, 0.7, 0.6], [301.3, 60.5, 1.1, 0.6],
    [296.1, 70.8, 0.8, 0.6], [26.3, 46.7, 0.8, 0.6], [26.3, 8.2, 0.7, 0.4], [301, 8.5, 0.8, 0.5],
    [45.8, 17.1, 0.6, 0.4], [11.9, 28.4, 0.8, 0.3], [338.3, 28.4, 0.8, 0.3], [331.8, 30.5, 0.6, 0.3],
];

const SeasonalBanner = ({ banner, isEvening = false, style }) => {
    if (!banner) return null;
    const isEid = banner.id !== 'ramadan';
    const c = isEvening ? COLORS.evening : COLORS.day;
    // The Eid crescent is slightly larger, with longer rules
    const moonScale = isEid ? 1 : 0.88;
    const rule = isEid ? { length: 68, gap: 23 } : { length: 59, gap: 20 };
    return (
        <View
            style={[styles.wrap, style]}
            accessible
            accessibilityRole="header"
            accessibilityLabel={banner.title}
        >
            <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} pointerEvents="none">
                <Defs>
                    <RadialGradient id="glow" cx="50%" cy="50%" rx="50%" ry="50%">
                        <Stop offset="0" stopColor="#FFFFFF" stopOpacity={c.glow} />
                        <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={c.glow * 0.45} />
                        <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
                    </RadialGradient>
                    <RadialGradient id="moonGlow" cx="50%" cy="50%" rx="50%" ry="50%">
                        <Stop offset="0" stopColor="#F6DFA6" stopOpacity={isEid ? 0.6 : 0.3} />
                        <Stop offset="1" stopColor="#F6DFA6" stopOpacity={0} />
                    </RadialGradient>
                    <LinearGradient id="ruleLeft" x1="0" y1="0" x2="1" y2="0">
                        <Stop offset="0" stopColor={c.gold} stopOpacity={0} />
                        <Stop offset="1" stopColor={c.gold} stopOpacity={0.9} />
                    </LinearGradient>
                    <LinearGradient id="ruleRight" x1="0" y1="0" x2="1" y2="0">
                        <Stop offset="0" stopColor={c.gold} stopOpacity={0.9} />
                        <Stop offset="1" stopColor={c.gold} stopOpacity={0} />
                    </LinearGradient>
                </Defs>
                <Ellipse cx={W / 2} cy={62} rx={150} ry={46} fill="url(#glow)" />
                <Circle cx={MOON.x} cy={MOON.y} r={22} fill="url(#moonGlow)" />
                <Rect x={MOON.x - rule.gap - rule.length} y={MOON.y - 0.4} width={rule.length} height={0.8} fill="url(#ruleLeft)" />
                <Rect x={MOON.x + rule.gap} y={MOON.y - 0.4} width={rule.length} height={0.8} fill="url(#ruleRight)" />
                <G transform={`translate(${MOON.x} ${MOON.y}) scale(${moonScale})`}>
                    <Path d="M2.5 -10 A10.3 10.3 0 1 0 10.3 6.6 A9.3 9.3 0 1 1 2.5 -10 Z" fill={c.moon} />
                    {isEid && <Circle cx={5.4} cy={-3.4} r={2.5} fill={c.moon} />}
                </G>
                {isEid && DOTS.map(([x, y, r, opacity]) => (
                    <Circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={c.gold} opacity={opacity} />
                ))}
            </Svg>
            <Text
                style={[styles.title, { color: c.title, fontSize: wpx(isEid ? 39 : 35) }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1}
            >
                {banner.title}
            </Text>
        </View>
    );
};

const styles = StyleSheet.create({
    wrap: {
        width: '100%',
        aspectRatio: W / H,
        // Fills the gap itself: cancels the date card's bottom margin
        marginTop: -spacing.lg,
        justifyContent: 'flex-end',
        alignItems: 'center',
    },
    title: {
        fontFamily: 'CormorantGaramond_500Medium',
        letterSpacing: 0.3,
        textAlign: 'center',
        includeFontPadding: false,
        flexShrink: 1,
        // On the title, not the wrapper: padding there would shift the drawing off centre
        marginBottom: '6.5%',
        paddingHorizontal: spacing.sm,
    },
});

export default SeasonalBanner;
