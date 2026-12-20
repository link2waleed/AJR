#!/usr/bin/env node
/**
 * Startup routing checks:  npm run verify:startup
 *
 * Runs the real src/services/startupRoute.js with fake auth / RevenueCat /
 * Firestore / storage and checks every path the splash screen can take,
 * including offline and slow-auth cases, plus the once-a-day splash rule.
 */

const { resolveStartupRoute, shouldShowFullSplash, waitForAuthRestored, todayKey, SPLASH_FULL_DATE_KEY } =
    await import(new URL('../src/services/startupRoute.js', import.meta.url).href);

let failures = 0;
let checks = 0;
const ok = (cond, msg) => {
    checks++;
    console.log(`${cond ? '✓' : '✗'} ${msg}`);
    if (!cond) failures++;
};

const OLD = '2026-04-06T11:13:00.000Z';   // before the 2026-07-01 cut-off → grandfathered
const NEW = '2026-09-01T10:00:00.000Z';   // after → needs a subscription
const fail = (msg) => () => { throw new Error(msg); };

/** Build a scenario with sensible defaults; override what the case is about. */
const scenario = ({
    user = { uid: 'u1', metadata: { creationTime: NEW } },
    authDelayMs = 0,                 // when Firebase reports the restored session
    authNeverFires = false,
    currentUserAtStart = null,       // what auth().currentUser is right at launch
    hasSub = false,
    rcThrows = false,
    userDoc = { 'onboarding-process': false, isProUser: false },
    userDocThrows = false,
    onboardedLocally = true,
    storageThrows = false,
    update = { state: 'none' },
    freeAccess = false,
} = {}) => {
    const calls = { firestore: 0, rc: 0, setOnboarding: 0 };
    const auth = {
        currentUser: currentUserAtStart,
        onAuthStateChanged(cb) {
            let active = true;
            if (!authNeverFires) {
                const fire = () => { if (active) { auth.currentUser = user; cb(user); } };
                if (authDelayMs === 0) fire(); else setTimeout(fire, authDelayMs);
            }
            return () => { active = false; };
        },
    };
    const deps = {
        checkForUpdates: async () => update,
        hardUpdateState: 'hard',
        authTimeoutMs: 300,
        auth,
        RevenueCat: {
            initialize: async () => { calls.rc++; if (rcThrows) throw new Error('offline'); },
            identifyUser: async () => { },
            checkProAccess: async () => { if (rcThrows) throw new Error('offline'); return hasSub; },
        },
        Firebase: {
            getUserRootData: async () => { calls.firestore++; if (userDocThrows) throw new Error('unavailable'); return userDoc; },
        },
        Storage: {
            getOnboardingCompleted: async () => { if (storageThrows) throw new Error('storage'); return onboardedLocally; },
            setOnboardingCompleted: async () => { calls.setOnboarding++; },
        },
        isFreeAccess: async () => freeAccess,
        log: { warn() { }, error() { } },
    };
    return { deps, calls };
};

const route = async (opts) => {
    const { deps, calls } = scenario(opts);
    const r = await resolveStartupRoute(deps);
    return { ...r, calls };
};

console.log('\nRouting\n');

ok((await route({ user: null })).name === 'Welcome', 'signed out → Welcome');
{
    const r = await route({ update: { state: 'hard', config: { min: '2.0' } } });
    ok(r.name === 'HardUpdate' && r.params.config.min === '2.0', 'forced update → HardUpdate (before anything else)');
}
ok((await route({ update: { state: 'soft' } })).name === 'Subscription', 'soft update → normal routing (shown later on Home)');

// Auth restore timing — the reason we wait instead of reading currentUser at launch
{
    const r = await route({ authDelayMs: 150, currentUserAtStart: null, hasSub: true });
    ok(r.name === 'MainApp', 'session restored after 150 ms (currentUser null at launch) → MainApp, not Welcome');
}
{
    const r = await route({ authNeverFires: true, currentUserAtStart: { uid: 'u1', metadata: { creationTime: NEW } }, hasSub: true });
    ok(r.name === 'MainApp', 'auth listener never fires → falls back to currentUser after timeout');
}
ok((await route({ authNeverFires: true, currentUserAtStart: null })).name === 'Welcome', 'auth never fires and no user → Welcome');

// Access (onboarded locally)
ok((await route({ hasSub: true })).name === 'MainApp', 'subscriber → MainApp');
ok((await route({})).name === 'Subscription', 'no subscription, not grandfathered → Subscription (paywall)');
ok((await route({ userDoc: { isProUser: true } })).name === 'MainApp', 'Firestore isProUser → MainApp');
{
    const r = await route({ user: { uid: 'u1', metadata: { creationTime: OLD } } });
    ok(r.name === 'MainApp' && r.calls.firestore === 0 && r.calls.rc === 0, 'grandfathered → MainApp without any network call');
}
{
    const r = await route({ user: { uid: 'u1', metadata: { creationTime: OLD } }, rcThrows: true, userDocThrows: true });
    ok(r.name === 'MainApp', 'grandfathered + offline → MainApp (previously sent to paywall)');
}
{
    const r = await route({ hasSub: true, userDocThrows: true });
    ok(r.name === 'MainApp' && r.calls.firestore === 0, 'subscriber + Firestore unavailable → MainApp (Firestore not needed)');
}
ok((await route({ rcThrows: true, userDoc: { isProUser: true } })).name === 'MainApp', 'RevenueCat fails but Firestore pro → MainApp');
ok((await route({ rcThrows: true, userDocThrows: true })).name === 'Subscription', 'everything offline, not grandfathered → Subscription');
{
    const r = await route({ freeAccess: true, rcThrows: true, userDocThrows: true });
    ok(r.name === 'MainApp' && r.calls.rc === 0 && r.calls.firestore === 0,
        'free access for everyone (remote config) → MainApp without the paywall or any network call');
}
ok((await route({ freeAccess: true, onboardedLocally: false, userDoc: { 'onboarding-process': true } })).name === 'Name',
    'free access does not skip unfinished onboarding → Name');

// Onboarding not recorded on this device
{
    const r = await route({ onboardedLocally: false, hasSub: true });
    ok(r.name === 'MainApp' && r.calls.setOnboarding === 1 && r.calls.firestore === 1,
        'onboarded on server (reinstall) → saved locally, then MainApp (one Firestore read)');
}
ok((await route({ onboardedLocally: false, userDoc: { 'onboarding-process': true } })).name === 'Name', 'onboarding unfinished → Name');
ok((await route({ onboardedLocally: false, userDocThrows: true })).name === 'Name', 'onboarding unverifiable offline → Name (never MainApp)');
ok((await route({ storageThrows: true })).name === 'Name', 'local storage error → Name');

console.log('\nAuth listener\n');
{
    // Listener that fires synchronously during subscription must still be removed
    let removed = false;
    const fakeAuth = { currentUser: null, onAuthStateChanged(cb) { cb({ uid: 'x' }); return () => { removed = true; }; } };
    const u = await waitForAuthRestored(fakeAuth, 1000);
    ok(u?.uid === 'x' && removed, 'synchronous auth callback → resolves and unsubscribes (no leak)');
}

console.log('\nOnce-a-day splash\n');
{
    const mem = new Map();
    const storage = { getItem: async (k) => mem.get(k) ?? null, setItem: async (k, v) => { mem.set(k, v); } };
    ok(await shouldShowFullSplash(storage, '2026-11-13') === true, 'first open of the day → full splash');
    ok(mem.get(SPLASH_FULL_DATE_KEY) === '2026-11-13', '…and the day is recorded');
    ok(await shouldShowFullSplash(storage, '2026-11-13') === false, 'second open same day → quick');
    ok(await shouldShowFullSplash(storage, '2026-11-13') === false, 'third open same day → quick');
    ok(await shouldShowFullSplash(storage, '2026-11-14') === true, 'next day → full splash again');
    const broken = { getItem: async () => { throw new Error('x'); }, setItem: async () => { throw new Error('x'); } };
    ok(await shouldShowFullSplash(broken, '2026-11-13') === true, 'storage error → full splash (safe default)');
    ok(todayKey(new Date(2026, 0, 5, 23, 59)) === '2026-01-05', 'todayKey uses the local calendar day');
}

console.log(failures ? `\n${failures} of ${checks} startup check(s) FAILED\n` : `\nAll ${checks} startup checks passed\n`);
process.exit(failures ? 1 : 0);
