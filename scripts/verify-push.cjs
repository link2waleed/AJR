#!/usr/bin/env node
/**
 * Push notification (circle nudge / join request) checks:  npm run verify:push
 *
 * Loads the real functions/index.js with in-memory fakes for Firebase Admin
 * and Cloud Functions, triggers a nudge and a join request, and checks who
 * receives them, on which channel, and how dead / legacy tokens are handled.
 * No network, no Firebase project needed.
 */
const Module = require('module');
const path = require('path');
const handlers = {};
const ARRAY_REMOVE = Symbol('rm'), ARRAY_UNION = Symbol('un'), DELETE = Symbol('del');
// paths → data
const store = {
  'users/alice': { name: 'Alice', fcmToken: 'tok-alice-old' },                 // legacy root token (old build)
  'users/alice/private/push': { fcmTokens: ['tok-alice-phone', 'tok-alice-ipad'] },
  'users/bob': { name: 'Bob', fcmToken: 'tok-bob-dead' },                      // legacy, dead
  'users/carol': { name: 'Carol' }, 'users/carol/private/push': { fcmTokens: ['tok-carol-ios'] },
  'users/dave': {}, 'users/dave/private/push': { fcmTokens: ['tok-dave'] },
  'users/sender': {}, 'users/sender/private/push': { fcmTokens: ['tok-sender'] },
  'users/owner': {}, 'users/owner/private/push': { fcmTokens: ['tok-owner'] },
  'circles/c1': { isAnonymous: false, createdBy: 'owner', name: 'Quran Circle' },
};
const members = [
  { circleId: 'c1', userId: 'alice', status: 'approved' }, { circleId: 'c1', userId: 'bob', status: 'approved' },
  { circleId: 'c1', userId: 'carol', status: 'approved' }, { circleId: 'c1', userId: 'dave', status: 'pending' },
  { circleId: 'c1', userId: 'sender', status: 'approved' },
];
const apply = (d, u) => { for (const [k, v] of Object.entries(u)) {
  if (v === DELETE) delete d[k];
  else if (v && v[ARRAY_REMOVE]) d[k] = (d[k] || []).filter((t) => !v[ARRAY_REMOVE].includes(t));
  else if (v && v[ARRAY_UNION]) d[k] = [...new Set([...(d[k] || []), ...v[ARRAY_UNION]])];
  else d[k] = v; } };
const doc = (p) => ({
  get: async () => ({ exists: !!store[p], id: p.split('/').pop(), data: () => store[p] }),
  set: async (u, opts) => { if (!opts?.merge || !store[p]) store[p] = store[p] && opts?.merge ? store[p] : {}; apply(store[p], u); },
  update: async (u) => { if (!store[p]) throw new Error('NOT_FOUND ' + p); apply(store[p], u); },
  collection: (c) => col(`${p}/${c}`),
});
const col = (p) => ({
  doc: (id) => doc(`${p}/${id}`),
  where: (f, op, v) => ({ get: async () => ({ docs: members.filter((m) => m.circleId === v).map((m) => ({ data: () => m })) }) }),
});
const firestore = () => ({ collection: (c) => col(c) });
firestore.FieldValue = { arrayRemove: (...t) => ({ [ARRAY_REMOVE]: t }), arrayUnion: (...t) => ({ [ARRAY_UNION]: t }), delete: () => DELETE, serverTimestamp: () => 'ts' };
firestore.FieldPath = { documentId: () => '__id__' };
const sent = [];
const admin = { initializeApp() {}, firestore, messaging: () => ({ send: async (m) => {
  sent.push(m);
  if (m.token === 'tok-bob-dead') throw Object.assign(new Error('NotRegistered'), { errorInfo: { code: 'messaging/registration-token-not-registered' } });
  if (m.token === 'tok-carol-ios') throw Object.assign(new Error('Invalid APNs credential.'), { errorInfo: { code: 'messaging/third-party-auth-error' } });
  for (const v of Object.values(m.data || {})) if (typeof v !== 'string') throw new Error('data must be strings');
  return 'ok'; } }) };
const orig = Module._load;
Module._load = function (r, p, ...rest) {
  if (r === 'firebase-admin') return admin;
  if (r === 'firebase-functions/v2/firestore') return { onDocumentCreated: (pat, h) => (handlers[pat] = h) };
  if (r === 'firebase-functions/v2') return { setGlobalOptions() {} };
  if (r === 'firebase-functions/v2/https') return { onRequest: (o, h) => h };
  if (r === 'firebase-functions/params') return { defineSecret: () => ({ value: () => 'x' }) };
  return orig.call(this, r, p, ...rest);
};
const logs = []; const oe = console.error, ol = console.log;
console.error = (...a) => logs.push(a.join(' ')); console.log = (...a) => logs.push(a.join(' '));
require(path.resolve(process.argv[2] || path.join(__dirname, '..', 'functions', 'index.js')));
(async () => {
  await handlers['circles/{circleId}/nudges/{nudgeId}']({ params: { circleId: 'c1' }, data: { data: () => ({ message: 'Keep going!', senderId: 'sender', senderName: 'Sara' }) } });
  const nudgeTokens = sent.map((m) => m.token).sort(); sent.length = 0;
  await handlers['circleMembers/{docId}']({ data: { data: () => ({ status: 'pending', circleId: 'c1', requesterName: 'Dave' }) } });
  console.error = oe; console.log = ol;
  let fails = 0; const ok = (c, m) => { console.log((c ? '✓ ' : '✗ ') + m); if (!c) fails++; };
  ok(JSON.stringify(nudgeTokens) === JSON.stringify(['tok-alice-ipad', 'tok-alice-old', 'tok-alice-phone', 'tok-bob-dead', 'tok-carol-ios']), `nudge reaches every device of approved members only (${nudgeTokens.join(', ')})`);
  ok(!('fcmToken' in store['users/alice']) && store['users/alice'].name === 'Alice', 'legacy token deleted from public root doc (other fields kept)');
  ok(store['users/alice/private/push'].fcmTokens.includes('tok-alice-old'), 'legacy token moved into private doc');
  ok(!('fcmToken' in store['users/bob']) && !(store['users/bob/private/push']?.fcmTokens || []).includes('tok-bob-dead'), 'dead legacy token removed everywhere');
  ok(JSON.stringify(store['users/carol/private/push'].fcmTokens) === '["tok-carol-ios"]', 'token kept on APNs credential error');
  ok(logs.some((l) => l.includes('Push sent: 3, failed: 2, dead tokens removed: 1')), 'summary: 3 sent, 2 failed, 1 removed');
  ok(sent.length === 1 && sent[0].token === 'tok-owner' && sent[0].android.notification.channelId === 'ajr_alerts_v6', 'join request reaches creator (private token, channel v6)');
  console.log(fails ? `\n${fails} push check(s) FAILED\n` : '\nAll 7 push checks passed\n');
  process.exit(fails ? 1 : 0);
})();
