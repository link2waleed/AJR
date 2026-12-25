#!/usr/bin/env node
/**
 * Circle nudges and the Ramadan challenge button on a slow connection:
 *   npm run verify:circle-actions
 *
 * Runs the real hooks with a server that confirms late, never, or rejects.
 */
import { readFileSync } from 'node:fs';
import { renderHook } from './ui-harness/fake-react.mjs';
import { alerts, FirebaseService } from './ui-harness/stubs.mjs';

const src = (p) => new URL(`../src/${p}`, import.meta.url);
const { useNudgeSender } = await import(src('hooks/useNudgeSender.js').href);
const { useRamadanCompletion, DOUBLE_TAP_MS } = await import(src('hooks/useRamadanCompletion.js').href);

let failures = 0;
let checks = 0;
const ok = (cond, msg) => { checks++; console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };
console.error = () => { };
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
let clock = 1e12;
Date.now = () => clock;

// The server: each write waits here until the test confirms or rejects it
const writes = [];
const write = (args) => new Promise((resolve, reject) => { writes.push({ args, resolve, reject }); });
FirebaseService.sendCircleNudge = (...a) => write(a);
FirebaseService.setRamadanChallengeDone = (...a) => write(a);
FirebaseService.listenToRamadanChallenge = () => () => { };

console.log('\nNudges\n');
{
    const v = renderHook(() => useNudgeSender('c1'));
    v.current.open(); await settle();
    ok(v.current.visible, '"+ Nudge" opens the pop-up');
    const { send } = v.current;
    send('Keep going', 'Leila'); send('Keep going', 'Leila'); await settle();
    ok(!v.current.visible, 'tapping a message closes the pop-up without waiting for the server');
    ok(writes.length === 1 && writes[0].args.join() === 'c1,Keep going,Leila', 'an accidental double tap sends it once');
    v.current.open(); await settle();
    v.current.send('Streak', 'Leila'); await settle();
    ok(writes.length === 2 && !v.current.visible, 'another nudge can be sent while the first is still unconfirmed');
    writes[0].resolve(); await settle();
    ok(alerts.length === 0, 'no error while waiting or once confirmed');
    writes[1].reject(new Error('permission-denied')); await settle();
    ok(alerts.length === 1, 'a rejected nudge shows an error');
    v.unmount();
}

console.log('\nRamadan challenge button\n');
{
    writes.length = 0; alerts.length = 0;
    const v = renderHook(() => useRamadanCompletion('1448-05', ['me', 'b'], 'me'));
    v.current.toggle(); await settle();
    ok(v.current.isDone && writes[0].args.join() === '1448-05,true', 'marked done at once, before the server confirms');
    v.current.toggle(); await settle();
    ok(v.current.isDone && writes.length === 1, 'an accidental double tap does not undo it');
    clock += DOUBLE_TAP_MS + 1;
    v.current.toggle(); await settle();
    ok(!v.current.isDone && writes[1]?.args.join() === '1448-05,false', 'can be undone while the first save is still unconfirmed');
    writes[0].reject(new Error('x')); await settle();
    ok(!v.current.isDone, 'an older failed save does not overwrite the latest choice');
    clock += DOUBLE_TAP_MS + 1;
    v.current.toggle(); await settle();
    alerts.length = 0;
    writes[2].reject(new Error('x')); await settle();
    ok(!v.current.isDone && alerts.length === 1, 'a rejected change is undone and shows an error');
    v.unmount();
}

console.log('\nScreens\n');
{
    const screen = readFileSync(src('screens/MyCircle/CircleDetailScreen.js'), 'utf8');
    const card = readFileSync(src('components/seasonal/RamadanChallengeCard.js'), 'utf8');
    ok(screen.includes('useNudgeSender(circleId)') && !/sendingNudge|sendCircleNudge/.test(screen), 'Circle page: messages are never disabled while sending');
    ok(card.includes('useRamadanCompletion(') && !/saving|ActivityIndicator/.test(card), 'Ramadan card: no spinner or disabled button while saving');
}

console.log(failures ? `\n${failures} of ${checks} circle action check(s) FAILED\n` : `\nAll ${checks} circle action checks passed\n`);
process.exit(failures ? 1 : 0);
