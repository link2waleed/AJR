import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import HomeGradient from '../../components/HomeGradient';
import { colors, spacing, borderRadius, typography } from '../../theme';
import { wp, hp, fs as rfs, wpx, hpx } from '../../utils/responsive';


const JournalDetailScreen = ({ navigation, route }) => {
    const { entry } = route.params || {};

    const handleBack = () => navigation.goBack();

    const formatDate = (isoString) => {
        if (!isoString) return '';
        const date = new Date(isoString);
        return `${date.toLocaleString('default', { month: 'long' })} ${date.getDate()}, ${date.getFullYear()}`;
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
                        <Text style={styles.headerTitle}>Journal Entry</Text>
                        <View style={{ width: 40 }} />
                    </View>

                    <ScrollView
                        showsVerticalScrollIndicator={false}
                        contentContainerStyle={styles.scrollContent}
                    >
                        <View style={styles.entryCard}>
                            <Text style={styles.dateText}>{formatDate(entry?.createdAt)}</Text>

                            {entry?.mode === 'Guided' && entry?.themeTitle && (
                                <View style={styles.categoryTag}>
                                    <Text style={styles.categoryTagText}>{entry.themeTitle}</Text>
                                </View>
                            )}

                            {entry?.themeDescription && (
                                <View style={styles.promptBox}>
                                    <Text style={styles.promptText}>{entry.themeDescription}</Text>
                                </View>
                            )}
                            {entry?.mode !== 'Guided' && (
                                <Text style={styles.entryTitle}>Free Write</Text>
                            )}
                            <Text style={styles.contentText}>{entry?.content}</Text>
                        </View>
                    </ScrollView>
                </View>
            </SafeAreaView>
        </HomeGradient>
    );
};

const styles = StyleSheet.create({
    safeArea: { flex: 1 },
    container: { flex: 1 },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.xl,
        paddingBottom: spacing.md,
    },
    headerIcon: { padding: spacing.xs },
    headerTitle: {
        fontSize: typography.fontSize.lg,
        fontWeight: typography.fontWeight.bold,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },

    scrollContent: { paddingHorizontal: spacing.lg, paddingBottom: hpx(40), paddingTop: hpx(10) },
    entryCard: {
        backgroundColor: 'rgba(255, 255, 255, 0.4)',
        borderRadius: wpx(24),
        padding: wpx(20),
        marginBottom: hpx(24),
        borderWidth: wpx(1),
        borderColor: 'rgba(255, 255, 255, 0.3)',
    },
    dateText: {
        fontSize: rfs(14),
        color: colors.text.grey,
        fontWeight: '600',
        marginBottom: hpx(16),
    },
    categoryTag: {
        alignSelf: 'flex-start',
        backgroundColor: 'rgba(122, 145, 129, 0.1)',
        paddingHorizontal: wpx(16),
        paddingVertical: hpx(6),
        borderRadius: wpx(5),
        marginBottom: hpx(16),
    },
    categoryTagText: {
        fontSize: rfs(14),
        color: '#7A9181',
        fontWeight: '700',
    },
    promptBox: {
        backgroundColor: 'rgba(255, 255, 255, 0.6)',
        borderRadius: wpx(16),
        padding: wpx(16),
        marginBottom: hpx(20),
        borderWidth: wpx(1),
        borderColor: 'rgba(255, 255, 255, 0.4)',
    },
    promptText: {
        fontSize: rfs(14),
        color: colors.text.black,
        lineHeight: rfs(20),
    },
    entryTitle: {
        fontSize: rfs(18),
        fontWeight: '700',
        color: colors.text.black,
        marginBottom: hpx(12),
    },
    contentText: {
        fontSize: rfs(15),
        color: colors.text.black,
        lineHeight: rfs(24),
    },
});

export default JournalDetailScreen;
