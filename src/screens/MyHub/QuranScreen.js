import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView, FlatList, Image, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useIsFocused } from '@react-navigation/native';
import HomeGradient from '../../components/HomeGradient';
import { colors, spacing, borderRadius, typography } from '../../theme';
import { SURAHS } from '../../data/surahData';
import { JUZS } from '../../data/juzData';
import { searchSurahs, searchJuzs } from '../../services/quranSearch';
import { wp, hp, fs as rfs, wpx, hpx } from '../../utils/responsive';


const QuranScreen = ({ navigation }) => {
    const [activeTab, setActiveTab] = useState('Surah');
    const [surahs, setSurahs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [lastReadSurah, setLastReadSurah] = useState(null);
    const [lastReadJuz, setLastReadJuz] = useState(null);
    const [query, setQuery] = useState('');
    const isFocused = useIsFocused();

    const handleBack = () => navigation.goBack();

    React.useEffect(() => {
        if (isFocused) {
            loadLastRead();
        }
    }, [isFocused]);

    const loadLastRead = async () => {
        try {
            const [surahData, juzData] = await Promise.all([
                AsyncStorage.getItem('lastReadSurah'),
                AsyncStorage.getItem('lastReadJuz'),
            ]);
            if (surahData) setLastReadSurah(JSON.parse(surahData));
            if (juzData) setLastReadJuz(JSON.parse(juzData));
        } catch (error) {
            console.error('Error loading last read:', error);
        }
    };

    const handleContinuePress = () => {
        const currentLastRead = activeTab === 'Surah' ? lastReadSurah : lastReadJuz;
        if (currentLastRead) {
            const ayahParams = currentLastRead.lastAyahNumber
                ? {
                    initialAyahNumber: currentLastRead.lastAyahNumber,
                    initialAyahSurahNumber: currentLastRead.lastAyahSurahNumber,
                    initialTab: 'Translation',
                }
                : { initialTab: 'Translation' };

            if (currentLastRead.type === 'Juz') {
                navigation.navigate('SurahDetail', { juz: currentLastRead.data, ...ayahParams });
            } else {
                navigation.navigate('SurahDetail', { surah: currentLastRead.data, ...ayahParams });
            }
        }
    };

    React.useEffect(() => {
        if (activeTab === 'Surah') {
            fetchSurahs();
        } else {
            setLoading(false);
        }
    }, []);

    const fetchSurahs = async () => {
        try {
            setLoading(true);
            const response = await fetch('https://api.alquran.cloud/v1/surah');
            const data = await response.json();
            if (data.code === 200) {
                setSurahs(data.data);
            }
        } catch (error) {
            console.error('Error fetching surahs:', error);
        } finally {
            setLoading(false);
        }
    };

    const renderItem = ({ item }) => {
        if (activeTab === 'Surah') {
            return (
                <TouchableOpacity
                    style={styles.listItem}
                    onPress={() => navigation.navigate('SurahDetail', { surah: item })}
                >
                    <View style={styles.numberContainer}>
                        <Text maxFontSizeMultiplier={1} style={styles.numberText}>{item.number}</Text>
                    </View>
                    <View style={styles.itemInfo}>
                        <View style={styles.headerRow}>
                            <Text style={styles.nameText}>{item.englishName} - </Text>
                            <Text style={[styles.arabicText, { fontFamily: 'System' }]}>{item.name}</Text>
                        </View>
                        <Text style={styles.detailsText}>{item.englishNameTranslation} | {item.numberOfAyahs} Verses</Text>
                    </View>
                    {/* <TouchableOpacity style={styles.bookmarkButton}>
                        <Ionicons name="bookmark-outline" size={20} color={colors.text.grey} />
                    </TouchableOpacity> */}
                </TouchableOpacity>
            );
        } else {
            return (
                <TouchableOpacity
                    style={styles.listItem}
                    onPress={() => navigation.navigate('SurahDetail', { juz: item })}
                >
                    <View style={styles.numberContainer}>
                        <Text maxFontSizeMultiplier={1} style={styles.numberText}>{item.number}</Text>
                    </View>
                    <View style={styles.itemInfo}>
                        <Text style={styles.juzRangeText}>{item.range}</Text>
                        <Text style={styles.detailsText}>{item.verses} Verses</Text>
                    </View>
                    {/* <TouchableOpacity style={styles.bookmarkButton}>
                        <Ionicons name="bookmark-outline" size={20} color={colors.text.grey} />
                    </TouchableOpacity> */}
                </TouchableOpacity>
            );
        }
    };

    return (
        <HomeGradient>
            <SafeAreaView style={styles.safeArea}>
                <View style={styles.container}>
                    {/* Header */}
                    <View style={styles.header}>
                        <TouchableOpacity onPress={handleBack} style={styles.headerIcon}>
                            <Ionicons name="arrow-back" size={24} color={colors.text.black} />
                        </TouchableOpacity>
                        <Text style={styles.headerTitle}>Quran</Text>
                        <View style={{ width: 40 }} />
                    </View>

                    <FlatList
                        data={activeTab === 'Surah' ? searchSurahs(surahs, query) : searchJuzs(JUZS, query)}
                        keyboardShouldPersistTaps="handled"
                        keyboardDismissMode="on-drag"
                        keyExtractor={(item) => activeTab === 'Surah' ? item.number.toString() : item.id}
                        renderItem={renderItem}
                        refreshing={loading && activeTab === 'Surah'}
                        onRefresh={fetchSurahs}
                        showsVerticalScrollIndicator={true}
                        contentContainerStyle={styles.scrollContent}
                        ListEmptyComponent={
                            query.trim() && !(loading && activeTab === 'Surah') ? (
                                <Text style={styles.emptyText}>
                                    {activeTab === 'Surah' ? 'No surah' : 'No juz'} matches “{query.trim()}”
                                </Text>
                            ) : null
                        }
                        ListHeaderComponent={
                            <>
                                {/* Continue Reading Section */}
                                {((activeTab === 'Surah' && lastReadSurah) || (activeTab === 'Juz' && lastReadJuz)) && (
                                    <View style={styles.continueSection}>
                                        <Text style={styles.sectionTitle}>Continue Reading</Text>
                                        <TouchableOpacity style={styles.continueCard} onPress={handleContinuePress}>
                                            <View style={styles.continueInfo}>
                                                <Text style={styles.continueSurah}>
                                                    {activeTab === 'Surah' ? lastReadSurah.name : lastReadJuz.name}
                                                </Text>
                                                <Text style={styles.continueAyah}>
                                                    {activeTab === 'Surah'
                                                        ? (lastReadSurah.lastAyahLabel || 'Tap to continue')
                                                        : (lastReadJuz.lastAyahLabel || lastReadJuz.subtitle)}
                                                </Text>
                                            </View>
                                            <Ionicons name="arrow-forward" size={20} color={colors.text.black} />
                                        </TouchableOpacity>
                                    </View>
                                )}

                                {/* Tabs */}
                                <View style={styles.tabContainer}>
                                    <TouchableOpacity
                                        style={[styles.tab, activeTab === 'Surah' && styles.activeTab]}
                                        onPress={() => setActiveTab('Surah')}
                                    >
                                        <Text style={[styles.tabText, activeTab === 'Surah' && styles.activeTabText]}>Surah</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={[styles.tab, activeTab === 'Juz' && styles.activeTab]}
                                        onPress={() => setActiveTab('Juz')}
                                    >
                                        <Text style={[styles.tabText, activeTab === 'Juz' && styles.activeTabText]}>Juz</Text>
                                    </TouchableOpacity>
                                </View>

                                {/* Search: surah by name, meaning, number or Arabic; juz by number or surah */}
                                <View style={styles.searchBox}>
                                    <Ionicons name="search" size={18} color={colors.text.grey} />
                                    <TextInput
                                        style={styles.searchInput}
                                        value={query}
                                        onChangeText={setQuery}
                                        placeholder={activeTab === 'Surah' ? 'Search surah, e.g. Kahf, Yaseen, 18' : 'Search juz number or surah'}
                                        placeholderTextColor={colors.text.grey}
                                        autoCorrect={false}
                                        autoCapitalize="none"
                                        returnKeyType="search"
                                        clearButtonMode="never"
                                        accessibilityLabel={activeTab === 'Surah' ? 'Search surahs' : 'Search juz'}
                                    />
                                    {query.length > 0 && (
                                        <TouchableOpacity onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
                                            <Ionicons name="close-circle" size={18} color={colors.text.grey} />
                                        </TouchableOpacity>
                                    )}
                                </View>
                            </>
                        }
                    />

                </View>
            </SafeAreaView>
        </HomeGradient>
    );
};

const TabItem = ({ icon, label, active }) => (
    <TouchableOpacity style={styles.tabItem}>
        <Ionicons name={icon} size={24} color={active ? colors.primary.darkSage : colors.text.grey} />
        <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{label}</Text>
    </TouchableOpacity>
);

const styles = StyleSheet.create({
    safeArea: {
        flex: 1,
    },
    container: {
        flex: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.xl,
        paddingBottom: spacing.md,
    },
    headerIcon: {
        padding: spacing.xs,
    },
    headerTitle: {
        fontSize: typography.fontSize.lg,
        fontWeight: typography.fontWeight.bold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },

    scrollContent: {
        paddingHorizontal: spacing.lg,
        paddingBottom: hpx(20),
    },
    continueSection: {
        marginTop: spacing.md,
        marginBottom: spacing.lg,
    },
    sectionTitle: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.bold,
        color: colors.text.dark,
        marginBottom: spacing.sm,
    },
    continueCard: {
        backgroundColor: 'rgba(255,255,255,0.6)',
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    continueInfo: {
        flex: 1,
        marginRight: spacing.md,
    },
    continueSurah: {
        fontSize: rfs(12),
        fontWeight: typography.fontWeight.bold,
        color: colors.text.black,
    },
    continueAyah: {
        fontSize: rfs(11),
        color: colors.text.grey,
        marginTop: hpx(2),
    },
    searchBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255,255,255,0.75)',
        borderRadius: wpx(12),
        paddingHorizontal: spacing.md,
        paddingVertical: hpx(10),
        marginBottom: spacing.md,
        gap: 8,
    },
    searchInput: {
        flex: 1,
        flexShrink: 1,
        fontSize: typography.fontSize.md,
        color: colors.text.black,
        paddingVertical: 0,
    },
    emptyText: {
        textAlign: 'center',
        color: colors.text.grey,
        fontSize: typography.fontSize.sm,
        marginTop: spacing.lg,
        flexShrink: 1,
    },
    tabContainer: {
        flexDirection: 'row',
        backgroundColor: 'rgba(255,255,255,0.4)',
        borderRadius: wpx(12),
        padding: wpx(4),
        marginBottom: spacing.md,
    },
    tab: {
        flex: 1,
        paddingVertical: hpx(8),
        alignItems: 'center',
        borderRadius: wpx(10),
    },
    activeTab: {
        backgroundColor: '#7A8A7A',
    },
    tabText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.black,
        fontWeight: typography.fontWeight.medium,
    },
    activeTabText: {
        color: '#FFFFFF',
    },
    listItem: {
        backgroundColor: 'rgba(255,255,255,0.6)',
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: spacing.sm,
    },
    numberContainer: {
        width: wpx(36),
        height: hpx(36),
        borderRadius: wpx(18),
        backgroundColor: 'rgba(255,255,255,0.8)',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: spacing.md,
    },
    numberText: {
        fontSize: typography.fontSize.sm,
        fontWeight: typography.fontWeight.bold,
        color: colors.text.black,
    },
    itemInfo: {
        flex: 1,
        marginRight: spacing.sm,
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    nameText: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.bold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    juzRangeText: {
        fontSize: rfs(12),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
    },
    arabicText: {
        fontSize: typography.fontSize.md,
        color: colors.text.black,
        fontFamily: 'Uthmanic',
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    detailsText: {
        fontSize: rfs(12),
        color: colors.text.grey,
        marginTop: hpx(2),
    },
    bookmarkButton: {
        padding: wpx(4),
    },
    bottomTab: {
        position: 'absolute',
        bottom: hpx(20),
        left: spacing.lg,
        right: spacing.lg,
        height: hpx(70),
        backgroundColor: '#FFFFFF',
        borderRadius: wpx(35),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
        elevation: 5,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: hpx(2) },
        shadowOpacity: 0.1,
        shadowRadius: wpx(10),
    },
    tabItem: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    tabLabel: {
        fontSize: rfs(10),
        color: colors.text.grey,
        marginTop: hpx(2),
    },
    tabLabelActive: {
        color: colors.primary.darkSage,
        fontWeight: 'bold',
    },
});

export default QuranScreen;
