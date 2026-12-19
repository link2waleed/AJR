/**
 * Home banner for Ramadan ("Ramadan Mubarak", deep green) and the two Eids
 * ("Eid Mubarak", warm cream). Which one, if any, comes from services/islamicSeasons.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { LeafBranch, StoneArch, Blossoms, Crescent, Ornament, GOLD, DEEP_GREEN, CREAM } from './SeasonalArt';

const SeasonalBanner = ({ banner, style }) => {
    if (!banner) return null;
    const isRamadan = banner.id === 'ramadan';
    return (
        <View
            style={[styles.wrap, style]}
            accessible
            accessibilityRole="header"
            accessibilityLabel={banner.title}
        >
            <LinearGradient
                colors={isRamadan ? ['#173D31', '#24503F', '#30594A'] : ['#F7EFE1', '#EEDFC4', '#E6D2AE']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
            />
            <LeafBranch
                width={100}
                height={86}
                style={styles.leaves}
                color={isRamadan ? '#C2B27A' : '#9BAA7C'}
                opacity={isRamadan ? 0.45 : 0.5}
            />
            <StoneArch
                width={86}
                height={102}
                style={styles.arch}
                tone={isRamadan ? '#D9CDB4' : '#FBF6EC'}
                shade={isRamadan ? '#8C826C' : '#D8C7A6'}
                opacity={isRamadan ? 0.6 : 0.9}
            />
            {!isRamadan && <Blossoms style={styles.blossoms} />}
            <View style={styles.content}>
                {isRamadan && <Crescent size={22} style={styles.crescent} />}
                <Text
                    style={[styles.title, { color: isRamadan ? CREAM : DEEP_GREEN }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1}
                >
                    {banner.title}
                </Text>
                <Ornament width={110} color={GOLD} style={styles.ornament} />
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
    wrap: {
        height: 112,
        borderRadius: 22,
        overflow: 'hidden',
        marginBottom: 16,
        justifyContent: 'center',
    },
    leaves: { position: 'absolute', left: -6, top: -4 },
    arch: { position: 'absolute', right: -10, bottom: -6 },
    blossoms: { position: 'absolute', right: 6, bottom: 0 },
    content: { alignItems: 'center', paddingHorizontal: 70 },
    crescent: { marginBottom: 2 },
    title: { fontFamily: 'LibreBaskerville_400Regular', fontSize: 27, letterSpacing: 0.3, flexShrink: 1 },
    ornament: { marginTop: 8 },
});

export default SeasonalBanner;
