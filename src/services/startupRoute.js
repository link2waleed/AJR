/**
 * Startup routing: where the app goes after the splash screen, and whether
 * today's open gets the full splash animation.
 *
 * Dependencies are injectable so every path is covered by
 * scripts/verify-startup.mjs (npm run verify:startup).
 */

import { isGrandfatheredUser as defaultIsGrandfathered } from './subscriptionAccess';
import FreeAccess from './freeAccess';

/** Free access for everyone switched on in the remote config (e.g. Ramadan). */
const defaultIsFreeAccess = async () => {
    await FreeAccess.ready();
    return FreeAccess.isActive();
};

// ── Once-a-day splash ────────────────────────────────────────

export const SPLASH_FULL_DATE_KEY = '@ajr_splash_full_date';

/** Local calendar day, e.g. "2026-11-13". */
export const todayKey = (date = new Date()) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/**
 * True for the first open of the day (and records it). Later opens the same
 * day return false. If storage fails, show the full splash (safe default).
 */
export const shouldShowFullSplash = async (storage, today = todayKey()) => {
    try {
        if ((await storage.getItem(SPLASH_FULL_DATE_KEY)) === today) return false;
        await storage.setItem(SPLASH_FULL_DATE_KEY, today);
    } catch (e) {
        // storage unavailable: full splash
    }
    return true;
};

// ── Auth ─────────────────────────────────────────────────────

/**
 * Resolve with the signed-in user once Firebase has restored the session
 * (reading currentUser immediately at launch can still be null for a
 * signed-in user). Falls back to currentUser after `timeoutMs`.
 */
export const waitForAuthRestored = (authInstance, timeoutMs = 5000) => new Promise((resolve) => {
    let done = false;
    let unsubscribe = null;
    const finish = (user) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (unsubscribe) unsubscribe();
        resolve(user ?? null);
    };
    const timer = setTimeout(() => finish(authInstance.currentUser), timeoutMs);
    unsubscribe = authInstance.onAuthStateChanged((user) => finish(user));
    // The listener can fire synchronously, before `unsubscribe` was assigned
    if (done && unsubscribe) unsubscribe();
});

// ── Routing ──────────────────────────────────────────────────

const defaultDeps = () => ({
    auth: require('@react-native-firebase/auth').default(),
    RevenueCat: require('./RevenueCatService').default,
    Firebase: require('./FirebaseService').default,
    Storage: require('./StorageService').default,
    ensureFirebaseApp: require('./FirebaseInit').ensureFirebaseApp,
    isGrandfatheredUser: defaultIsGrandfathered,
    authTimeoutMs: 5000,
    log: console,
});

/**
 * Full access or paywall for a signed-in, onboarded user: { name }.
 * Used at startup and right after sign-in / sign-up, so every entry point
 * applies the same rules in the same order.
 *
 * Order matters for offline safety: grandfathered access needs no network,
 * the RevenueCat entitlement is cached on the device, and Firestore is only
 * consulted when neither grants access.
 */
export const resolveAccessRoute = async ({
    user,
    knownUserData,
    RevenueCat = require('./RevenueCatService').default,
    Firebase = require('./FirebaseService').default,
    isGrandfatheredUser = defaultIsGrandfathered,
    isFreeAccess = defaultIsFreeAccess,
    log = console,
}) => {
    // 1. Accounts created before the paywall launched keep full access
    if (isGrandfatheredUser(user)) return { name: 'MainApp' };

    // Free for everyone right now (remote config, saved on the phone)
    try {
        if (await isFreeAccess()) return { name: 'MainApp' };
    } catch (e) {
        log.warn?.('[Access] Free access check failed:', e?.message);
    }

    // 2. Paid subscription (RevenueCat caches the entitlement on device)
    try {
        await RevenueCat.initialize();
        await RevenueCat.identifyUser(user.uid).catch(() => { });
        if (await RevenueCat.checkProAccess()) return { name: 'MainApp' };
    } catch (e) {
        log.warn?.('[Access] RevenueCat check failed:', e?.message);
    }

    // 3. Pro flag on the user document
    try {
        const userData = knownUserData ?? await Firebase.getUserRootData();
        if (userData?.isProUser) return { name: 'MainApp' };
    } catch (e) {
        log.warn?.('[Access] User document unavailable:', e?.message);
    }
    return { name: 'Subscription' };
};

/**
 * Decide the first screen: { name, params? }.
 *
 * Order matters for offline safety: grandfathered access needs no network,
 * the RevenueCat entitlement is cached on the device, and Firestore is only
 * consulted when neither grants access.
 */
export const resolveStartupRoute = async ({ checkForUpdates, hardUpdateState = 'hard', ...overrides } = {}) => {
    const REQUIRED = ['auth', 'RevenueCat', 'Firebase', 'Storage'];
    // Only load the real (native) services for what wasn't injected
    const deps = REQUIRED.every((k) => k in overrides)
        ? { isGrandfatheredUser: defaultIsGrandfathered, authTimeoutMs: 5000, log: console, ...overrides }
        : { ...defaultDeps(), ...overrides };
    const { auth, RevenueCat, Firebase, Storage, isGrandfatheredUser, isFreeAccess, log } = deps;

    if (checkForUpdates) {
        const updateResult = await checkForUpdates();
        if (updateResult?.state === hardUpdateState) {
            return { name: 'HardUpdate', params: { config: updateResult.config } };
        }
        // Soft updates are shown by HomeScreen via context
    }

    deps.ensureFirebaseApp?.();
    const user = await waitForAuthRestored(auth, deps.authTimeoutMs);
    if (!user) return { name: 'Welcome' };

    const accessRoute = (knownUserData) =>
        resolveAccessRoute({ user, knownUserData, RevenueCat, Firebase, isGrandfatheredUser, isFreeAccess, log });

    let completedLocally;
    try {
        // Local flag first for robust offline handling
        completedLocally = await Storage.getOnboardingCompleted(user.uid);
    } catch (e) {
        log.error?.('[Startup] Local storage error:', e);
        return { name: 'Name' };
    }
    if (completedLocally) return accessRoute();

    // Local flag missing: verify onboarding on the server
    try {
        const userData = await Firebase.getUserRootData();
        if (userData?.['onboarding-process'] === false) {
            await Storage.setOnboardingCompleted(user.uid, true);
            return accessRoute(userData);
        }
        return { name: 'Name' };
    } catch (e) {
        // Not verified locally and server unavailable: don't allow MainApp
        log.error?.('[Startup] Error checking onboarding status:', e);
        return { name: 'Name' };
    }
};
