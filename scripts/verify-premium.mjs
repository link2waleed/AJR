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
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { renderHook } from './ui-harness/fake-react.mjs';
import { setAuthUser, authState, revenueCat, firebaseUser } from './ui-harness/stubs.mjs';

const src = (p) => new URL(`../src/${p}`, import.meta.url);
const { isGrandfatheredUser, GRANDFATHER_CUTOFF } = await import(src('services/subscriptionAccess.js').href);
const { SubscriptionProvider } = await import(src('context/SubscriptionContext.js').href);
const { resolveAccessRoute } = await import(src('services/startupRoute.js').href);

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
            if (shown.some((s) => texts.includes(s))) found.push({ test: p.node.test, line: p.node.loc.start.line });
        },
    });
    return found;
};
const testUses = (test, name) => test.type === 'Identifier' ? test.name === name : names({ type: 'File', program: { type: 'Program', body: [{ type: 'ExpressionStatement', expression: test }] } }).has(name);

{
    const ast = parse('screens/ProfileScreen.js');
    const conds = conditionsShowing(ast, ['Upgrade', 'Active', 'Subscribe to access AJR', 'Active — Full access to AJR']);
    ok(conds.length >= 2 && conds.every((c) => testUses(c.test, 'hasPremiumAccess') && !testUses(c.test, 'isProUser')),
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
                    if (!testUses(c.test, 'hasPremiumAccess')) offenders.push(`${rel}:${c.line}`);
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

print(failures ? `\n${failures} of ${checks} premium access check(s) FAILED\n` : `\nAll ${checks} premium access checks passed\n`);
process.exit(failures ? 1 : 0);
