import React, { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Dimensions,
    Image,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, borderRadius } from '../../theme';
import { wp, hp, fs as rfs, wpx, hpx } from '../../utils/responsive';

// Import notification icon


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

// Circle Type Card Component
const CircleTypeCard = ({ title, subtitle, features, selected, onPress }) => (
    <TouchableOpacity
        style={[styles.circleTypeCard, selected && styles.circleTypeCardSelected]}
        onPress={onPress}
        activeOpacity={0.7}
    >
        <View style={styles.circleTypeHeader}>
            <View style={styles.circleTypeIcon}>
                <Image
                    source={require('../../../assets/images/circles.png')}
                    style={styles.circleImage}
                    resizeMode="contain"
                />
            </View>
            <View style={styles.circleTypeInfo}>
                <Text style={styles.circleTypeTitle}>{title}</Text>
                <Text style={styles.circleTypeSubtitle}>{subtitle}</Text>
            </View>
        </View>
        <View style={styles.circleTypeDivider} />
        <View style={styles.circleTypeFeatures}>
            {features.map((feature, index) => (
                <View key={index} style={styles.featureItem}>
                    <Ionicons name="checkmark" size={16} color={colors.primary.sage} />
                    <Text style={styles.featureText}>{feature}</Text>
                </View>
            ))}
        </View>
    </TouchableOpacity>
);

const CreateCircleScreen = ({ navigation }) => {
    // State for selected circle type
    const [selectedType, setSelectedType] = useState('named'); // 'named' or 'anonymous'

    // Circle type options
    const circleTypes = {
        named: {
            title: 'Shared Circle',
            subtitle: 'Best for close friends or family',
            features: [
                "Members' names are visible",
                'Daily progress is shared by name',
                'Encouragement feels personal',
            ],
        },
        anonymous: {
            title: 'Anonymous Circle',
            subtitle: 'Focus on consistency without comparison',
            features: [
                'No names or profiles shown',
                'Members appear as completion rings only',
                'Progress is shared collectively',
            ],
        },
    };

    const handleNext = () => {
        navigation.navigate('CreateCircleStep2', { circleType: selectedType });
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
                <StepIndicator currentStep={1} totalSteps={2} />

                {/* Step 1: Choose Circle Type */}
                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Choose circle type</Text>

                    {/* Named Circle Card */}
                    <CircleTypeCard
                        title={circleTypes.named.title}
                        subtitle={circleTypes.named.subtitle}
                        features={circleTypes.named.features}
                        selected={selectedType === 'named'}
                        onPress={() => setSelectedType('named')}
                    />

                    {/* Anonymous Circle Card */}
                    <CircleTypeCard
                        title={circleTypes.anonymous.title}
                        subtitle={circleTypes.anonymous.subtitle}
                        features={circleTypes.anonymous.features}
                        selected={selectedType === 'anonymous'}
                        onPress={() => setSelectedType('anonymous')}
                    />

                    {/* Warning Message */}
                    <View style={styles.warningContainer}>
                        <Ionicons name="information-circle-outline" size={18} color={colors.text.grey} />
                        <Text style={styles.warningText}>This setting can't be changed later.</Text>
                    </View>
                </View>
            </ScrollView>

            {/* Next Button - Fixed at bottom */}
            <View style={styles.bottomButtonContainer}>
                <TouchableOpacity style={styles.nextButton} onPress={handleNext}>
                    <Text style={styles.nextButtonText}>Next</Text>
                    <Ionicons name="arrow-forward" size={20} color={colors.text.primary} />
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
        marginBottom: spacing.md,
    },
    // Circle Type Card
    circleTypeCard: {
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.xl,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
        padding: spacing.md,
        marginBottom: spacing.md,
    },
    circleTypeCardSelected: {
        borderColor: colors.primary.sage,
        borderWidth: wpx(2),
    },
    circleTypeHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: spacing.sm,
    },
    circleTypeIcon: {
        width: wpx(54),
        height: hpx(54),
        borderRadius: wpx(22),
        backgroundColor: 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: spacing.md,
    },
    circleImage: {
        width: wpx(54),
        height: hpx(54),
    },
    circleTypeIconInner: {
        width: wpx(20),
        height: hpx(20),
        borderRadius: wpx(10),
        backgroundColor: colors.primary.sage,
    },
    circleTypeInfo: {
        flex: 1,
    },
    circleTypeTitle: {
        fontSize: rfs(17),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
    },
    circleTypeSubtitle: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        marginTop: hpx(2),
    },
    circleTypeDivider: {
        height: hpx(1),
        backgroundColor: '#D3D3D3',
        marginVertical: spacing.sm,
    },
    circleTypeFeatures: {
        marginTop: spacing.xs,
    },
    featureItem: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: spacing.sm,
    },
    featureText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.dark,
        marginLeft: spacing.sm,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    // Warning
    warningContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.primary.light,
        borderRadius: borderRadius.lg,
        padding: spacing.md,
        marginTop: spacing.sm,
        borderWidth: wpx(1.5),
        borderColor: '#fff',
    },
    warningText: {
        fontSize: typography.fontSize.sm,
        color: colors.text.grey,
        marginLeft: spacing.sm,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    // Bottom Button
    bottomButtonContainer: {
        paddingHorizontal: horizontalPadding,
        paddingBottom: spacing.xl,
        paddingTop: spacing.md,
        backgroundColor: 'transparent',
    },
    nextButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.button.primary,
        borderRadius: borderRadius.lg,
        paddingVertical: spacing.md,
        gap: spacing.xs,
    },
    nextButtonText: {
        fontSize: typography.fontSize.md,
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.primary,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
});

export default CreateCircleScreen;
