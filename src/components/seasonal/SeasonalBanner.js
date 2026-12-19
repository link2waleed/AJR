/**
 * Home banner for Ramadan ("Ramadan Mubarak", deep green) and the two Eids
 * ("Eid Mubarak", warm cream). Which one, if any, comes from services/islamicSeasons.
 * Backgrounds are the artwork from the AJR mock-ups (assets/images/seasonal), with
 * the title drawn by the app so it stays sharp and readable.
 */
import React from 'react';
import { View, Text, StyleSheet, ImageBackground } from 'react-native';
import { Crescent, Ornament, GOLD, DEEP_GREEN, CREAM } from './SeasonalArt';

const BACKGROUNDS = {
    ramadan: require('../../../assets/images/seasonal/banner-ramadan.jpg'),
    eid: require('../../../assets/images/seasonal/banner-eid.jpg'),
};
const ASPECT = 1100 / 218; // the mock-up banner's proportions

const SeasonalBanner = ({ banner, style }) => {
    if (!banner) return null;
    const isRamadan = banner.id === 'ramadan';
    return (
        <ImageBackground
            source={isRamadan ? BACKGROUNDS.ramadan : BACKGROUNDS.eid}
            style={[styles.wrap, style]}
            imageStyle={styles.image}
            resizeMode="cover"
            accessible
            accessibilityRole="header"
            accessibilityLabel={banner.title}
        >
            <View style={styles.content}>
                {isRamadan && <Crescent size={15} style={styles.crescent} />}
                <Text
                    style={[styles.title, isRamadan ? styles.titleRamadan : styles.titleEid]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={1}
                >
                    {banner.title}
                </Text>
                <Ornament width={isRamadan ? 92 : 104} color={GOLD} style={styles.ornament} />
            </View>
        </ImageBackground>
    );
};

const styles = StyleSheet.create({
    wrap: {
        width: '100%',
        aspectRatio: ASPECT,
        borderRadius: 18,
        overflow: 'hidden',
        marginBottom: 16,
        justifyContent: 'center',
    },
    image: { borderRadius: 18 },
    content: { alignItems: 'center', paddingHorizontal: '22%' },
    crescent: { marginBottom: 1 },
    title: { fontFamily: 'LibreBaskerville_400Regular', letterSpacing: 0.2, flexShrink: 1 },
    titleRamadan: { color: CREAM, fontSize: 22 },
    titleEid: { color: DEEP_GREEN, fontSize: 27 },
    ornament: { marginTop: 5 },
});

export default SeasonalBanner;
