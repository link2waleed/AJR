import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    KeyboardAvoidingView,
    Platform,
    Image,
    Dimensions,
    Alert,
    ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    GradientBackground,
    Button,
    Input,
    Checkbox,
} from '../components';
import BrandLogo from '../components/BrandLogo';
import { colors, typography, spacing } from '../theme';
import auth from '@react-native-firebase/auth';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import * as AppleAuthentication from 'expo-apple-authentication';
import { SocialButton } from '../components';
import FirebaseService from '../services/FirebaseService';
import { wp, hp, fs as rfs, wpx, hpx } from '../utils/responsive';

const { width: screenWidth, height: screenHeight } = Dimensions.get('window');

// Responsive breakpoints
const isSmallDevice = screenWidth < 375;
const isMediumDevice = screenWidth >= 375 && screenWidth < 414;
const isLargeDevice = screenWidth >= 414;

// Responsive values
const logoSize = wpx(140);
const titleSize = rfs(25);
const horizontalPadding = spacing.lg;
const topPadding = screenHeight < 700 ? spacing.xl : spacing.xxl;

const SignUpScreen = ({ navigation }) => {
    const insets = useSafeAreaInsets();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    // const [agreeToTerms, setAgreeToTerms] = useState(false);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        // Configure Google Sign-In
        GoogleSignin.configure({
            webClientId: '6867275830-tpr0c9h43d8m3rl3u8fpu2akt19vhekb.apps.googleusercontent.com',
        });
    }, []);

    const checkSubscriptionAndNavigate = async (uid, userData, userCredential) => {
        try {
            const RevenueCatService = require('../services/RevenueCatService').default;
            await RevenueCatService.initialize();
            await RevenueCatService.identifyUser(uid).catch(() => {});
            const hasSub = await RevenueCatService.checkProAccess();
            
            let isFirebasePro = false;
            if (userData?.isProUser) {
                isFirebasePro = true;
            }
            
            let isGrandfathered = false;
            try {
                const cutoffDate = new Date('2026-07-01T00:00:00Z');
                const currentUser = userCredential?.user || auth().currentUser;
                const creationTime = new Date(currentUser.metadata.creationTime);
                if (creationTime < cutoffDate) {
                    isGrandfathered = true;
                }
            } catch (e) {
                console.warn('Error checking grandfather status:', e);
            }
            
            if (hasSub || isFirebasePro || isGrandfathered) {
                navigation.reset({ index: 0, routes: [{ name: 'MainApp' }] });
            } else {
                navigation.reset({ index: 0, routes: [{ name: 'Subscription' }] });
            }
        } catch (subErr) {
            console.warn('[Auth] Subscription check failed, defaulting to paywall:', subErr.message);
            navigation.reset({ index: 0, routes: [{ name: 'Subscription' }] });
        }
    };

    const navigateAfterAuth = async (userCredential = null) => {
        try {
            if (userCredential?.additionalUserInfo?.isNewUser) {
                navigation.reset({
                    index: 0,
                    routes: [{ name: 'Name' }],
                });
                return;
            }

            const StorageService = require('../services/StorageService').default;
            const uid = userCredential?.user?.uid || auth().currentUser?.uid;
            
            const isCompletedLocally = await StorageService.getOnboardingCompleted(uid);
            let userData = null;

            if (isCompletedLocally) {
                userData = await FirebaseService.getUserRootData().catch(() => null);
                await checkSubscriptionAndNavigate(uid, userData, userCredential);
                return;
            }

            userData = await FirebaseService.getUserRootData();
            if (userData && userData['onboarding-process'] === false) {
                // Onboarding complete – save locally and check paywall
                await StorageService.setOnboardingCompleted(uid, true);
                await checkSubscriptionAndNavigate(uid, userData, userCredential);
            } else {
                // Onboarding not finished or missing – resume from Name screen
                navigation.reset({
                    index: 0,
                    routes: [{ name: 'Name' }],
                });
            }
        } catch (error) {
            console.error('Post-auth navigation error (sign up):', error);
            // If any error occurs and we haven't locally verified completion, force onboarding
            navigation.reset({
                index: 0,
                routes: [{ name: 'Name' }],
            });
        }
    };

    const handleSignUp = async () => {
        if (!email || !password || !confirmPassword) {
            Alert.alert('Error', 'Please fill in all fields');
            return;
        }

        if (password !== confirmPassword) {
            Alert.alert('Error', 'Passwords do not match');
            return;
        }

        // if (!agreeToTerms) {
        //     Alert.alert('Agreement Required', 'Please review and accept the Terms of Service and Privacy Policy to continue.');
        //     return;
        // }

        if (password.length < 6) {
            Alert.alert('Error', 'Password must be at least 6 characters');
            return;
        }

        setLoading(true);
        try {
            const userCredential = await auth().createUserWithEmailAndPassword(email, password);
            console.log('User account created:', userCredential.user);
            // New email user – start onboarding
            navigation.navigate('Name');
        } catch (error) {
            console.error('Sign up error:', error);
            let errorMessage = 'Failed to create account';

            if (error.code === 'auth/email-already-in-use') {
                errorMessage = 'This email is already registered';
            } else if (error.code === 'auth/invalid-email') {
                errorMessage = 'Invalid email address';
            } else if (error.code === 'auth/weak-password') {
                errorMessage = 'Password is too weak';
            }

            Alert.alert('Sign Up Error', errorMessage);
        } finally {
            setLoading(false);
        }
    };

    const GoToSignIn = () => {
        navigation.navigate('SignIn');
    };

    const handleAppleSignUp = async () => {
        setLoading(true);
        try {
            // Apple Sign-In is only available on iOS
            if (Platform.OS !== 'ios') {
                Alert.alert('Not Available', 'Apple Sign-In is only available on iOS');
                setLoading(false);
                return;
            }

            const credentials = await AppleAuthentication.signInAsync({
                requestedScopes: [
                    AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
                    AppleAuthentication.AppleAuthenticationScope.EMAIL,
                ],
            });

            console.log('Apple sign-in credentials:', credentials);

            if (credentials && credentials.identityToken) {
                // Create an Apple credential with the token
                const appleCredential = auth.AppleAuthProvider.credential(
                    credentials.identityToken,
                    credentials.nonce
                );

                // Sign-in the user with the credential
                const userCredential = await auth().signInWithCredential(appleCredential);
                console.log('User signed up with Apple:', userCredential.user.email);

                // For Apple, treat re-using an existing account like sign-in and route based on onboarding status
                await navigateAfterAuth(userCredential);
            } else {
                throw new Error('No identity token received from Apple Sign-In');
            }
        } catch (error) {
            console.error('Apple sign up error:', error);
            if (error.code === AppleAuthentication.AppleAuthenticationButtonErrorCode.CANCELED) {
                return; // User cancelled, don't show error
            } else if (error.code === AppleAuthentication.AppleAuthenticationButtonErrorCode.NOT_HANDLED) {
                // This is common and can be ignored
                return;
            }
            Alert.alert('Apple Sign Up Error', error.message || 'Failed to sign up with Apple');
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleSignUp = async () => {
        setLoading(true);
        try {
            // Sign out from Google to clear cached account and show account picker
            await GoogleSignin.signOut();

            // Check if your device supports Google Play
            await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

            // Get user info - now with account picker
            const userInfo = await GoogleSignin.signIn();

            console.log('Full user info:', JSON.stringify(userInfo, null, 2));

            // Try to get idToken from different possible locations
            const idToken = userInfo.idToken || userInfo?.data?.idToken;

            if (!idToken) {
                console.error('User info structure:', userInfo);
                throw new Error('No ID token received from Google Sign-In');
            }

            console.log('Got idToken:', idToken);

            // Create a Google credential with the token
            const googleCredential = auth.GoogleAuthProvider.credential(idToken);

            // Sign-in the user with the credential
            const userCredential = await auth().signInWithCredential(googleCredential);
            console.log('User signed up with Google:', userCredential.user.email);

            // For Google, treat re-using an existing account like sign-in and route based on onboarding status
            await navigateAfterAuth(userCredential);
        } catch (error) {
            console.error('Google sign up error:', error);
            console.error('Error code:', error.code);
            console.error('Error message:', error.message);

            let errorMessage = 'Failed to sign up with Google';

            if (error.code === 'sign_in_cancelled') {
                return; // User cancelled, don't show error
            } else if (error.code === 'in_progress') {
                errorMessage = 'Sign up is already in progress';
            }

            Alert.alert('Google Sign Up Error', errorMessage);
        } finally {
            setLoading(false);
        }
    };

    return (
        <GradientBackground>
            <KeyboardAvoidingView
                style={[styles.container, { paddingTop: insets.top }]}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
            >
                <ScrollView
                    contentContainerStyle={[
                        styles.scrollContent,
                        { paddingHorizontal: horizontalPadding, paddingTop: topPadding }
                    ]}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    bounces={false}
                >
                    {/* Brand Logo */}
                    <View style={styles.logoContainer}>
                        <BrandLogo size={logoSize} />
                    </View>

                    {/* Title */}
                    <Text style={[styles.title, { fontSize: titleSize }]}>Sign Up</Text>

                    {/* Form */}
                    <View style={styles.form}>
                        <Text style={styles.label}>Email</Text>
                        <Input
                            value={email}
                            onChangeText={setEmail}
                            placeholder="Enter Your Email"
                            iconName="mail-outline"
                            keyboardType="email-address"
                            autoCapitalize="none"
                            editable={!loading}
                        />

                        <Text style={[styles.label, styles.labelSpacing]}>Password</Text>
                        <Input
                            value={password}
                            onChangeText={setPassword}
                            placeholder="Enter Password"
                            iconName="lock-closed-outline"
                            secureTextEntry
                            editable={!loading}
                        />

                        <Text style={[styles.label, styles.labelSpacing]}>Confirm Password</Text>
                        <Input
                            value={confirmPassword}
                            onChangeText={setConfirmPassword}
                            placeholder="Enter Password"
                            iconName="lock-closed-outline"
                            secureTextEntry
                            editable={!loading}
                        />

                        {/* <Checkbox
                            checked={agreeToTerms}
                            onToggle={() => setAgreeToTerms(!agreeToTerms)}
                            label="I agree to the "
                            linkText="Terms & Privacy Policy"
                            onLinkPress={() => console.log('Open Terms')}
                            style={styles.checkbox}
                        /> */}
                    </View>

                    {/* Sign Up Button */}
                    <Button
                        title={loading ? "Signing Up..." : "Sign Up"}
                        onPress={handleSignUp}
                        icon="arrow-forward"
                        style={styles.actionButton}
                        disabled={loading}
                    />

                    {/* Divider */}
                    <View style={styles.divider}>
                        <View style={styles.dividerLine} />
                        <Text style={styles.dividerText}>OR</Text>
                        <View style={styles.dividerLine} />
                    </View>

                    {/* Social Buttons */}
                    {Platform.OS === 'ios' && (
                        <SocialButton
                            provider="apple"
                            onPress={handleAppleSignUp}
                            isSignIn={false}
                            style={styles.socialButton}
                            disabled={loading}
                        />
                    )}

                    <SocialButton
                        provider="google"
                        onPress={handleGoogleSignUp}
                        isSignIn={false}
                        style={styles.socialButton}
                        disabled={loading}
                    />

                    {/* Sign In Link */}
                    <View style={styles.linkContainer}>
                        <Text style={styles.linkText}>Already have an account? </Text>
                        <TouchableOpacity onPress={GoToSignIn} disabled={loading}>
                            <Text style={styles.linkAction}>Sign In</Text>
                        </TouchableOpacity>
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
            {loading && (
                <View style={styles.loadingOverlay}>
                    <ActivityIndicator size="large" color="#ffffff" />
                </View>
            )}
        </GradientBackground>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        marginTop: spacing.lg,
    },
    scrollContent: {
        flexGrow: 1,
        paddingBottom: spacing.xl,
    },
    logoContainer: {
        alignItems: 'center',
        marginBottom: spacing.md,
    },
    logo: {
        // Size is set dynamically
    },
    title: {
        fontWeight: typography.fontWeight.medium,
        color: colors.text.primary,
        textAlign: 'center',
        marginBottom: spacing.lg,
    },
    form: {
        marginBottom: spacing.md,
    },
    label: {
        fontSize: rfs(14),
        fontWeight: typography.fontWeight.medium,
        color: colors.text.primary,
        marginBottom: spacing.xs,
    },
    labelSpacing: {
        marginTop: spacing.sm,
    },
    checkbox: {
        marginTop: spacing.md,
    },
    actionButton: {
        marginBottom: spacing.md,
    },
    divider: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: spacing.md,
    },
    dividerLine: {
        flex: 1,
        height: hpx(1),
        backgroundColor: colors.text.muted,
    },
    dividerText: {
        marginHorizontal: spacing.md,
        color: colors.text.muted,
        fontSize: rfs(14),
    },
    socialButton: {
        marginBottom: spacing.sm,
    },
    linkContainer: {
        flexDirection: 'row',
        justifyContent: 'center',
        marginTop: spacing.sm,
        paddingBottom: spacing.md,
    },
    linkText: {
        color: colors.text.primary,
        fontSize: rfs(14),
    },
    linkAction: {
        color: colors.text.primary,
        fontSize: rfs(14), 
        fontWeight: typography.fontWeight.bold,
        textDecorationLine: 'underline',
        textDecorationColor: colors.text.primary,
    },
    loadingOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.4)',
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 999,
    },
});

export default SignUpScreen;