#!/usr/bin/env node
/**
 * Premium access checks (grandfathered users):  npm run verify:premium
 *
 * Accounts created before the paywall launched (2026-07-01) keep full access
 * for free. These checks run the real app code:
 *   1. the cut-off rule (src/services/subscriptionAccess.js)
 *   2. the subscription state every screen reads (src/context/SubscriptionContext.js)
 *   3. where sign-in / sign-up / app start send the user (src/services/startupRoute.js)
 *   4. that Profile and the Premium screen show "Active", not "Upgrade",
 *      to anyone with access (source check of the screens)
 *   5. free access for everyone from the remote config (src/services/freeAccess.js)
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { renderHook } from './ui-harness/fake-react.mjs';
import { setAuthUser, authState, revenueCat, firebaseUser } from './ui-harness/stubs.mjs';

const src = (p) => new URL(`../src/${p}`, import.meta.url);
const { isGrandfatheredUser, GRANDFATHER_CUTOFF } = await import(src('services/subscriptionAccess.js').href);
const { SubscriptionProvider } = await import(src('context/SubscriptionContext.js').href);
const { resolveAccessRoute } = await import(src('services/startupRoute.js').href);
const { default: FreeAccess, parseFreeAccess, isFreeAccessOn, localDay, FREE_ACCESS_KEY } = await import(src('services/freeAccess.js').href);
const { store: asyncStore } = await import('../scripts/prayer-times/harness/stubs/async-storage.mjs');

let failures = 0;
let checks = 0;
const print = console.log.bind(console);
console.log = console.warn = console.error = () => { };
const ok = (cond, msg) => {
    checks++;
    print(`${cond ? '✓' : '✗'} ${msg}`);
    if (!cond) failures++;
};
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };

const userCreated = (creationTime, uid = 'u1') => ({ uid, metadata: { creationTime } });
const OLD_USER = userCreated('2026-04-06T11:13:00.000Z', 'old');   // before the paywall
const NEW_USER = userCreated('2026-09-01T10:00:00.000Z', 'new');   // after

// ── 1. Cut-off rule ─────────────────────────────────────────────────────────

print('\nWho is grandfathered\n');
const cut = GRANDFATHER_CUTOFF.getTime();
ok(GRANDFATHER_CUTOFF.toISOString() === '2026-07-01T00:00:00.000Z', 'cut-off is 1 July 2026 (UTC)');
ok(isGrandfatheredUser(OLD_USER), 'account created April 2026 → grandfathered');
ok(!isGrandfatheredUser(NEW_USER), 'account created September 2026 → not grandfathered');
ok(isGrandfatheredUser(userCreated(new Date(cut - 1).toISOString())), 'one millisecond before the cut-off → grandfathered');
ok(!isGrandfatheredUser(userCreated(new Date(cut).toISOString())), 'exactly at the cut-off → not grandfathered');
ok(isGrandfatheredUser(userCreated(cut - 60000)), 'creation time given as a number (Android) → read correctly');
ok(isGrandfatheredUser(userCreated(String(cut - 60000))), 'creation time given as a numeric string → read correctly');
ok(isGrandfatheredUser(userCreated('Mon, 06 Apr 2026 11:13:00 GMT')), 'creation time as a date string → read correctly');
ok(!isGrandfatheredUser(null) && !isGrandfatheredUser({ uid: 'x' }) && !isGrandfatheredUser(userCreated('garbage')),
    'signed out, missing or unreadable creation time → not grandfathered (no crash)');

// ── 2. Subscription state the screens read ─────────────────────────────────

print('\nSubscription state shown in the app\n');
const provider = async ({ user, subscribed = false, offline = false }) => {
    Object.assign(revenueCat, { subscribed, offline });
    authState.currentUser = user;
    const view = renderHook(() => SubscriptionProvider({ children: null }));
    await settle();
    return { get value() { return view.current.props.value; }, unmount: view.unmount };
};
{
    const p = await provider({ user: OLD_USER });
    ok(p.value.hasPremiumAccess && p.value.isGrandfathered && !p.value.isProUser,
        'grandfathered user, no subscription → full access ("Active"), and not counted as a paying subscriber');
    p.unmount();
}
{
    const p = await provider({ user: OLD_USER, offline: true });
    ok(p.value.hasPremiumAccess, 'grandfathered user offline (subscription service unreachable) → still full access');
    p.unmount();
}
{
    const p = await provider({ user: NEW_USER });
    ok(!p.value.hasPremiumAccess && !p.value.isGrandfathered, 'new user without a subscription → no access ("Upgrade")');
    p.unmount();
}
{
    const p = await provider({ user: NEW_USER, subscribed: true });
    ok(p.value.hasPremiumAccess && p.value.isProUser && !p.value.isGrandfathered, 'new user with a subscription → full access, as a subscriber');
    p.unmount();
}
{
    const p = await provider({ user: OLD_USER });
    await setAuthUser(null); await settle();
    ok(!p.value.hasPremiumAccess, 'grandfathered user signs out → access removed on this phone');
    await setAuthUser(NEW_USER); await settle();
    ok(!p.value.hasPremiumAccess, 'then a new account signs in → no access carried over');
    await setAuthUser(OLD_USER); await settle();
    ok(p.value.hasPremiumAccess, 'and the grandfathered account signs back in → access again');
    p.unmount();
}

// ── 3. Where sign-in, sign-up and app start lead ────────────────────────────

print('\nAfter sign-in / sign-up / app start\n');
const access = async ({ user, subscribed = false, rcOffline = false, doc = { isProUser: false }, fsOffline = false, knownUserData }) => {
    Object.assign(revenueCat, { subscribed, offline: rcOffline, calls: 0 });
    Object.assign(firebaseUser, { doc, offline: fsOffline });
    const { RevenueCatService } = await import('./ui-harness/stubs.mjs');
    const { FirebaseService } = await import('./ui-harness/stubs.mjs');
    const r = await resolveAccessRoute({ user, knownUserData, RevenueCat: RevenueCatService, Firebase: FirebaseService, log: {} });
    return { ...r, rcCalls: revenueCat.calls };
};
{
    const r = await access({ user: OLD_USER });
    ok(r.name === 'MainApp' && r.rcCalls === 0, 'grandfathered → straight into the app, no network needed');
}
ok((await access({ user: OLD_USER, rcOffline: true, fsOffline: true })).name === 'MainApp',
    'grandfathered and offline at sign-in → into the app (before: sent to the paywall)');
ok((await access({ user: NEW_USER })).name === 'Subscription', 'new user without a subscription → paywall');
ok((await access({ user: NEW_USER, subscribed: true })).name === 'MainApp', 'subscriber → into the app');
ok((await access({ user: NEW_USER, rcOffline: true, doc: { isProUser: true } })).name === 'MainApp',
    'subscriber while the subscription service is down → into the app (account record says Pro)');
ok((await access({ user: NEW_USER, rcOffline: true, knownUserData: { isProUser: true } })).name === 'MainApp',
    'uses the account record already loaded during sign-in');

// ── 4. What the screens show ───────────────────────────────────────────────

print('\nScreens\n');
const require = createRequire(import.meta.url);
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const parse = (p) => {
    const ast = parser.parse(readFileSync(src(p), 'utf8'), { sourceType: 'module', plugins: ['jsx'] });
    return ast;
};
const names = (node) => {
    const out = new Set();
    traverse(node, { noScope: true, Identifier(p) { out.add(p.node.name); } });
    return out;
};
const strings = (node) => {
    const out = [];
    if (!node) return out;
    if (node.type === 'StringLiteral') out.push(node.value);
    if (node.type === 'JSXText') out.push(node.value.trim());
    traverse(node, {
        noScope: true,
        StringLiteral(p) { out.push(p.node.value); },
        JSXText(p) { out.push(p.node.value.trim()); },
    });
    return out;
};
/** Conditions (a ? b : c, a && <x/>) whose result contains one of `texts`. */
const conditionsShowing = (ast, texts) => {
    const found = [];
    traverse(ast, {
        ConditionalExpression(p) {
            const shown = [...strings(p.node.consequent), ...strings(p.node.alternate)];
            // A condition inside the "has access" branch of a hasPremiumAccess check (e.g. which
            // kind of access) is decided by full access too
            const insidePremium = !!p.find((q) => q.key === 'consequent' && q.parentPath?.isConditionalExpression()
                && testUses(q.parentPath.node.test, 'hasPremiumAccess'));
            if (shown.some((s) => texts.includes(s))) found.push({ test: p.node.test, line: p.node.loc.start.line, insidePremium });
        },
    });
    return found;
};
const testUses = (test, name) => test.type === 'Identifier' ? test.name === name : names({ type: 'File', program: { type: 'Program', body: [{ type: 'ExpressionStatement', expression: test }] } }).has(name);

{
    const ast = parse('screens/ProfileScreen.js');
    const conds = conditionsShowing(ast, ['Upgrade', 'Active', 'Subscribe to access AJR', 'Active — Full access to AJR']);
    ok(conds.length >= 2 && conds.every((c) => (testUses(c.test, 'hasPremiumAccess') || c.insidePremium) && !testUses(c.test, 'isProUser')),
        `Profile: the "Active" / "Upgrade" badge and its subtitle are decided by full access, not by paid subscription (${conds.length} places)`);
}
{
    const ast = parse('screens/SubscriptionScreen.js');
    let activeGuard = false;
    let manageGuard = false;
    traverse(ast, {
        IfStatement(p) {
            const shown = strings(p.node.consequent);
            if (shown.includes('AJR Premium Active') && testUses(p.node.test, 'hasPremiumAccess')) activeGuard = true;
        },
        LogicalExpression(p) {
            if (p.node.operator === '&&' && strings(p.node.right).includes('Manage Subscription')
                && p.node.left.type === 'Identifier' && p.node.left.name === 'isProUser') manageGuard = true;
        },
    });
    ok(activeGuard, 'Premium screen: anyone with full access sees "AJR Premium Active" instead of the plans');
    ok(manageGuard, 'Premium screen: "Manage Subscription" only for paying subscribers (grandfathered users have nothing to manage)');
}
{
    let offenders = [];
    const walk = (dir) => {
        const fs = require('node:fs');
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
            if (e.isDirectory()) walk(full);
            else if (e.name.endsWith('.js')) {
                const rel = full.pathname.split('/src/')[1];
                let ast; try { ast = parse(rel); } catch { continue; }
                for (const c of conditionsShowing(ast, ['Upgrade', 'Subscribe to access AJR'])) {
                    if (!testUses(c.test, 'hasPremiumAccess') && !c.insidePremium) offenders.push(`${rel}:${c.line}`);
                }
            }
        }
    };
    walk(src('screens/'));
    walk(src('components/'));
    ok(offenders.length === 0, `no screen shows "Upgrade" based on paid subscription alone${offenders.length ? ` (${offenders.join(', ')})` : ''}`);
}
for (const screen of ['SignInScreen', 'SignUpScreen']) {
    const ast = parse(`screens/${screen}.js`);
    let usesShared = false;
    let ownCheck = false;
    traverse(ast, {
        CallExpression(p) {
            const c = p.node.callee;
            if (c.type === 'Identifier' && c.name === 'resolveAccessRoute') usesShared = true;
            if (c.type === 'MemberExpression' && c.property.name === 'checkProAccess') ownCheck = true;
        },
    });
    ok(usesShared && !ownCheck, `${screen.replace('Screen', '')}: uses the same access rules as app start`);
}

// ── 5. Free access for everyone (remote config) ─────────────────────────────

print('\nFree access for everyone (remote config)\n');
const dayOffset = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDay(d); };
const at = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
{
    const w = parseFreeAccess({ from: '2027-02-07', until: '2027-03-10' });
    ok(w?.from === '2027-02-07' && w?.until === '2027-03-10', 'reads { from, until }');
    ok(!isFreeAccessOn(w, at('2027-02-06')), 'the day before "from" → paywall');
    ok(isFreeAccessOn(w, at('2027-02-07')) && isFreeAccessOn(w, new Date(2027, 1, 7, 0, 1)), '"from" day, from just after midnight → free');
    ok(isFreeAccessOn(w, new Date(2027, 2, 10, 23, 59)), '"until" day, up to midnight → free');
    ok(!isFreeAccessOn(w, new Date(2027, 2, 11, 0, 1)), 'the day after "until" → paywall');
    ok(isFreeAccessOn(parseFreeAccess({}), at('2030-01-01')) && isFreeAccessOn(parseFreeAccess({ until: '2027-03-10' }), at('2026-12-20')),
        'no dates → free until removed; only "until" → free from now');
    ok([null, undefined, 'yes', true, [], { enabled: false }, { enabled: 'false', from: '2027-02-07' },
        { from: '7 Feb 2027' }, { until: '2027-02-30' }, { from: '2027-03-10', until: '2027-02-07' }]
        .every((v) => parseFreeAccess(v) === null),
        'missing, switched off ("enabled": false) or malformed (bad date, from after until) → off, paywall stays');
}
{
    FreeAccess._reset(); asyncStore.clear();
    ok(!FreeAccess.isActive(), 'nothing downloaded yet → off');
    await FreeAccess.applyRemoteConfig({ hardUpdate: {}, freeAccess: { from: dayOffset(-1), until: dayOffset(1) } });
    ok(FreeAccess.isActive() && JSON.parse(asyncStore.get(FREE_ACCESS_KEY))?.until === dayOffset(1),
        'downloaded window covering today → on, and saved on the phone');
    FreeAccess._reset();
    await FreeAccess.ready();
    ok(FreeAccess.isActive(), 'next launch offline → the saved window still applies');
    await FreeAccess.applyRemoteConfig({ hardUpdate: {} });
    ok(!FreeAccess.isActive() && JSON.parse(asyncStore.get(FREE_ACCESS_KEY)) === null,
        'field removed from the config → off (also on the phone)');
}
const freeFor = async (window) => {
    FreeAccess._reset(); asyncStore.clear();
    await FreeAccess.applyRemoteConfig({ freeAccess: window });
};
{
    await freeFor({ from: dayOffset(-3), until: dayOffset(3) });
    const r = await access({ user: NEW_USER });
    ok(r.name === 'MainApp' && r.rcCalls === 0, 'free access on: new user without a subscription → into the app, no paywall');
    ok((await access({ user: NEW_USER, rcOffline: true, fsOffline: true })).name === 'MainApp', 'free access on, offline → into the app');
    await freeFor({ from: dayOffset(-10), until: dayOffset(-1) });
    ok((await access({ user: NEW_USER })).name === 'Subscription', 'free access ended yesterday → paywall again');
    ok((await access({ user: NEW_USER, subscribed: true })).name === 'MainApp', 'free access ended → subscribers still get in');
    await freeFor({ from: dayOffset(1), until: dayOffset(5) });
    ok((await access({ user: NEW_USER })).name === 'Subscription', 'free access starts tomorrow → paywall today');
}
{
    await freeFor({ from: dayOffset(-3), until: dayOffset(3) });
    const p = await provider({ user: NEW_USER });
    ok(p.value.hasPremiumAccess && p.value.isFreeAccess && p.value.freeAccessOnly && p.value.freeAccessUntil === dayOffset(3)
        && !p.value.isProUser, 'free access on: every feature open, shown as free (not as a subscriber), with its end date');
    await FreeAccess.applyRemoteConfig({});
    await settle();
    ok(!p.value.hasPremiumAccess && !p.value.isFreeAccess, 'switched off while the app is open → access follows');
    p.unmount();
}
{
    await freeFor({ from: dayOffset(-3), until: dayOffset(3) });
    const p = await provider({ user: NEW_USER, subscribed: true });
    ok(p.value.hasPremiumAccess && p.value.isProUser && !p.value.freeAccessOnly, 'subscriber during free access → still shown as a subscriber');
    p.unmount();
    const g = await provider({ user: OLD_USER });
    ok(g.value.hasPremiumAccess && !g.value.freeAccessOnly, 'grandfathered user during free access → shown as before');
    g.unmount();
}
{
    FreeAccess._reset(); asyncStore.clear();
    asyncStore.set(FREE_ACCESS_KEY, JSON.stringify({ from: dayOffset(-1), until: null }));
    const p = await provider({ user: NEW_USER });
    ok(p.value.hasPremiumAccess && p.value.freeAccessOnly && p.value.freeAccessUntil === null,
        'window saved on an earlier launch → screens show free access straight away');
    p.unmount();
    FreeAccess._reset(); asyncStore.clear();
}
{
    const ast = parse('screens/SubscriptionScreen.js');
    let skips = false;
    let plansForFree = false;
    traverse(ast, {
        CallExpression(p) {
            const c = p.node.callee;
            if (c.type === 'MemberExpression' && c.property.name === 'replace' && p.node.arguments[0]?.value === 'FinalSetup'
                && p.findParent((q) => q.isIfStatement() && testUses(q.node.test, 'skipPaywall'))) skips = true;
        },
        IfStatement(p) {
            if (strings(p.node.consequent).includes('AJR Premium Active') && testUses(p.node.test, 'freeAccessOnly')) plansForFree = true;
        },
    });
    const source = readFileSync(src('screens/SubscriptionScreen.js'), 'utf8');
    ok(skips && /skipPaywall\s*=\s*isFreeAccess\s*&&\s*!fromSettings/.test(source),
        'Premium screen during free access: onboarding goes straight on to the final step (no paywall)');
    ok(plansForFree, 'Premium screen from Profile during free access: plans still shown, so people can subscribe before it ends');
    const update = readFileSync(src('update-screens/UpdateService.js'), 'utf8');
    const hijri = readFileSync(src('services/hijriCorrection.js'), 'utf8');
    ok(/FreeAccess\.applyRemoteConfig\(remoteConfig\)/.test(update) && /FreeAccess\.applyRemoteConfig\(config\)/.test(hijri),
        'the switch is read with the startup config download and with the hourly re-check');
}

print(failures ? `\n${failures} of ${checks} premium access check(s) FAILED\n` : `\nAll ${checks} premium access checks passed\n`);
process.exit(failures ? 1 : 0);
