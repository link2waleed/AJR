#!/usr/bin/env node
/**
 * Quran audio player checks:  npm run verify:quran-audio
 *
 * Runs the real src/hooks/useAudioPlayer.js (the player behind every Surah
 * screen) against a fake audio engine that can do what iOS / Android do:
 * finish an ayah, pause audio for a call or when leaving the app, and throw
 * players away while the app is in the background.
 *
 * AJR_AUDIO_HOOK=<path> runs the same checks against another copy of the
 * hook (used to show the checks fail on the code before the fix).
 */

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderHook } from './ui-harness/fake-react.mjs';
import { audio, alerts, playingSounds, resetAudio, setAppState } from './ui-harness/stubs.mjs';

const hookPath = process.env.AJR_AUDIO_HOOK
    ? resolve(process.env.AJR_AUDIO_HOOK)
    : new URL('../src/hooks/useAudioPlayer.js', import.meta.url).pathname;
const { useAudioPlayer } = await import(pathToFileURL(hookPath).href);

let failures = 0;
let checks = 0;
const print = console.log.bind(console);
// The player's own debug logging is not part of the report
console.log = console.warn = console.error = () => { };
const ok = (cond, msg) => {
    checks++;
    print(`${cond ? '✓' : '✗'} ${msg}`);
    if (!cond) failures++;
};
// An error the player doesn't handle = audio silently stops on the phone
process.on('unhandledRejection', (e) => ok(false, `player error not handled (audio would stop): ${e?.message}`));
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };

const SURAH = [1, 2, 3, 4].map((n) => ({ numberInSurah: n, audio: `https://cdn/ayah/${n}.mp3` }));
const url = (n) => SURAH[n - 1].audio;
const audible = () => playingSounds().map((s) => s.uri);
const latest = (n) => [...audio.sounds].reverse().find((s) => s.uri === url(n));

/** Fresh player for each scenario; `ui` is what the Surah screen renders. */
const setup = () => {
    resetAudio();
    const view = renderHook(() => useAudioPlayer());
    return {
        get ui() { return view.current; },
        unmount: view.unmount,
    };
};

// Each scenario is isolated so one failure (or crash in old code) doesn't hide the rest
const scenario = async (title, fn) => {
    print(`\n${title}\n`);
    try { await fn(); } catch (e) { ok(false, `crashed: ${e?.message}`); }
};

await scenario('Single ayah: play, pause, resume', async () => {
    const p = setup();
    await p.ui.playAudio(url(1), 1); await settle();
    ok(p.ui.isPlaying && p.ui.currentlyPlaying === 1 && audible()[0] === url(1), 'tapping an ayah plays it');
    await p.ui.playAudio(url(1), 1); await settle();
    ok(!p.ui.isPlaying && audible().length === 0, 'tapping it again pauses');
    const created = audio.sounds.length;
    await p.ui.playAudio(url(1), 1); await settle();
    ok(p.ui.isPlaying && audible()[0] === url(1) && audio.sounds.length === created, 'tapping again resumes the same audio (no re-download)');
    latest(1).finish(); await settle();
    ok(!p.ui.isPlaying && p.ui.currentlyPlaying === null, 'when the ayah ends the player shows stopped');
    p.unmount();
});

await scenario('Play whole surah (auto-advance)', async () => {
    const p = setup();
    await p.ui.playSequential(SURAH, 0); await settle();
    ok(p.ui.isSequentialMode && p.ui.currentlyPlaying === 1 && audible()[0] === url(1), 'starts at ayah 1');
    ok(audio.sounds.some((s) => s.uri === url(2)), 'next ayah is preloaded for a gapless start');
    latest(1).finish(); await settle();
    ok(p.ui.currentlyPlaying === 2 && audible().join() === url(2), 'ayah 1 ends → ayah 2 plays');
    latest(2).finish(); await settle();
    latest(3).finish(); await settle();
    ok(p.ui.currentlyPlaying === 4 && audible().join() === url(4), '… → ayah 4 plays');
    latest(4).finish(); await settle();
    ok(!p.ui.isPlaying && p.ui.currentlyPlaying === null && !p.ui.isSequentialMode && audible().length === 0, 'last ayah ends → playback stops cleanly');
    p.unmount();
});

await scenario('Pause and resume during a surah', async () => {
    const p = setup();
    await p.ui.playSequential(SURAH, 0); await settle();
    await p.ui.pauseSequential(); await settle();
    ok(!p.ui.isPlaying && audible().length === 0, 'pause stops the audio');
    await p.ui.resumeSequential(); await settle();
    ok(p.ui.isPlaying && audible().join() === url(1), 'resume continues ayah 1');
    latest(1).finish(); await settle();
    ok(p.ui.currentlyPlaying === 2 && audible().join() === url(2), 'after pause → resume, it still moves on to ayah 2 (reported bug)');
    latest(2).finish(); await settle();
    ok(p.ui.currentlyPlaying === 3 && audible().join() === url(3), '… and keeps going to ayah 3');
    p.unmount();
});

await scenario('Phone pauses the audio (call, Siri, another app, leaving the app)', async () => {
    const p = setup();
    await p.ui.playAudio(url(1), 1); await settle();
    latest(1).osPause(); await settle();
    ok(!p.ui.isPlaying, 'the screen shows "paused" when the phone pauses audio');
    await p.ui.playAudio(url(1), 1); await settle();
    ok(p.ui.isPlaying && audible().join() === url(1), 'one tap resumes it (not a "pause" of silence first)');
    p.unmount();
});

await scenario('Surah paused by the phone, then resumed', async () => {
    const p = setup();
    await p.ui.playSequential(SURAH, 0); await settle();
    latest(1).osPause(); await settle();
    ok(!p.ui.isPlaying, 'the screen shows "paused"');
    await p.ui.resumeSequential(); await settle();
    ok(p.ui.isPlaying && audible().join() === url(1), 'resume plays ayah 1 again');
    latest(1).finish(); await settle();
    ok(p.ui.currentlyPlaying === 2 && audible().join() === url(2), 'and still moves on to ayah 2');
    p.unmount();
});

await scenario('App in the background: phone throws the player away', async () => {
    const p = setup();
    await p.ui.playAudio(url(2), 2); await settle();
    await setAppState('background');
    latest(2).discard();
    const modeCallsBefore = audio.modeCalls.length;
    await setAppState('active'); await settle();
    ok(audio.modeCalls.length > modeCallsBefore, 'coming back re-activates the audio session');
    ok(!p.ui.isPlaying && p.ui.currentlyPlaying === 2, 'the screen shows ayah 2 paused, still selected');
    await p.ui.playAudio(url(2), 2); await settle();
    ok(p.ui.isPlaying && audible().join() === url(2), 'tapping it plays ayah 2 again (reloaded) instead of doing nothing');
    ok(alerts.length === 0, 'no error message shown');
    p.unmount();
});

await scenario('Surah in the background: players thrown away', async () => {
    const p = setup();
    await p.ui.playSequential(SURAH, 0); await settle();
    await p.ui.pauseSequential(); await settle();
    await setAppState('background');
    audio.sounds.forEach((s) => s.discard()); // current and preloaded ayah
    await setAppState('active'); await settle();
    await p.ui.resumeSequential(); await settle();
    ok(p.ui.isPlaying && audible().join() === url(1), 'resume reloads ayah 1 and plays');
    latest(1).finish(); await settle();
    ok(p.ui.currentlyPlaying === 2 && audible().join() === url(2), 'and moves on to ayah 2');
    p.unmount();
});

await scenario('Preloaded next ayah lost while playing', async () => {
    const p = setup();
    await p.ui.playSequential(SURAH, 0); await settle();
    latest(2).discard(); // preloaded copy discarded by the OS
    latest(1).finish(); await settle();
    ok(p.ui.currentlyPlaying === 2 && audible().join() === url(2), 'ayah 2 is reloaded and plays');
    p.unmount();
});

await scenario('Keeps playing in the background (like other audio apps)', async () => {
    const p = setup();
    await p.ui.playAudio(url(1), 1); await settle();
    const mode = audio.modeCalls.at(-1) || {};
    ok(mode.staysActiveInBackground === true, 'background audio is enabled');
    ok(mode.playsInSilentModeIOS === true, 'plays with the iPhone silent switch on');
    p.unmount();
});

await scenario('Never two ayahs at once', async () => {
    const p = setup();
    audio.loadDelayMs = 5;
    await Promise.all([p.ui.playAudio(url(1), 1), p.ui.playAudio(url(3), 3, { forceLoad: true })]);
    await settle(); await new Promise((r) => setTimeout(r, 20)); await settle();
    ok(audible().length <= 1, 'quick taps on two ayahs never play both together');
    await p.ui.playAudio(url(4), 4); await settle(); await new Promise((r) => setTimeout(r, 20)); await settle();
    ok(audible().join() === url(4) && p.ui.currentlyPlaying === 4, 'tapping another ayah switches to it');
    p.unmount();
});

await scenario('Stop, errors and leaving the screen', async () => {
    let p = setup();
    await p.ui.playSequential(SURAH, 0); await settle();
    await p.ui.stopSequential(); await settle();
    ok(audible().length === 0 && !p.ui.isPlaying && p.ui.currentlyPlaying === null && !p.ui.isSequentialMode, 'stop silences everything and resets the player');
    p.unmount();

    p = setup();
    audio.failUrls.add(url(1));
    await p.ui.playAudio(url(1), 1); await settle();
    ok(alerts.length === 1 && !p.ui.isLoading && !p.ui.isPlaying, 'no internet → clear message, not stuck on loading');
    audio.failUrls.clear();
    await p.ui.playAudio(url(1), 1); await settle();
    ok(p.ui.isPlaying, '… and it plays once the connection is back');
    p.unmount();

    p = setup();
    await p.ui.playSequential(SURAH, 0); await settle();
    await p.ui.cleanup(); p.unmount(); await settle();
    ok(audio.sounds.every((s) => !s.loaded), 'leaving the Surah screen releases every player (no audio left running)');
});

await scenario('Surah screen (source checks)', async () => {
    const { readFileSync } = await import('node:fs');
    const screenPath = process.env.AJR_SURAH_SCREEN
        ? resolve(process.env.AJR_SURAH_SCREEN)
        : new URL('../src/screens/MyHub/SurahDetailScreen.js', import.meta.url).pathname;
    const src = readFileSync(screenPath, 'utf8');
    const readingPlay = /playSequential\(([^,)]+)/g;
    const queued = [...src.matchAll(readingPlay)].map((m) => m[1].trim());
    ok(!queued.some((q) => /slice\(/.test(q)) && !/ayahsToPlay = surahDetails\.ayahs\.slice/.test(src),
        'Reading tab "Play Audio" queues the whole surah, not only the ~10 ayahs drawn so far (stopped after ~2 min)');
    ok(/activateKeepAwakeAsync/.test(src), 'screen stays on while recitation plays');
    const footerAt = src.indexOf('ListFooterComponent');
    const footer = src.slice(footerAt, src.indexOf('contentContainerStyle', footerAt));
    ok(/onPress=\{goToNext\}/.test(footer), 'Translation tab ends with a Next Surah button');
    const modal = src.slice(src.indexOf('{/* Reflection Modal */}'));
    ok(/<ScrollView/.test(modal.slice(0, modal.indexOf('</Modal>'))) && /KeyboardAvoidingView/.test(modal),
        'reflection box scrolls above the keyboard so Save can be reached');
    ok(!/Select a Theme|themeChip/.test(src), 'reflection has no theme chips');
    ok(/goToNextFromReflection/.test(modal), 'reflection box offers Next Surah');
});

print(failures ? `\n${failures} of ${checks} Quran audio check(s) FAILED\n` : `\nAll ${checks} Quran audio checks passed\n`);
process.exit(failures ? 1 : 0);
