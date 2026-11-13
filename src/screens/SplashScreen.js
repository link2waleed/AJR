import React, { useEffect, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    Image,
    Animated,
    Easing,
    Dimensions
} from 'react-native';
import { GradientBackground } from '../components';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resolveStartupRoute, shouldShowFullSplash } from '../services/startupRoute';
import { spacing } from '../theme';
import auth from '@react-native-firebase/auth';
import firebase from '@react-native-firebase/app';

import { MoonCrescent, LeafFlower, LetterA, LetterJ, LetterR } from '../components/AJRLettersSVG';

// The SVGs are wrapped in Animated.View directly instead of createAnimatedComponent to prevent Native Driver bugs
import { useUpdate } from '../context';
import { UPDATE_STATE } from '../update-screens/UpdateService';
import { wp, hp, fs as rfs, wpx, hpx } from '../utils/responsive';

const { width } = Dimensions.get('window');

// Full splash animation once per day; later opens that day only flash the logo.
const FULL_SPLASH_MS = 7500;   // length of the full logo animation
const QUICK_SPLASH_MS = 900;   // minimum time on later opens the same day
const QUICK_FADE_MS = 300;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SplashScreen = ({ navigation }) => {
    const { checkForUpdates } = useUpdate();
    // Animation values for AJR letters
    const letterAOpacity = useRef(new Animated.Value(0)).current;
    const letterJOpacity = useRef(new Animated.Value(0)).current;
    const letterROpacity = useRef(new Animated.Value(0)).current;

    // Animation values for moon
    const moonOpacity = useRef(new Animated.Value(0)).current;

    // Animation values for "Water your soul" text
    const brandTextOpacity = useRef(new Animated.Value(0)).current;

    // Animation values for flower growing from crescent (grows slowly upward)
    const leafScaleY = useRef(new Animated.Value(0)).current;  // scale from bottom
    const leafScaleX = useRef(new Animated.Value(0)).current;  // width blooms in slightly after
    const leafOpacity = useRef(new Animated.Value(0)).current;
    const leafTranslateY = useRef(new Animated.Value(30)).current; // starts lower, rises up

    useEffect(() => {
        let cancelled = false;

        // ── Decide where to go (runs while the logo animates) ──
        const routePromise = resolveStartupRoute({
            checkForUpdates,
            hardUpdateState: UPDATE_STATE.HARD,
        }).catch((e) => {
            console.error('[Splash] Routing failed:', e);
            return { name: auth().currentUser ? 'Name' : 'Welcome' };
        });

        (async () => {
            // Full animation once a day; later opens the same day are quick
            const quick = !(await shouldShowFullSplash(AsyncStorage));
            if (cancelled) return;

            if (quick) {
                Animated.parallel([
                    moonOpacity, letterAOpacity, letterJOpacity, letterROpacity, brandTextOpacity,
                    leafOpacity, leafScaleY, leafScaleX,
                ].map((v) => Animated.timing(v, { toValue: 1, duration: QUICK_FADE_MS, useNativeDriver: true }))
                    .concat(Animated.timing(leafTranslateY, { toValue: 0, duration: QUICK_FADE_MS, useNativeDriver: true }))
                ).start();
            } else {
                Animated.sequence([
                    // Phase 1: Moon and AJR letters fade in together (1s)
                    Animated.parallel([
                        // Moon fades in
                        Animated.timing(moonOpacity, {
                            toValue: 1,
                            duration: 1200, // slower
                            useNativeDriver: true,
                        }),
                        // AJR letters appear with very calm stagger and slow fade
                        Animated.stagger(500, [ // 0.5s between each letter starting to fade in
                            Animated.timing(letterAOpacity, {
                                toValue: 1,
                                duration: 1800, // much slower fade
                                useNativeDriver: true,
                            }),
                            Animated.timing(letterJOpacity, {
                                toValue: 1,
                                duration: 1800,
                                useNativeDriver: true,
                            }),
                            Animated.timing(letterROpacity, {
                                toValue: 1,
                                duration: 1800,
                                useNativeDriver: true,
                            }),
                        ]),
                    ]),

                    // Small pause for calm effect
                    Animated.delay(300), // reduced pause

                    // Phase 2: "Water your soul" text fades in
                    Animated.timing(brandTextOpacity, {
                        toValue: 1,
                        duration: 1200, // slower
                        useNativeDriver: true,
                    }),

                    // Small pause before flower starts growing
                    Animated.delay(300), // reduced pause

                    // Phase 3: Flower slowly grows upward from the moon base
                    Animated.parallel([
                        // Fade in gently as it starts growing
                        Animated.timing(leafOpacity, {
                            toValue: 1,
                            duration: 1000,
                            easing: Easing.out(Easing.quad),
                            useNativeDriver: true,
                        }),
                        // Grow height (scaleY) slowly from 0 → 1, like a stem rising
                        Animated.timing(leafScaleY, {
                            toValue: 1,
                            duration: 2500, // much slower organic growth
                            easing: Easing.bezier(0.2, 0.0, 0.3, 1.0), // slow start, smooth finish
                            useNativeDriver: true,
                        }),
                        // Width blooms in slightly after height starts (feels organic)
                        Animated.sequence([
                            Animated.delay(500),
                            Animated.timing(leafScaleX, {
                                toValue: 1,
                                duration: 2200,
                                easing: Easing.bezier(0.25, 0.1, 0.25, 1.0),
                                useNativeDriver: true,
                            }),
                        ]),
                        // Rise upward as it grows
                        Animated.timing(leafTranslateY, {
                            toValue: 0,
                            duration: 2500,
                            easing: Easing.bezier(0.2, 0.0, 0.3, 1.0),
                            useNativeDriver: true,
                        }),
                    ]),
                ]).start();
            }

            // Leave once the minimum time has passed AND routing is decided
            const [route] = await Promise.all([
                routePromise,
                sleep(quick ? QUICK_SPLASH_MS : FULL_SPLASH_MS),
            ]);
            if (!cancelled) navigation.replace(route.name, route.params);
        })();

        return () => { cancelled = true; };
    }, [
        navigation,
        moonOpacity,
        leafScaleY,
        leafScaleX,
        leafOpacity,
        leafTranslateY,
        letterAOpacity,
        letterJOpacity,
        letterROpacity,
        brandTextOpacity
    ]);

    return (
        <GradientBackground>
            <View style={styles.container}>
                {/* Logo Container - Moon and Leaf */}
                <View style={styles.logoContainer}>
                    {/* Moon (Crescent) */}
                    <Animated.View style={[styles.moon, { opacity: moonOpacity }]}>
                        <MoonCrescent style={{ width: '100%', height: '100%' }} />
                    </Animated.View>

                    {/* Flower - grows slowly upward from the crescent moon */}
                    <Animated.View
                        style={[
                            styles.leaf,
                            {
                                opacity: leafOpacity,
                                transform: [
                                    { translateY: leafTranslateY },
                                    { scaleY: leafScaleY },
                                    { scaleX: leafScaleX },
                                ],
                            },
                        ]}
                    >
                        <LeafFlower style={{ width: '100%', height: '100%' }} />
                    </Animated.View>
                </View>

                {/* AJR Letters Container */}
                <View style={styles.lettersContainer}>
                    <Animated.View style={{ opacity: letterAOpacity }}>
                        <LetterA style={[styles.letter, styles.letterA]} />
                    </Animated.View>
                    <Animated.View style={{ opacity: letterJOpacity }}>
                        <LetterJ style={[styles.letter, styles.letterJ]} />
                    </Animated.View>
                    <Animated.View style={{ opacity: letterROpacity }}>
                        <LetterR style={[styles.letter, styles.letterR]} />
                    </Animated.View>
                </View>

                {/* Golden Line */}
                <Animated.View style={[styles.goldenLine, { opacity: brandTextOpacity }]} />

                {/* Brand Text - WATER YOUR SOUL */}
                <Animated.Text
                    style={[styles.brandText, { opacity: brandTextOpacity }]}
                >
                    WATER YOUR SOUL
                </Animated.Text>
            </View>
        </GradientBackground>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.xl,
    },
    logoContainer: {
        width: wpx(152),
        height: hpx(152),
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        marginBottom: hpx(10),
    },
    moon: {
        width: wpx(125),
        height: hpx(125),
        position: 'absolute',
    },
    leaf: {
        width: wpx(60),
        height: hpx(76),
        position: 'absolute',
        // Anchor at the bottom-center of the flower so it grows upward from moon base
        bottom: '26%',
        left: '50%',
        marginLeft: wpx(-30),
    },
    lettersContainer: {
        flexDirection: 'row',
        alignItems: 'center', // Centers them vertically, so J sticks out equally from top and bottom!
        justifyContent: 'center',
        marginTop: hpx(5),
        marginBottom: hpx(5),
        gap: wpx(5)
    },
    letter: {
        shadowColor: '#000',
        shadowOffset: { width: wpx(1), height: hpx(2) },
        shadowOpacity: 0.35,
        shadowRadius: wpx(3),
        elevation: 5, // For Android
    },
    letterA: {
        width: wpx(51), // 64 * 0.8
        height: hpx(52), // 65 * 0.8
        marginTop: 0,
    },
    letterJ: {
        width: wpx(34), // Wider to match A/R stroke thickness
        height: hpx(52), // Same cap height as A and R
        marginTop: 0,
        marginLeft: wpx(5),
        marginRight: wpx(8),
    },
    letterR: {
        width: wpx(48), // 60 * 0.8
        height: hpx(52), // 65 * 0.8
        marginTop: 0,
    },
    goldenLine: {
        height: hpx(1),
        width: wpx(50),
        backgroundColor: '#C8A97E', // Premium subtle gold color
        alignSelf: 'center',
        marginBottom: hpx(20),
        marginTop: hpx(12),
    },
    brandText: {
        fontSize: rfs(13), // Increased for slightly more presence
        fontWeight: '300',
        color: '#FFFFFF',
        letterSpacing: rfs(6),
        textAlign: 'center',
    },
});

export default SplashScreen;
