import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Dimensions,
    Image,
    Alert,
    ActivityIndicator,
    TextInput,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, borderRadius } from '../../theme';
import FirebaseService from '../../services/FirebaseService';
import WidgetService from '../../services/WidgetService';

// Import assets

import circlesImage from '../../../assets/images/main-circle.png';
import { wp, hp, fs as rfs, wpx, hpx } from '../../utils/responsive';

const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
const isSmallDevice = screenWidth < 375;
const horizontalPadding = isSmallDevice ? spacing.md : spacing.lg;

// Step Indicator Component
const StepIndicator = ({ currentStep, totalSteps = 2 }) => (
    <View style={styles.stepContainer}>
        {Array.from({ length: totalSteps }, (_, index) => {
            const stepNumber = index + 1;
            const isActive = stepNumber === currentStep;
            const isCompleted = stepNumber < currentStep;

            return (
                <React.Fragment key={stepNumber}>
                    <View style={[styles.stepOuterCircle, isActive && styles.stepOuterCircleActive]}>
                        <View
                            style={[
                                styles.stepCircle,
                                isActive && styles.stepCircleActive,
                                isCompleted && styles.stepCircleCompleted,
                            ]}
                        >
                            <Text maxFontSizeMultiplier={1}
                                style={[
                                    styles.stepNumber,
                                    (isActive || isCompleted) && styles.stepNumberActive,
                                ]}
                            >
                                {stepNumber}
                            </Text>
                        </View>
                    </View>
                    {stepNumber < totalSteps && (
                        <View
                            style={[
                                styles.stepLine,
                                isCompleted && styles.stepLineCompleted,
                            ]}
                        />
                    )}
                </React.Fragment>
            );
        })}
    </View>
);

// Summary Row Component
const SummaryRow = ({ label, value, isLast }) => (
    <View style={[styles.summaryRow, !isLast && styles.summaryRowBorder]}>
        <Text style={styles.summaryLabel}>{label}</Text>
        <Text style={styles.summaryValue}>{value}</Text>
    </View>
);

const CreateCircleStep2Screen = ({ navigation, route }) => {
    // Get circle type from previous screen
    const circleType = route?.params?.circleType || 'named';
    const circleTypeName = circleType === 'named' ? 'Named' : 'Anonymous';

    const [circleName, setCircleName] = useState('');
    const [loading, setLoading] = useState(false);

    const handleCreateCircle = async () => {
        if (!circleName.trim()) {
            Alert.alert('Circle Name', 'Please enter a name for your circle.');
            return;
        }
        setLoading(true);
        try {
            const result = await FirebaseService.createCircle(circleName.trim(), circleType);
            WidgetService.invalidateCircleCache();
            console.log('✅ Circle created successfully:', result);
            Alert.alert('Circle Created!', `Your circle "${circleName.trim()}" is ready. Share the invite code with friends!`, [
                {
                    text: 'OK',
                    onPress: () => {
                        // Pop back through Step1 all the way to MyCircle
                        // This triggers the focus listener which refreshes the circles list
                        navigation.popToTop();
                    }
                },
            ]);
        } catch (error) {
            console.error('❌ Circle creation error:', error);
            Alert.alert('Error', error.message || 'Failed to create circle. Please try again.');
        } finally {
            setLoading(false);
        }
    };

    const handleCancel = () => {
        navigation.popToTop();
    };

    return (
        <LinearGradient
            colors={[colors.homeGradient.top, colors.homeGradient.bottom]}
            locations={[0, 1]}
            style={styles.container}
        >
            <ScrollView
                style={styles.scrollView}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                {/* Header */}
                <View style={styles.header}>
                    <TouchableOpacity
                        style={styles.backButton}
                        onPress={() => navigation.goBack()}
                    >
                        <Ionicons name="arrow-back" size={24} color={colors.text.black} />
                    </TouchableOpacity>

                    <Text style={styles.headerTitle}>Create Circle</Text>

                    <View style={{ width: 40 }} />
                </View>

                {/* Step Indicator */}
                <StepIndicator currentStep={2} totalSteps={2} />

                {/* Circle Name Input */}
                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Circle name</Text>
                    <View style={styles.nameInputContainer}>
                        <TextInput
                            style={styles.nameInput}
                            placeholder="Enter circle name"
                            placeholderTextColor={colors.text.grey}
                            value={circleName}
                            onChangeText={setCircleName}
                            maxLength={30}
                        />
                    </View>
                </View>

                {/* Circle Summary Section */}
                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Circle summary</Text>
                    <View style={styles.summaryCard}>
                        <SummaryRow label="Circle Type:" value={circleTypeName} />
                        <SummaryRow label="Member limit:" value="15" isLast />
                    </View>
                </View>

                {/* Circle Size & Limits Section */}
                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Circle size & limits</Text>

                    {/* Circles Image */}
                    <View style={styles.circlesImageContainer}>
                        <Image
                            source={circlesImage}
                            style={styles.circlesImage}
                            resizeMode="contain"
                        />
                    </View>

                    {/* Member Info */}
                    <View style={styles.memberInfoContainer}>
                        <Text style={styles.memberInfoTitle}>Up to 15 members per Circle</Text>
                        <Text style={styles.memberInfoSubtitle}>Focus on consistency without comparison</Text>
                    </View>

                    {/* Info Message */}
                    <View style={styles.infoMessageContainer}>
                        <Ionicons name="information-circle-outline" size={18} color={colors.text.grey} />
                        <Text style={styles.infoMessageText}>You can join an unlimited number of Circles</Text>
                    </View>
                </View>
            </ScrollView>

            {/* Bottom Buttons */}
            <View style={styles.bottomButtonContainer}>
                <TouchableOpacity style={styles.cancelButton} onPress={handleCancel}>
                    <Text style={styles.cancelButtonText}>Cancel</Text>
                    <Ionicons name="arrow-forward" size={18} color={colors.text.dark} />
                </TouchableOpacity>

                <TouchableOpacity style={[styles.createButton, loading && { opacity: 0.7 }]} onPress={handleCreateCircle} disabled={loading}>
                    {loading ? (
                        <ActivityIndicator size="small" color={colors.text.primary} />
                    ) : (
                        <>
                            <Text style={styles.createButtonText}>Create Circle</Text>
                            <Ionicons name="arrow-forward" size={18} color={colors.text.primary} />
                        </>
                    )}
                </TouchableOpacity>
            </View>
        </LinearGradient>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
    },
    scrollView: {
        flex: 1,
    },
    scrollContent: {
        paddingHorizontal: horizontalPadding,
        paddingTop: screenHeight * 0.06,
        paddingBottom: spacing.xxl * 3,
    },
    // Header
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: spacing.lg,
    },
    backButton: {
        width: wpx(40),
        height: hpx(40),
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        fontSize: rfs(20),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },

    // Step Indicator
    stepContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: spacing.xl,
    },
    stepOuterCircle: {
        width: wpx(36),
        height: hpx(36),
        borderRadius: wpx(18),
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: wpx(2),
        borderColor: 'transparent',
    },
    stepOuterCircleActive: {
        borderColor: colors.primary.sage,
    },
    stepCircle: {
        width: wpx(28),
        height: hpx(28),
        borderRadius: wpx(14),
        backgroundColor: colors.border.light,
        alignItems: 'center',
        justifyContent: 'center',
    },
    stepCircleActive: {
        backgroundColor: colors.primary.sage,
    },
    stepCircleCompleted: {
        backgroundColor: colors.primary.sage,
    },
    stepNumber: {
        fontSize: typography.fontSize.sm,
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.grey,
    },
    stepNumberActive: {
        color: colors.text.primary,
    },
    stepLine: {
        width: screenWidth * 0.25,
        height: hpx(2),
        backgroundColor: colors.border.light,
        marginHorizontal: spacing.xs,
    },
    stepLineCompleted: {
        backgroundColor: colors.primary.sage,
    },
    // Section
    section: {
        marginBottom: spacing.lg,
    },
    sectionTitle: {
        fontSize: rfs(19),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        marginBottom: spacing.sm,
    },
    // Summary Card
    summaryCard: {
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.xl,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
        padding: spacing.md,
    },
    summaryRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: spacing.sm,
    },
    summaryRowBorder: {
        borderBottomWidth: wpx(1),
        borderBottomColor: colors.border.light,
    },
    summaryLabel: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    summaryValue: {
        fontSize: typography.fontSize.sm,
        fontWeight: typography.fontWeight.medium,
        color: colors.text.black,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    // Circles Image
    circlesImageContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: spacing.xl,
    },
    circlesImage: {
        width: screenWidth * 0.5,
        height: screenWidth * 0.5,
    },
    // Member Info
    memberInfoContainer: {
        alignItems: 'center',
        marginBottom: spacing.xxl,
    },
    memberInfoTitle: {
        fontSize: rfs(17),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        marginBottom: spacing.xs,
    },
    memberInfoSubtitle: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
    },
    // Info Message
    infoMessageContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
    },
    infoMessageText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        marginLeft: spacing.sm,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    // Bottom Buttons
    bottomButtonContainer: {
        paddingHorizontal: horizontalPadding,
        paddingBottom: spacing.xl,
        paddingTop: spacing.md,
        flexDirection: 'row',
        gap: spacing.sm,
    },
    cancelButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.lg,
        paddingVertical: spacing.md,
        borderWidth: wpx(1.5),
        borderColor: colors.cards.mint,
        gap: spacing.xxs,
    },
    cancelButtonText: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.medium,
        color: colors.text.dark,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    createButton: {
        flex: 1.5,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.button.primary,
        borderRadius: borderRadius.lg,
        paddingVertical: spacing.md,
        gap: spacing.xxs,
    },
    createButtonText: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.primary,
    },
    // Circle Name Input
    nameInputContainer: {
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.lg,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs,
    },
    nameInput: {
        fontSize: typography.fontSize.md,
        color: colors.text.black,
        paddingVertical: spacing.sm,
    },
});

export default CreateCircleStep2Screen;
