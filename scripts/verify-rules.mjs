#!/usr/bin/env node
/**
 * Firestore security rule checks for push tokens:  npm run verify:rules
 *
 * Loads the real firestore.rules into the local Firestore emulator and checks
 * that users/{uid}/private/push (where each phone's push token is stored) can
 * only be read or changed by its owner.
 *
 * Needs the Firebase CLI (`npm i -g firebase-tools`) and Java 21+. Nothing
 * touches the live database: the emulator runs a throwaway "demo-" project.
 */

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const PROJECT = 'demo-ajr-rules-test';
const HOST = process.env.FIRESTORE_EMULATOR_HOST;

// ── Not inside the emulator yet: start it and re-run this file inside it ──
if (!HOST) {
    const env = { ...process.env };
    // Prefer a Java 21+ install on macOS if the default java is older
    if (process.platform === 'darwin') {
        const r = spawnSync('/usr/libexec/java_home', ['-v', '21+'], { encoding: 'utf8' });
        const home = r.status === 0 ? r.stdout.trim() : '';
        if (home && existsSync(home)) {
            env.JAVA_HOME = home;
            env.PATH = `${home}/bin:${env.PATH}`;
        }
    }
    const self = fileURLToPath(import.meta.url);
    const run = spawnSync('firebase', [
        'emulators:exec', '--only', 'firestore', '--project', PROJECT,
        `node "${self}"`,
    ], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', env, shell: process.platform === 'win32' });

    if (run.error?.code === 'ENOENT') {
        console.error('✗ Firebase CLI not found. Install it with: npm i -g firebase-tools');
        process.exit(1);
    }
    // Show only this script's output, not the emulator's start-up chatter
    const out = run.stdout || '';
    const start = out.indexOf('RULES-TEST-START');
    const end = out.indexOf('RULES-TEST-END');
    if (start === -1) {
        console.error(out + (run.stderr || ''));
        console.error('✗ Could not start the Firestore emulator (it needs Java 21 or newer).');
        process.exit(1);
    }
    process.stdout.write(out.slice(out.indexOf('\n', start) + 1, end === -1 ? undefined : end));
    process.exit(run.status ?? 1);
}

// ── Inside the emulator ─────────────────────────────────────────────────────

console.log('RULES-TEST-START');

const BASE = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER = 'alice';
const OTHER = 'bob';

/** Unsigned ID token the emulator accepts for a signed-in user. */
const tokenFor = (uid) => {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    return `${b64({ alg: 'none', kid: 'fakekid', typ: 'JWT' })}.${b64({
        iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT,
        sub: uid, user_id: uid, iat: now, exp: now + 3600, auth_time: now,
        firebase: { sign_in_provider: 'password', identities: {} },
    })}.`;
};

/** as: uid | null (signed out) | 'admin' (Cloud Functions; bypasses rules) */
const request = async (as, method, path, body) => {
    const headers = { 'Content-Type': 'application/json' };
    if (as === 'admin') headers.Authorization = 'Bearer owner';
    else if (as) headers.Authorization = `Bearer ${tokenFor(as)}`;
    const res = await fetch(`${BASE}/${path}`, { method, headers, body: body && JSON.stringify(body) });
    return res.status;
};
const tokensDoc = (...tokens) => ({ fields: { fcmTokens: { arrayValue: { values: tokens.map((t) => ({ stringValue: t })) } } } });

const resetDb = () => fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });

let failures = 0;
let checks = 0;
const expect = (status, allowed, msg) => {
    checks++;
    const ok = allowed ? status === 200 : status === 403;
    console.log(`${ok ? '✓' : '✗'} ${msg}${ok ? '' : `  (HTTP ${status})`}`);
    if (!ok) failures++;
};

const PUSH = `users/${OWNER}/private/push`;

await resetDb();
await request('admin', 'PATCH', `users/${OWNER}`, { fields: { name: { stringValue: 'Alice' } } });

console.log('\nOwner\n');
expect(await request(OWNER, 'PATCH', PUSH, tokensDoc('alice-phone')), true, 'owner can save their push token');
expect(await request(OWNER, 'GET', PUSH), true, 'owner can read their push tokens');
expect(await request(OWNER, 'PATCH', PUSH, tokensDoc('alice-phone', 'alice-tablet')), true, 'owner can add a second device');

console.log('\nAnother signed-in user\n');
expect(await request(OTHER, 'GET', PUSH), false, 'cannot read someone else\'s push tokens');
expect(await request(OTHER, 'GET', `users/${OWNER}/private`), false, 'cannot list someone else\'s private folder');
expect(await request(OTHER, 'PATCH', PUSH, tokensDoc('bob-phone')), false, 'cannot replace someone else\'s push tokens (would redirect their notifications)');
expect(await request(OTHER, 'DELETE', PUSH), false, 'cannot delete someone else\'s push tokens (would silence their notifications)');
expect(await request(OTHER, 'PATCH', `users/${OWNER}/private/other`, tokensDoc('x')), false, 'cannot create other documents in someone else\'s private folder');
expect(await request(OTHER, 'GET', `users/${OWNER}`), true, 'can still read the public profile used for circle stats (tokens are no longer there)');

console.log('\nDaily records used by the My Ibadah recap\n');
{
    const RINGS = `users/${OWNER}/daily-rings/2026-12-15`;
    const ringsDoc = { fields: { prayers: { booleanValue: true } } };
    expect(await request(OWNER, 'PATCH', RINGS, ringsDoc), true, 'owner can save the rings they ticked today');
    expect(await request(OWNER, 'GET', RINGS), true, 'owner can read their ticked rings');
    expect(await request(OTHER, 'GET', RINGS), false, 'another user cannot read someone else\'s ticked rings');
    expect(await request(OTHER, 'PATCH', RINGS, ringsDoc), false, 'another user cannot change someone else\'s ticked rings');
    expect(await request(OTHER, 'GET', `users/${OWNER}/daily-prayers/2026-12-15`), false, 'another user cannot read someone else\'s prayer log');
}

console.log('\nDaily Ramadan Challenge\n');
{
    const MINE = `ramadanChallenges/1448-05/completions/${OWNER}`;
    const done = { fields: { userId: { stringValue: OWNER } } };
    expect(await request(OWNER, 'PATCH', MINE, done), true, 'a member can mark today\'s challenge done');
    expect(await request(OTHER, 'GET', MINE), true, 'other Circle members can see it (for "3 of 5 completed")');
    expect(await request(OTHER, 'PATCH', MINE, done), false, 'nobody can mark it for someone else');
    expect(await request(OTHER, 'DELETE', MINE), false, 'nobody can undo someone else\'s');
    expect(await request(null, 'GET', MINE), false, 'signed-out visitors cannot see it');
    expect(await request(OWNER, 'DELETE', MINE), true, 'a member can undo their own');
}

console.log('\nSigned out\n');
expect(await request(null, 'GET', PUSH), false, 'signed-out visitor cannot read push tokens');
expect(await request(null, 'PATCH', PUSH, tokensDoc('x')), false, 'signed-out visitor cannot write push tokens');

console.log('\nCloud Functions (admin)\n');
expect(await request('admin', 'GET', PUSH), true, 'server can read tokens to send nudges');

console.log('\nLog-out and account deletion\n');
expect(await request(OWNER, 'DELETE', PUSH), true, 'owner can remove their tokens');
{
    const status = await request(OWNER, 'GET', PUSH);
    checks++;
    console.log(`${status === 404 ? '✓' : '✗'} tokens are gone after removal${status === 404 ? '' : `  (HTTP ${status})`}`);
    if (status !== 404) failures++;
}

console.log(failures ? `\n${failures} of ${checks} rule check(s) FAILED\n` : `\nAll ${checks} security rule checks passed\n`);
console.log('RULES-TEST-END');
process.exit(failures ? 1 : 0);
