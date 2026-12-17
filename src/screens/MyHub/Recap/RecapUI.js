/**
 * Shared pieces of the My Ibadah recap screens (setup, card, insights,
 * consistency): colours from the client's designs, header buttons, cards,
 * the AJR mark, and the hook that loads and computes a recap.
 */
import React from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';

export const R = {
    deep: '#2B4A42',      // buttons, selected chips, dark bands
    deepText: '#FFFFFF',
    title: '#6E8B83',     // large grey-green titles ("My Ibadah", "Insights")
    ink: '#1F2A26',
    muted: '#5F6E68',
    card: 'rgba(255,255,255,0.55)',
    cardBorder: 'rgba(255,255,255,0.85)',
    track: '#E3EBE7',
    sage: '#8DAA9F',
    sageLight: '#C9DBD3',
    sageMid: '#7E9E93',
    cardTop: '#CFE3E1',   // shareable card gradient
    cardBottom: '#ECE5D2',
};

export const ITEM_ICONS = {
    prayer: { lib: MaterialCommunityIcons, name: 'mosque' },
    dhikr: { lib: MaterialCommunityIcons, name: 'lightbulb-on-outline' },
    quran: { lib: MaterialCommunityIcons, name: 'book-open-variant' },
    journal: { lib: MaterialCommunityIcons, name: 'pencil-outline' },
};

export const ItemIcon = ({ id, size = 14, color = R.muted }) => {
    const icon = ITEM_ICONS[id];
    if (!icon) return null;
    const Lib = icon.lib;
    return <Lib name={icon.name} size={size} color={color} />;
};

export const RoundButton = ({ icon, onPress, label, disabled }) => (
    <TouchableOpacity
        style={[ui.round, disabled && { opacity: 0.5 }]}
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
    >
        <Ionicons name={icon} size={20} color={R.ink} />
    </TouchableOpacity>
);

export const Card = ({ style, children }) => <View style={[ui.card, style]}>{children}</View>;

/** AJR moon + leaf mark, as on the splash screen, in the card's ink colour. */
export const AjrMark = ({ size = 18, color = R.deep }) => (
    <View style={{ width: size, height: size }}>
        <Image source={require('../../../../assets/images/moon.png')} style={{ position: 'absolute', width: size, height: size, tintColor: color }} resizeMode="contain" />
        <Image source={require('../../../../assets/images/leaf.png')} style={{ position: 'absolute', width: size * 0.53, height: size * 0.53, top: size * 0.22, left: size * 0.3, tintColor: color }} resizeMode="contain" />
    </View>
);

/** Large title + subtitle block used by Insights / Consistency / setup. */
export const ScreenTitle = ({ title, subtitle, right, titleStyle, subtitleStyle }) => (
    <View style={ui.titleRow}>
        <View style={ui.titleText}>
            <Text style={[ui.bigTitle, titleStyle]}>{title}</Text>
            {subtitle ? <Text style={[ui.subtitle, subtitleStyle]}>{subtitle}</Text> : null}
        </View>
        {right}
    </View>
);

export const DarkBanner = ({ label, text, italic, icon }) => (
    <View style={ui.banner}>
        <View style={ui.bannerText}>
            {label ? <Text style={ui.bannerLabel}>{label}</Text> : null}
            <Text style={[ui.bannerBody, italic && { fontStyle: 'italic', fontWeight: '400' }]}>{text}</Text>
        </View>
        {icon ? (
            <View style={ui.bannerIcon}>
                <Ionicons name={icon} size={18} color={R.deepText} />
            </View>
        ) : null}
    </View>
);

// Live recap data, shared by every recap screen
export { useRecap } from '../../../services/recap/useRecap';

export const ui = StyleSheet.create({
    round: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#000',
        shadowOpacity: 0.06,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 2,
    },
    card: {
        backgroundColor: R.card,
        borderColor: R.cardBorder,
        borderWidth: 1.5,
        borderRadius: 22,
        padding: 16,
        marginBottom: 14,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        marginBottom: 18,
    },
    titleText: {
        flex: 1,
        flexShrink: 1,
        paddingRight: 12,
    },
    bigTitle: {
        fontSize: 34,
        fontWeight: '600',
        color: R.title,
        flexShrink: 1,
    },
    subtitle: {
        fontSize: 21,
        fontWeight: '600',
        color: R.ink,
        marginTop: 2,
        flexShrink: 1,
    },
    banner: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: R.deep,
        borderRadius: 22,
        paddingVertical: 16,
        paddingHorizontal: 18,
    },
    bannerText: {
        flex: 1,
        flexShrink: 1,
    },
    bannerLabel: {
        color: 'rgba(255,255,255,0.75)',
        fontSize: 12,
        marginBottom: 2,
        flexShrink: 1,
    },
    bannerBody: {
        color: R.deepText,
        fontSize: 15,
        fontWeight: '600',
        lineHeight: 21,
        flexShrink: 1,
    },
    bannerIcon: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(255,255,255,0.15)',
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 12,
    },
});
