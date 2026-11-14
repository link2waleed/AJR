/**
 * Fakes for the native modules the hooks / contexts under test import.
 * Tests import this file to drive them (it is the same module instance the
 * app code receives through hooks.mjs).
 */

// ── react-native ────────────────────────────────────────────────────────────

export const alerts = [];
export const Alert = { alert: (title, message) => { alerts.push({ title, message }); } };
export const Platform = { OS: 'ios', select: (o) => o.ios ?? o.default };

const appStateListeners = new Set();
export const AppState = {
    currentState: 'active',
    addEventListener(type, cb) {
        appStateListeners.add(cb);
        return { remove: () => appStateListeners.delete(cb) };
    },
};
/** Simulate the app going to the background / coming back. */
export const setAppState = async (state) => {
    AppState.currentState = state;
    await Promise.all([...appStateListeners].map((cb) => cb(state)));
};

// ── expo-av ────────────────────────────────────────────────────────────────

export const audio = {
    sounds: [],          // every sound ever created
    modeCalls: [],       // Audio.setAudioModeAsync arguments
    failUrls: new Set(), // createAsync rejects for these
    loadDelayMs: 0,
};

class FakeSound {
    constructor(uri) {
        this.uri = uri;
        this.loaded = true;
        this.playing = false;
        this.listener = null;
        this.playCalls = 0;
    }
    emit(status) { if (this.listener) this.listener(status); }
    setOnPlaybackStatusUpdate(cb) { this.listener = cb; }
    async playAsync() {
        if (!this.loaded) throw new Error('Cannot complete operation because sound is not loaded.');
        this.playCalls++;
        this.playing = true;
        this.emit({ isLoaded: true, isPlaying: true, isBuffering: false });
        return {};
    }
    async pauseAsync() {
        if (!this.loaded) throw new Error('not loaded');
        this.playing = false;
        this.emit({ isLoaded: true, isPlaying: false, isBuffering: false });
        return {};
    }
    async unloadAsync() { this.loaded = false; this.playing = false; return {}; }
    async getStatusAsync() {
        return this.loaded ? { isLoaded: true, isPlaying: this.playing, isBuffering: false } : { isLoaded: false };
    }
    // ── what the OS / audio engine does ──
    /** The ayah reached its end. */
    finish() { this.playing = false; this.emit({ isLoaded: true, isPlaying: false, didJustFinish: true }); }
    /** The OS paused audio (phone call, Siri, another app, leaving the app). */
    osPause() { this.playing = false; this.emit({ isLoaded: true, isPlaying: false, isBuffering: false }); }
    /** The OS threw the player away while the app was in the background. */
    discard() { this.loaded = false; this.playing = false; }
}

export const Audio = {
    setAudioModeAsync: async (mode) => { audio.modeCalls.push(mode); },
    Sound: {
        createAsync: async ({ uri }, { shouldPlay } = {}) => {
            if (audio.loadDelayMs) await new Promise((r) => setTimeout(r, audio.loadDelayMs));
            if (audio.failUrls.has(uri)) throw new Error('network error');
            const sound = new FakeSound(uri);
            audio.sounds.push(sound);
            if (shouldPlay) await sound.playAsync();
            return { sound, status: await sound.getStatusAsync() };
        },
    },
};

/** Sounds that are currently audible. */
export const playingSounds = () => audio.sounds.filter((s) => s.loaded && s.playing);

export const resetAudio = () => {
    audio.sounds.length = 0;
    audio.modeCalls.length = 0;
    audio.failUrls.clear();
    audio.loadDelayMs = 0;
    alerts.length = 0;
};

// ── @react-native-firebase/auth ─────────────────────────────────────────────

const authListeners = new Set();
export const authState = { currentUser: null };
const authInstance = {
    get currentUser() { return authState.currentUser; },
    onAuthStateChanged(cb) {
        authListeners.add(cb);
        cb(authState.currentUser);
        return () => authListeners.delete(cb);
    },
};
export const auth = () => authInstance;
/** Sign a user in or out (null) and notify listeners. */
export const setAuthUser = async (user) => {
    authState.currentUser = user;
    await Promise.all([...authListeners].map((cb) => cb(user)));
};

// ── RevenueCatService ──────────────────────────────────────────────────────

export const ENTITLEMENT_ID = 'AJR+';
export const revenueCat = { subscribed: false, offline: false, calls: 0 };
const rcInfo = () => ({ entitlements: { active: revenueCat.subscribed ? { [ENTITLEMENT_ID]: {} } : {} } });
const rcCall = (value) => async () => {
    revenueCat.calls++;
    if (revenueCat.offline) throw new Error('offline');
    return typeof value === 'function' ? value() : value;
};
export const RevenueCatService = {
    initialize: rcCall(undefined),
    identifyUser: rcCall(undefined),
    getCustomerInfo: rcCall(rcInfo),
    getOfferings: rcCall({ availablePackages: [] }),
    checkProAccess: rcCall(() => revenueCat.subscribed),
    addCustomerInfoListener: () => { },
    isAnonymous: rcCall(true),
    logOut: rcCall(undefined),
};

// ── FirebaseService ─────────────────────────────────────────────────────────

export const firebaseUser = { doc: { isProUser: false }, offline: false, statusWrites: [] };
export const FirebaseService = {
    updateUserSubscriptionStatus: (isPro) => { firebaseUser.statusWrites.push(isPro); },
    getUserRootData: async () => {
        if (firebaseUser.offline) throw new Error('unavailable');
        return firebaseUser.doc;
    },
};
