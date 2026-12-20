import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Dimensions,
    ActivityIndicator,
    Linking,
    Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, typography, spacing, borderRadius } from '../theme';
import { useSubscription } from '../context/SubscriptionContext';
import { formatFreeAccessDay } from '../services/freeAccess';
import { wp, hp, fs as rfs, wpx, hpx } from '../utils/responsive';

const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
const isSmallDevice = screenWidth < 375;
const horizontalPadding = isSmallDevice ? spacing.md : spacing.lg;

const SubscriptionScreen = ({ navigation, route }) => {
    const {
        offerings,
        purchasing,
        isProUser,
        hasPremiumAccess,
        isFreeAccess,
        freeAccessOnly,
        freeAccessUntil,
        purchaseMonthly,
        purchaseYearly,
        restorePurchases,
        loading,
        devBypass,
    } = useSubscription();

    const [selectedPlan, setSelectedPlan] = useState('yearly'); // Default to yearly (best value / free trial)
    const fromSettings = route?.params?.fromSettings;
    // Free for everyone right now (remote config): onboarding skips the paywall
    const skipPaywall = isFreeAccess && !fromSettings;

    useEffect(() => {
        if (skipPaywall) navigation.replace('FinalSetup', route?.params);
    }, [skipPaywall]);

    // Get prices from RevenueCat offerings (fallback to static prices)
    const monthlyPrice = offerings?.availablePackages?.find(
        p => p.packageType === 'MONTHLY' || p.identifier === '$rc_monthly'
    )?.product?.priceString || '$7.99';

    const yearlyPrice = offerings?.availablePackages?.find(
        p => p.packageType === 'ANNUAL' || p.identifier === '$rc_annual'
    )?.product?.priceString || '$39.99';

    // Calculate monthly equivalent for yearly
    const yearlyMonthlyEquivalent = '$3.33';



    const handleSubscribe = async () => {
        let success;
        if (selectedPlan === 'monthly') {
            success = await purchaseMonthly();
        } else {
            success = await purchaseYearly();
        }

        if (success) {
            if (fromSettings) {
                navigation.goBack();
            } else {
                navigation.navigate('FinalSetup');
            }
        }
    };

    const handleRestore = async () => {
        const restored = await restorePurchases();
        if (restored) {
            if (fromSettings) {
                navigation.goBack();
            } else {
                navigation.navigate('FinalSetup');
            }
        }
    };

    if (skipPaywall) return <View style={styles.container} />;

    // Already has full access (subscriber or grandfathered) — show active status.
    // Free access alone still shows the plans, so people can subscribe before it ends.
    if (hasPremiumAccess && !freeAccessOnly && fromSettings) {
        return (
            <View style={styles.container}>
                <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => navigation.goBack()}
                >
                    <Ionicons name="arrow-back" size={24} color={colors.text.black} />
                </TouchableOpacity>
                <View style={styles.activeContainer}>
                    <View style={styles.activeIconWrapper}>
                        <Ionicons name="checkmark-circle" size={64} color={colors.primary.sage} />
                    </View>
                    <Text style={styles.activeTitle}>AJR Premium Active</Text>
                    <Text style={styles.activeSubtitle}>
                        You have full access to AJR. JazakAllahu Khairan for your support!
                    </Text>
                    {isProUser && (
                    <TouchableOpacity
                        style={styles.manageButton}
                        onPress={() => {
                            Linking.openURL(
                                Platform.OS === 'ios'
                                    ? 'https://apps.apple.com/account/subscriptions'
                                    : 'https://play.google.com/store/account/subscriptions'
                            );
                        }}
                    >
                        <Text style={styles.manageButtonText}>Manage Subscription</Text>
                        <Ionicons name="open-outline" size={16} color={colors.primary.sage} />
                    </TouchableOpacity>
                    )}
                </View>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            {/* Back Button — only when accessed from settings */}
            {fromSettings && (
                <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => navigation.goBack()}
                >
                    <Ionicons name="arrow-back" size={24} color={colors.text.black} />
                </TouchableOpacity>
            )}

            {/* Close button — only visible in onboarding after subscription (from settings shows back arrow above) */}
            {/* Hard paywall: no close/skip for non-subscribers */}

            <ScrollView
                style={styles.scrollView}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                {/* Headline */}
                <Text style={styles.title}>Nurture What{'\n'}Matters Most</Text>
                <Text style={styles.subtitle}>
                    Everything you need to stay consistent on your journey.
                </Text>

                {freeAccessOnly && (
                    <View style={styles.freeNote}>
                        <Ionicons name="gift-outline" size={22} color={colors.primary.sage} />
                        <Text style={styles.freeNoteText}>
                            {freeAccessUntil
                                ? `AJR is free for everyone until ${formatFreeAccessDay(freeAccessUntil)}. Subscribe to keep full access after that.`
                                : 'AJR is free for everyone right now. Subscribe to keep full access afterwards.'}
                        </Text>
                    </View>
                )}

                {/* Bullets */}
                <View style={styles.bulletsContainer}>
                    <View style={styles.bulletRow}>
                        <View style={styles.bulletIconWrapper}>
                            <Ionicons name="checkmark" size={24} color="#5B6D5A" />
                        </View>
                        <View style={styles.bulletTextWrapper}>
                            <Text style={styles.bulletTitle}>Track Prayer, Quran, Dhikr, and Journaling</Text>
                            <Text style={styles.bulletSub}>Stay mindful of your daily habits and growth.</Text>
                        </View>
                    </View>
                    <View style={styles.bulletDivider} />
                    <View style={styles.bulletRow}>
                        <View style={styles.bulletIconWrapper}>
                            <Ionicons name="disc-outline" size={24} color="#5B6D5A" />
                        </View>
                        <View style={styles.bulletTextWrapper}>
                            <Text style={styles.bulletTitle}>Visual AJR Rings</Text>
                            <Text style={styles.bulletSub}>Rings that reflect your progress and keep you motivated.</Text>
                        </View>
                    </View>
                    <View style={styles.bulletDivider} />
                    <View style={styles.bulletRow}>
                        <View style={styles.bulletIconWrapper}>
                            <Ionicons name="people-outline" size={24} color="#5B6D5A" />
                        </View>
                        <View style={styles.bulletTextWrapper}>
                            <Text style={styles.bulletTitle}>Stay Connected with Friends and Family</Text>
                            <Text style={styles.bulletSub}>Encourage one another through accountability and shared progress.</Text>
                        </View>
                    </View>
                </View>

                {/* Plan Cards */}
                <View style={styles.plansContainer}>
                    {/* Annual Plan */}
                    <TouchableOpacity
                        style={[
                            styles.planCard,
                            selectedPlan === 'yearly' && styles.planCardSelected,
                        ]}
                        onPress={() => setSelectedPlan('yearly')}
                        activeOpacity={0.8}
                    >
                        {/* Label Row */}
                        <View style={styles.planLabelRow}>
                            <Text style={styles.planLabel}>3-DAY FREE TRIAL</Text>
                            <View style={styles.bestValueBadge}>
                                <Text style={styles.bestValueBadgeText}>BEST VALUE</Text>
                            </View>
                        </View>



                        <View style={styles.planPriceRow}>
                            <Text style={[styles.planPrice, selectedPlan !== 'yearly' && styles.textMuted]}>{yearlyPrice}</Text>
                            <Text style={styles.planPeriod}> /year</Text>
                        </View>

                        <Text style={styles.planSubtext}>Only {yearlyMonthlyEquivalent}/month</Text>
                    </TouchableOpacity>

                    {/* Monthly Plan */}
                    <TouchableOpacity
                        style={[
                            styles.planCard,
                            selectedPlan === 'monthly' && styles.planCardSelected,
                        ]}
                        onPress={() => setSelectedPlan('monthly')}
                        activeOpacity={0.8}
                    >
                        <View style={styles.planLabelRow}>
                            <Text style={styles.planTitle}>Monthly</Text>
                        </View>

                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', width: '100%' }}>
                            <View style={[styles.planPriceRow, { flexShrink: 1, marginTop: 0 }]}>
                                <Text 
                                    style={[styles.planPrice, selectedPlan !== 'monthly' && styles.textMuted, { flexShrink: 1 }]}
                                    numberOfLines={1}
                                    adjustsFontSizeToFit
                                >
                                    {monthlyPrice}
                                </Text>
                                <Text style={styles.planPeriod}> /month</Text>
                            </View>

                            <View style={{ marginLeft: 8 }}>
                                <Text style={styles.planSubtext}>Cancel anytime</Text>
                            </View>
                        </View>
                    </TouchableOpacity>
                </View>

                {/* CTA Button */}
                <TouchableOpacity
                    style={[styles.ctaButton, purchasing && styles.ctaButtonDisabled]}
                    onPress={handleSubscribe}
                    disabled={purchasing || loading}
                    activeOpacity={0.8}
                >
                    <View style={styles.ctaBackground}>
                        {purchasing || loading ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                            <Text style={styles.ctaText}>
                                {selectedPlan === 'yearly' ? 'Start Free 3-Day Trial \u2192' : 'Subscribe \u2192'}
                            </Text>
                        )}
                    </View>
                </TouchableOpacity>

                {/* Dynamic Trust Text */}
                <View style={styles.trustTextContainer}>
                    {selectedPlan === 'yearly' ? (
                        <>
                            <Text style={styles.trustTextBold}>No payment today.</Text>
                            <Text style={styles.trustTextLight}>
                                Try AJR free for 3 days, then {yearlyPrice}/year.
                            </Text>
                        </>
                    ) : (
                        <>
                            <Text style={styles.trustTextBold}>Cancel anytime.</Text>
                            <Text style={styles.trustTextLight}>
                                {monthlyPrice}/month billed immediately.
                            </Text>
                        </>
                    )}
                </View>

                {/* Cancel anytime · Manage in Settings */}
                <View style={styles.manageRow}>
                    <Ionicons name="lock-closed" size={14} color="#9E9E9E" />
                    <Text style={styles.manageText}> Cancel anytime · Manage in Settings</Text>
                </View>

                {/* Restore Purchases & Referral Code */}
                <View style={styles.bottomLinksRow}>
                    <TouchableOpacity
                        onPress={handleRestore}
                        disabled={purchasing}
                    >
                        <Text style={styles.bottomLinkText}>Restore Purchases</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={() => navigation.navigate('RedeemCode', { fromSettings })}
                    >
                        <Text style={styles.bottomLinkText}>Referral Code</Text>
                    </TouchableOpacity>
                </View>

                {/* Developer Bypass (Only visible in Development) */}
                {__DEV__ && (
                    <TouchableOpacity
                        style={{ padding: 12, backgroundColor: 'rgba(255,0,0,0.1)', borderRadius: 8, alignItems: 'center' }}
                        onPress={() => {
                            devBypass();
                            if (fromSettings) {
                                navigation.goBack();
                            } else {
                                navigation.navigate('FinalSetup');
                            }
                        }}
                    >
                        <Text style={[styles.bottomLinkText, { color: 'red', fontWeight: 'bold' }]}>
                            Developer: Bypass Paywall
                        </Text>
                    </TouchableOpacity>
                )}

                {/* Legal */}
                <View style={styles.legalContainer}>
                    {/* <Text style={styles.legalText}>
                        {Platform.OS === 'ios'
                            ? 'Payment will be charged to your Apple ID account. Subscription automatically renews unless cancelled at least 24 hours before the end of the current period.'
                            : 'Payment will be charged to your Google Play account. Subscription automatically renews unless cancelled at least 24 hours before the end of the current period.'}
                    </Text> */}
                    <View style={styles.legalLinks}>
                        <TouchableOpacity
                            onPress={() => Linking.openURL('https://ajrapp.com/terms-of-services')}
                        >
                            <Text style={styles.legalLink}>Terms of Use</Text>
                        </TouchableOpacity>
                        <Text style={styles.legalSeparator}>•</Text>
                        <TouchableOpacity
                            onPress={() => Linking.openURL('https://ajrapp.com/policies/privacy-and-policy')}
                        >
                            <Text style={styles.legalLink}>Privacy Policy</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </ScrollView>
        </View>
    );
};

// ── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#EFEEE6', // Warm cream/beige background
    },
    backButton: {
        position: 'absolute',
        top: spacing.xl + spacing.md,
        left: spacing.md,
        padding: spacing.sm,
        zIndex: 10,
    },
    scrollView: {
        flex: 1,
    },
    scrollContent: {
        flexGrow: 1,
        alignItems: 'center',
        paddingHorizontal: horizontalPadding,
        paddingTop: screenHeight * 0.08,
        paddingBottom: spacing.xxl,
    },

    // ── Active State ──
    activeContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: spacing.xl,
    },
    activeIconWrapper: {
        width: wpx(100),
        height: hpx(100),
        borderRadius: wpx(50),
        backgroundColor: 'rgba(122, 158, 127, 0.12)',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: spacing.lg,
    },
    activeTitle: {
        fontSize: rfs(28),
        fontWeight: typography.fontWeight.semibold,
        color: colors.text.black,
        marginBottom: spacing.sm,
    },
    activeSubtitle: {
        fontSize: rfs(16),
        color: colors.text.grey,
        textAlign: 'center',
        lineHeight: rfs(24),
        marginBottom: spacing.xl,
    },
    manageButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(122, 158, 127, 0.12)',
        paddingVertical: spacing.md,
        paddingHorizontal: spacing.lg,
        borderRadius: borderRadius.lg,
    },
    manageButtonText: {
        fontSize: rfs(16),
        fontWeight: typography.fontWeight.medium,
        color: colors.primary.sage,
        marginRight: spacing.sm,
        flexShrink: 1, // wrap instead of overflowing with large system text
    },

    // ── Title ──
    title: {
        fontSize: rfs(36),
        fontFamily: 'LibreBaskerville_700Bold',
        color: '#1A1A1A',
        textAlign: 'center',
        marginBottom: spacing.xs,
        letterSpacing: rfs(-0.5),
        lineHeight: rfs(40),
    },
    subtitle: {
        fontSize: rfs(16),
        fontFamily: 'Jost_400Regular',
        color: '#8A8A8A',
        textAlign: 'center',
        lineHeight: rfs(24),
        paddingHorizontal: spacing.md,
        marginBottom: spacing.xl,
    },

    freeNote: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(91, 109, 90, 0.08)',
        borderRadius: borderRadius.md,
        paddingVertical: spacing.sm,
        paddingHorizontal: spacing.md,
        marginBottom: spacing.lg,
        gap: spacing.sm,
    },
    freeNoteText: {
        flex: 1,
        flexShrink: 1,
        fontSize: rfs(14),
        fontFamily: 'Jost_400Regular',
        color: colors.text.black,
        lineHeight: rfs(20),
    },

    // ── Bullets ──
    bulletsContainer: {
        width: '100%',
        marginBottom: spacing.xl,
    },
    bulletRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: spacing.md,
    },
    bulletIconWrapper: {
        width: wpx(48),
        height: hpx(48),
        borderRadius: wpx(24),
        backgroundColor: '#E6ECE5',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: spacing.md,
    },
    bulletTextWrapper: {
        flex: 1,
    },
    bulletTitle: {
        fontSize: rfs(16),
        fontFamily: 'Jost_500Medium',
        color: '#1A1A1A',
        marginBottom: hpx(4),
    },
    bulletSub: {
        fontSize: rfs(13),
        fontFamily: 'Jost_300Light',
        color: '#8A8A8A',
        lineHeight: rfs(18),
    },
    bulletDivider: {
        height: hpx(1),
        backgroundColor: '#E8E4DC',
        width: '100%',
    },

    // ── Plans ──
    plansContainer: {
        width: '100%',
        marginBottom: spacing.xl,
    },
    planCard: {
        backgroundColor: '#FFFFFF',
        borderRadius: wpx(16),
        borderWidth: wpx(1.5),
        borderColor: '#E8E4DC',
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        marginBottom: spacing.md,
        position: 'relative',
        overflow: 'hidden',
    },
    textMuted: {
        color: '#C2C2C2',
    },
    planCardSelected: {
        borderColor: '#5B6D5A',
        borderWidth: wpx(1.5),
        backgroundColor: '#FFFFFF',
    },
    planLabelRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: hpx(4),
    },
    planLabel: {
        fontSize: rfs(11),
        fontFamily: 'Jost_500Medium',
        color: '#8A8A8A',
        letterSpacing: rfs(1),
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    planLabelMuted: {
        color: '#9E9E9E',
    },
    planTitle: {
        fontSize: rfs(18),
        fontFamily: 'LibreBaskerville_700Bold',
        color: '#1A1A1A',
        marginBottom: hpx(4),
    },
    planPriceRow: {
        flexDirection: 'row',
        alignItems: 'baseline',
        marginTop: hpx(4),
    },
    planPriceRowRight: {
        position: 'absolute',
        right: spacing.lg,
        bottom: spacing.md + 4,
    },
    planPrice: {
        fontSize: rfs(26),
        fontFamily: 'LibreBaskerville_700Bold',
        color: '#1A1A1A',
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    planPeriod: {
        fontSize: rfs(14),
        fontFamily: 'Jost_400Regular',
        color: '#9E9E9E',
        flexShrink: 1, // wrap instead of overflowing with large system text
    },
    planSubtext: {
        fontSize: rfs(13),
        fontFamily: 'Jost_400Regular',
        color: '#9E9E9E',
    },
    bestValueBadge: {
        backgroundColor: '#5B6D5A',
        paddingVertical: hpx(4),
        paddingHorizontal: wpx(8),
        borderRadius: wpx(4),
    },
    bestValueBadgeText: {
        fontSize: rfs(10),
        fontFamily: 'Jost_500Medium',
        color: '#FFFFFF',
        letterSpacing: rfs(0.5),
    },

    // ── CTA Button ──
    ctaButton: {
        width: '100%',
        borderRadius: wpx(14),
        overflow: 'hidden',
        marginBottom: spacing.md,
    },
    ctaButtonDisabled: {
        opacity: 0.7,
    },
    ctaBackground: {
        paddingVertical: spacing.md + 4,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: wpx(14),
        backgroundColor: '#5B6D5A',
    },
    ctaText: {
        fontSize: rfs(18),
        fontFamily: 'Jost_500Medium',
        color: '#FFFFFF',
        letterSpacing: rfs(0.3),
    },

    // ── Trust Text ──
    trustTextContainer: {
        alignItems: 'center',
        marginBottom: spacing.lg,
    },
    trustTextBold: {
        fontSize: rfs(15),
        fontFamily: 'Jost_500Medium',
        color: '#1A1A1A',
        marginBottom: hpx(2),
    },
    trustTextLight: {
        fontSize: rfs(13),
        fontFamily: 'Jost_300Light',
        color: '#9E9E9E',
        marginTop: hpx(2)
    },

    // ── Manage Row ──
    manageRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: spacing.xl,
    },
    manageText: {
        fontSize: rfs(12),
        fontFamily: 'Jost_400Regular',
        color: '#9E9E9E',
        flexShrink: 1, // wrap instead of overflowing with large system text
    },

    // ── Bottom Links ──
    bottomLinksRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        width: '100%',
        paddingHorizontal: spacing.sm,
        marginBottom: spacing.sm,
    },
    bottomLinkText: {
        fontSize: rfs(14),
        color: '#6B6B6B',
        fontWeight: '500',
    },

    // ── Legal ──
    legalContainer: {
        width: '100%',
        paddingTop: spacing.sm,
    },
    legalText: {
        fontSize: rfs(11),
        color: colors.text.grey,
        textAlign: 'center',
        lineHeight: rfs(16),
        marginBottom: spacing.sm,
    },
    legalLinks: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
    },
    legalLink: {
        fontSize: rfs(12),
        color: colors.primary.sage,
        fontWeight: typography.fontWeight.medium,
    },
    legalSeparator: {
        fontSize: rfs(12),
        color: colors.text.grey,
        marginHorizontal: spacing.sm,
    },
});

export default SubscriptionScreen;
