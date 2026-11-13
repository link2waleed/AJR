import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView, TextInput, ActivityIndicator, Alert, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import HomeGradient from '../../components/HomeGradient';
import { colors, spacing, borderRadius, typography } from '../../theme';
import FirebaseService from '../../services/FirebaseService';
import { filterJihad } from '../../utils/textFilter';
import { wp, hp, fs as rfs, wpx, hpx } from '../../utils/responsive';


const DuaCollectionScreen = ({ navigation }) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [savedDuas, setSavedDuas] = useState([]);
    const [isLoading, setIsLoading] = useState(true);

    const handleBack = () => navigation.goBack();

    // Fetch saved duas on mount
    useEffect(() => {
        loadSavedDuas();
    }, []);

    const loadSavedDuas = async () => {
        try {
            setIsLoading(true);
            const duas = await FirebaseService.getSavedDuas();
            setSavedDuas(duas);
        } catch (error) {
            console.error('Error loading duas:', error);
            Alert.alert('Error', 'Failed to load saved duas');
        } finally {
            setIsLoading(false);
        }
    };

    const handleRemoveDua = async (duaId) => {
        try {
            await FirebaseService.removeFavoriteDua(duaId);
            setSavedDuas(prev => prev.filter(d => d.id !== duaId));
        } catch (error) {
            console.error('Error removing dua:', error);
            Alert.alert('Error', 'Failed to remove dua');
        }
    };

    const [isFilterVisible, setIsFilterVisible] = useState(false);
    const [selectedCategory, setSelectedCategory] = useState('All');

    // Extract unique categories (Map legacy 'Dua of the Day' to 'Hadith of the Day')
    const categories = ['All', ...new Set(savedDuas.map(d => {
        const cat = d.category || 'Uncategorized';
        return cat === 'Dua of the Day' ? 'Hadith of the Day' : cat;
    }))];

    // ... (existing loadSavedDuas)

    const filteredDuas = savedDuas.filter(dua => {
        const matchesSearch = (dua.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
            dua.english?.toLowerCase().includes(searchQuery.toLowerCase()) ||
            dua.arabic?.toLowerCase().includes(searchQuery.toLowerCase()));

        let cat = dua.category || 'Uncategorized';
        if (cat === 'Dua of the Day') cat = 'Hadith of the Day';
        const matchesCategory = selectedCategory === 'All' || cat === selectedCategory;

        return matchesSearch && matchesCategory;
    });

    // Group duas by category
    const groupedDuas = filteredDuas.reduce((acc, dua) => {
        let category = dua.category || 'Uncategorized';
        if (category === 'Dua of the Day') category = 'Hadith of the Day';
        if (!acc[category]) {
            acc[category] = [];
        }
        acc[category].push(dua);
        return acc;
    }, {});

    return (
        <HomeGradient>
            <SafeAreaView style={styles.safeArea}>
                <View style={styles.container}>
                    {/* Header */}
                    <View style={styles.header}>
                        <TouchableOpacity onPress={handleBack} style={styles.headerIcon}>
                            <Ionicons name="arrow-back" size={24} color={colors.text.black} />
                        </TouchableOpacity>
                        <Text style={styles.headerTitle}>Saved Hadiths</Text>
                        <View style={{ width: 40 }} />
                    </View>

                    {/* Search Bar with Filter */}
                    <View style={styles.searchContainer}>
                        <View style={styles.searchBar}>
                            <Ionicons name="search-outline" size={20} color={colors.text.grey} />
                            <TextInput
                                style={styles.searchInput}
                                placeholder="Search..."
                                placeholderTextColor={colors.text.grey}
                                value={searchQuery}
                                onChangeText={setSearchQuery}
                            />
                        </View>
                        <TouchableOpacity
                            style={[styles.filterButton, selectedCategory !== 'All' && styles.filterButtonActive]}
                            onPress={() => setIsFilterVisible(!isFilterVisible)}
                        >
                            <Ionicons name="options-outline" size={24} color={selectedCategory !== 'All' ? colors.primary.darkSage : colors.text.black} />
                        </TouchableOpacity>
                    </View>

                    {/* Filter Options (Collapsible View) */}
                    {isFilterVisible && (
                        <View style={styles.filterOptionsContainer}>
                            <Text style={styles.filterTitle}>Filter by Category:</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScrollView}>
                                {categories.map((cat) => (
                                    <TouchableOpacity
                                        key={cat}
                                        style={[
                                            styles.filterChip,
                                            selectedCategory === cat && styles.filterChipActive
                                        ]}
                                        onPress={() => setSelectedCategory(cat)}
                                    >
                                        <Text style={[
                                            styles.filterChipText,
                                            selectedCategory === cat && styles.filterChipTextActive
                                        ]}>{cat}</Text>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        </View>
                    )}

                    {/* Duas List */}
                    <ScrollView
                        showsVerticalScrollIndicator={false}
                        contentContainerStyle={styles.scrollContent}
                    >
                        {isLoading ? (
                            <View style={styles.centerContainer}>
                                <ActivityIndicator size="large" color={colors.primary.sage} />
                                <Text style={styles.loadingText}>Loading your duas...</Text>
                            </View>
                        ) : filteredDuas.length === 0 ? (
                            <View style={styles.centerContainer}>
                                <Ionicons name="heart-outline" size={64} color={colors.text.grey} />
                                <Text style={styles.emptyTitle}>No Hadiths Found</Text>
                                <Text style={styles.emptySubtitle}>
                                    {searchQuery ? 'No hadiths match your search' : 'Save hadiths from the Dashboard to see them here'}
                                </Text>
                            </View>
                        ) : (
                            Object.keys(groupedDuas).map((category) => (
                                <View key={category} style={styles.categorySection}>
                                    {(category !== 'Dua of the Day' || selectedCategory !== 'All') && (
                                        <View style={styles.cardHeader}>
                                            <Text style={styles.categoryTitle}>{category}</Text>
                                        </View>
                                    )}
                                    {groupedDuas[category].map((dua) => (
                                        <View key={dua.id} style={styles.duaCard}>
                                            <View style={[styles.cardHeader, { justifyContent: 'flex-end' }]}>
                                                <TouchableOpacity onPress={() => handleRemoveDua(dua.id)}>
                                                    <Ionicons name="heart" size={20} color={colors.primary.darkSage} />
                                                </TouchableOpacity>
                                            </View>

                                            <Text style={styles.arabicText}>{filterJihad(dua.arabic?.replace(/<[^>]*>/g, ''))}</Text>
                                            <Text style={styles.translationText}>{filterJihad(dua.english?.replace(/<[^>]*>/g, ''))}</Text>
                                        </View>
                                    ))}
                                </View>
                            ))
                        )}
                    </ScrollView>
                </View>
            </SafeAreaView>
        </HomeGradient>
    );
};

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

    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.lg,
        marginBottom: spacing.md,
        gap: wpx(10),
    },
    searchBar: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255,255,255,0.6)',
        borderRadius: borderRadius.lg,
        paddingHorizontal: spacing.md,
        paddingVertical: hpx(10),
        gap: wpx(8),
    },
    searchInput: {
        flex: 1,
        fontSize: rfs(14),
        color: colors.text.black,
    },
    filterButton: {
        backgroundColor: 'rgba(255,255,255,0.6)',
        padding: wpx(10),
        borderRadius: borderRadius.lg,
    },
    filterButtonActive: {
        backgroundColor: colors.primary.sage + '40', // light highlight
        borderWidth: wpx(1),
        borderColor: colors.primary.darkSage,
    },
    filterOptionsContainer: {
        paddingHorizontal: spacing.lg,
        marginBottom: spacing.md,
    },
    filterTitle: {
        fontSize: rfs(12),
        color: colors.text.grey,
        marginBottom: hpx(8),
        marginLeft: wpx(4),
    },
    filterScrollView: {
        paddingRight: spacing.lg,
        gap: wpx(8),
    },
    filterChip: {
        paddingHorizontal: wpx(16),
        paddingVertical: hpx(8),
        borderRadius: wpx(20),
        backgroundColor: 'rgba(255,255,255,0.6)',
        borderWidth: wpx(1),
        borderColor: 'rgba(0,0,0,0.05)',
    },
    filterChipActive: {
        backgroundColor: colors.primary.darkSage,
        borderColor: colors.primary.darkSage,
    },
    filterChipText: {
        fontSize: rfs(12),
        color: colors.text.black,
        fontWeight: '500',
    },
    filterChipTextActive: {
        color: '#FFFFFF',
        fontWeight: 'bold',
    },
    scrollContent: {
        paddingHorizontal: spacing.lg,
        paddingBottom: hpx(100),
    },
    categorySection: {
        marginBottom: hpx(20),
    },
    cardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: hpx(12),
    },
    categoryTitle: {
        fontSize: rfs(14),
        fontWeight: 'bold',
        color: colors.text.black,
    },
    duaCard: {
        backgroundColor: 'rgba(255,255,255,0.4)',
        borderRadius: wpx(20),
        padding: wpx(16),
        marginBottom: hpx(12),
        borderWidth: wpx(1),
        borderColor: 'rgba(255,255,255,0.3)',
    },
    arabicText: {
        fontSize: rfs(22),
        textAlign: 'center',
        color: colors.text.black,
        fontWeight: '600',
        lineHeight: rfs(38),
        marginVertical: hpx(10),
        fontFamily: 'Uthmanic',
    },
    transliterationBox: {
        backgroundColor: 'rgba(230, 235, 230, 0.6)', // Light greenish-grey bubble
        borderRadius: wpx(12),
        padding: wpx(12),
        marginVertical: hpx(8),
    },
    transliterationText: {
        fontSize: rfs(12),
        color: colors.text.grey,
        lineHeight: rfs(18),
        textAlign: 'left',
    },
    translationText: {
        fontSize: rfs(13),
        color: colors.text.black,
        lineHeight: rfs(18),
        textAlign: 'left',
        opacity: 0.8,
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingTop: hpx(100),
        paddingHorizontal: spacing.lg,
    },
    loadingText: {
        marginTop: spacing.md,
        fontSize: rfs(16),
        color: colors.text.grey,
    },
    emptyTitle: {
        fontSize: rfs(20),
        fontWeight: 'bold',
        color: colors.text.black,
        marginTop: spacing.lg,
        marginBottom: spacing.xs,
    },
    emptySubtitle: {
        fontSize: rfs(14),
        color: colors.text.grey,
        textAlign: 'center',
        paddingHorizontal: spacing.xl,
    },
    bottomNav: {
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
    navItem: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    navItemActive: {
        // Active state
    },
    navLabel: {
        fontSize: rfs(10),
        color: colors.text.grey,
        marginTop: hpx(2),
    },
    navLabelActive: {
        color: colors.primary.darkSage,
        fontWeight: 'bold',
    },
});

export default DuaCollectionScreen;
