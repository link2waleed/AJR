import { useState, useRef, useEffect } from 'react';
import { Audio } from 'expo-av';
import { Alert, AppState } from 'react-native';

/**
 * Quran ayah audio player (single and sequential/continuous playback).
 *
 * Robust against what the OS does while the app is in the background:
 *  - Playback state (isPlaying) follows the real player status, so if iOS /
 *    Android pauses audio (leaving the app, a call, Siri, another app), the
 *    UI shows "paused" and the next tap resumes instead of "pausing" silence.
 *  - On returning to the app the audio session is re-activated and sounds
 *    the OS discarded are detected; resuming or advancing then reloads the
 *    ayah instead of failing silently.
 *  - Pause → resume keeps auto-advance to the next ayah working (each sound's
 *    status events are matched by sound identity, not by a load token that
 *    pausing used to invalidate).
 */

const AUDIO_MODE = {
    playsInSilentModeIOS: true,
    staysActiveInBackground: true,
    shouldDuckAndroid: true,
};

export const useAudioPlayer = () => {
    const [, setSound] = useState(null);
    const [currentlyPlaying, setCurrentlyPlayingState] = useState(null);
    const [isPlaying, setIsPlayingState] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [loadingAyah, setLoadingAyah] = useState(null);
    const [isSequentialMode, setIsSequentialModeState] = useState(false);

    // Refs mirror state so async callbacks never read stale values
    const soundRef = useRef(null);
    const currentUrlRef = useRef(null);
    const currentlyPlayingRef = useRef(null);
    const isPlayingRef = useRef(false);
    const isSequentialModeRef = useRef(false);
    const playlistRef = useRef([]);
    const currentIndexRef = useRef(0);
    const isLoadingRef = useRef(false);
    const loadTokenRef = useRef(0); // bumped to cancel an in-flight load
    const nextSoundRef = useRef(null);
    const nextAudioUrlRef = useRef(null);
    const mountedRef = useRef(true);

    const setPlaying = (value) => {
        isPlayingRef.current = value;
        if (mountedRef.current) setIsPlayingState(value);
    };
    const setCurrentlyPlaying = (value) => {
        currentlyPlayingRef.current = value;
        if (mountedRef.current) setCurrentlyPlayingState(value);
    };
    const setSequentialMode = (value) => {
        isSequentialModeRef.current = value;
        if (mountedRef.current) setIsSequentialModeState(value);
    };
    const setLoading = (value, ayah = null) => {
        isLoadingRef.current = value;
        if (mountedRef.current) {
            setIsLoading(value);
            setLoadingAyah(value ? ayah : null);
        }
    };

    const ensureAudioMode = () => Audio.setAudioModeAsync(AUDIO_MODE).catch((err) => console.log('Failed to set audio mode:', err));

    const discardPreload = () => {
        const preloaded = nextSoundRef.current;
        nextSoundRef.current = null;
        nextAudioUrlRef.current = null;
        if (preloaded) preloaded.unloadAsync().catch(() => { });
    };

    const detachCurrent = ({ unload = true } = {}) => {
        const current = soundRef.current;
        soundRef.current = null;
        if (mountedRef.current) setSound(null);
        if (current) {
            current.setOnPlaybackStatusUpdate(null);
            if (unload) current.unloadAsync().catch(() => { });
            else current.pauseAsync().catch(() => { });
        }
        return current;
    };

    const triggerPreload = (indexToPreload) => {
        if (!isSequentialModeRef.current || indexToPreload >= playlistRef.current.length) return;
        const nextUrl = playlistRef.current[indexToPreload]?.audio;
        if (!nextUrl || nextAudioUrlRef.current === nextUrl) return; // already preloaded / preloading

        discardPreload();
        nextAudioUrlRef.current = nextUrl;
        Audio.Sound.createAsync({ uri: nextUrl }, { shouldPlay: false })
            .then((result) => {
                if (nextAudioUrlRef.current === nextUrl && !nextSoundRef.current) {
                    nextSoundRef.current = result.sound;
                } else {
                    result.sound.unloadAsync().catch(() => { });
                }
            })
            .catch((e) => {
                console.log('Preload error:', e);
                if (nextAudioUrlRef.current === nextUrl) nextAudioUrlRef.current = null;
            });
    };

    const resetPlaylist = () => {
        setSequentialMode(false);
        playlistRef.current = [];
        currentIndexRef.current = 0;
        discardPreload();
    };

    const attachListener = (targetSound) => {
        targetSound.setOnPlaybackStatusUpdate((status) => {
            // Only the active sound drives the player
            if (soundRef.current !== targetSound) return;

            if (!status.isLoaded) {
                if (status.error) {
                    console.log('Audio playback error:', status.error);
                    setPlaying(false);
                }
                return;
            }
            if (status.didJustFinish) {
                advanceAfterFinish();
                return;
            }
            // Follow the real player state (OS interruptions, background, etc.)
            if (status.isPlaying) {
                if (!isPlayingRef.current) setPlaying(true);
            } else if (!status.isBuffering && isPlayingRef.current) {
                setPlaying(false);
            }
        });
    };

    /** Load `url` fresh and start playing it as ayah `ayahNumber`. */
    const loadAndPlay = async (url, ayahNumber) => {
        if (!url) {
            Alert.alert('Error', 'Audio not available for this Ayah.');
            return;
        }
        const token = ++loadTokenRef.current;
        setLoading(true, ayahNumber);
        const previous = detachCurrent({ unload: false });

        try {
            await ensureAudioMode();
            const { sound: newSound } = await Audio.Sound.createAsync({ uri: url }, { shouldPlay: false });

            if (token !== loadTokenRef.current) {
                // Cancelled (stop/pause/another ayah) while loading
                newSound.unloadAsync().catch(() => { });
                if (previous) previous.unloadAsync().catch(() => { });
                return;
            }
            if (previous) previous.unloadAsync().catch(() => { });

            soundRef.current = newSound;
            currentUrlRef.current = url;
            if (mountedRef.current) setSound(newSound);
            setCurrentlyPlaying(ayahNumber);
            attachListener(newSound);

            await newSound.playAsync();
            if (token !== loadTokenRef.current) return;
            setPlaying(true);
            setLoading(false);

            if (isSequentialModeRef.current) triggerPreload(currentIndexRef.current + 1);
        } catch (error) {
            console.error('Error playing audio:', error);
            if (previous) previous.unloadAsync().catch(() => { });
            if (token === loadTokenRef.current) {
                setLoading(false);
                setPlaying(false);
                Alert.alert('Error', 'Failed to play audio. Please check your connection and try again.');
            }
        }
    };

    /** Move to the next ayah when the current one finishes. */
    const advanceAfterFinish = async () => {
        if (!isSequentialModeRef.current || playlistRef.current.length === 0) {
            setPlaying(false);
            setCurrentlyPlaying(null);
            return;
        }
        const nextIndex = currentIndexRef.current + 1;
        if (nextIndex >= playlistRef.current.length) {
            // Playlist finished
            detachCurrent();
            setPlaying(false);
            setCurrentlyPlaying(null);
            resetPlaylist();
            return;
        }

        currentIndexRef.current = nextIndex;
        const next = playlistRef.current[nextIndex];

        if (nextSoundRef.current && nextAudioUrlRef.current === next.audio) {
            // Gapless hand-off to the preloaded sound
            const preloaded = nextSoundRef.current;
            nextSoundRef.current = null;
            nextAudioUrlRef.current = null;
            const old = soundRef.current;
            if (old) old.setOnPlaybackStatusUpdate(null);

            soundRef.current = preloaded;
            currentUrlRef.current = next.audio;
            if (mountedRef.current) setSound(preloaded);
            setCurrentlyPlaying(next.numberInSurah);
            attachListener(preloaded);
            try {
                await preloaded.playAsync();
                setPlaying(true);
                if (old) old.unloadAsync().catch(() => { });
                triggerPreload(nextIndex + 1);
                return;
            } catch (e) {
                // Preloaded sound no longer usable (e.g. discarded in background): reload it
                console.log('Preloaded ayah failed, reloading:', e?.message);
                if (old) old.unloadAsync().catch(() => { });
            }
        }
        await loadAndPlay(next.audio, next.numberInSurah);
    };

    /** Resume the current ayah, reloading it if the OS discarded the player. */
    const resumeCurrent = async (targetUrl, targetAyah) => {
        const sound = soundRef.current;
        // The caller knows which ayah should play (playlist item / tapped ayah);
        // the refs may still describe an earlier ayah if a load was cancelled.
        const url = targetUrl || currentUrlRef.current;
        const ayah = targetAyah ?? currentlyPlayingRef.current;
        if (sound && currentUrlRef.current && url && currentUrlRef.current !== url) {
            await loadAndPlay(url, ayah);
            return;
        }
        if (sound) {
            const status = await sound.getStatusAsync().catch(() => null);
            if (status?.isLoaded) {
                try {
                    await ensureAudioMode();
                    await sound.playAsync();
                    setPlaying(true);
                    return;
                } catch (e) {
                    console.log('Resume failed, reloading ayah:', e?.message);
                }
            }
        }
        await loadAndPlay(url, ayah);
    };

    // Re-activate audio and re-check players when the app comes back
    useEffect(() => {
        mountedRef.current = true;
        ensureAudioMode();

        const subscription = AppState.addEventListener('change', async (state) => {
            if (state !== 'active') return;
            await ensureAudioMode();

            const sound = soundRef.current;
            if (sound) {
                const status = await sound.getStatusAsync().catch(() => null);
                if (!status?.isLoaded) {
                    // Player was discarded: keep the ayah selected so a tap reloads it
                    soundRef.current = null;
                    sound.setOnPlaybackStatusUpdate(null);
                    setPlaying(false);
                } else if (status.isPlaying !== isPlayingRef.current) {
                    setPlaying(status.isPlaying);
                }
            }
            const preloaded = nextSoundRef.current;
            if (preloaded) {
                const status = await preloaded.getStatusAsync().catch(() => null);
                if (!status?.isLoaded) {
                    discardPreload();
                    triggerPreload(currentIndexRef.current + 1);
                }
            }
        });

        return () => {
            mountedRef.current = false;
            subscription?.remove?.();
        };
    }, []);

    /**
     * Play an ayah. Tapping the ayah that is already selected toggles
     * pause / resume.
     */
    const playAudio = async (audioUrl, ayahNumber, options = {}) => {
        const { forceLoad = false } = options;
        if (isLoadingRef.current && !forceLoad) {
            console.log('Audio already loading, ignoring tap');
            return;
        }
        if (!forceLoad && currentlyPlayingRef.current === ayahNumber) {
            if (isPlayingRef.current && soundRef.current) {
                setPlaying(false);
                await soundRef.current.pauseAsync().catch(() => { });
                return;
            }
            await resumeCurrent(audioUrl, ayahNumber);
            return;
        }
        await loadAndPlay(audioUrl, ayahNumber);
    };

    const playSequential = async (ayahs, startIndex = 0) => {
        if (!ayahs || ayahs.length === 0) return;
        discardPreload();
        playlistRef.current = ayahs;
        currentIndexRef.current = startIndex;
        setSequentialMode(true);
        const first = ayahs[startIndex];
        await loadAndPlay(first.audio, first.numberInSurah);
    };

    const pauseSequential = async () => {
        if (isLoadingRef.current) {
            // Cancel a load in progress; resume will load it again
            loadTokenRef.current += 1;
            setLoading(false);
        }
        setPlaying(false);
        if (soundRef.current) {
            await soundRef.current.pauseAsync().catch(() => { });
        }
    };

    const resumeSequential = async () => {
        if (!isSequentialModeRef.current) return;
        const item = playlistRef.current[currentIndexRef.current];
        await resumeCurrent(item?.audio, item?.numberInSurah);
    };

    const stopSequential = async () => {
        loadTokenRef.current += 1;
        setLoading(false);
        setPlaying(false);
        setCurrentlyPlaying(null);
        currentUrlRef.current = null;
        resetPlaylist();
        const current = soundRef.current;
        soundRef.current = null;
        if (mountedRef.current) setSound(null);
        if (current) {
            current.setOnPlaybackStatusUpdate(null);
            await current.unloadAsync().catch((error) => console.log('Error unloading sound:', error));
        }
    };

    /** Release all players (screen unmount). */
    const cleanup = async () => {
        loadTokenRef.current += 1;
        isLoadingRef.current = false;
        isSequentialModeRef.current = false;
        playlistRef.current = [];
        const toUnload = [];
        if (soundRef.current) {
            const current = soundRef.current;
            soundRef.current = null;
            current.setOnPlaybackStatusUpdate(null);
            toUnload.push(current.unloadAsync().catch(() => { }));
        }
        if (nextSoundRef.current) {
            toUnload.push(nextSoundRef.current.unloadAsync().catch(() => { }));
            nextSoundRef.current = null;
        }
        nextAudioUrlRef.current = null;
        await Promise.all(toUnload);
    };

    return {
        playAudio,
        playSequential,
        pauseSequential,
        resumeSequential,
        stopSequential,
        currentlyPlaying,
        isPlaying,
        isLoading,
        loadingAyah,
        isSequentialMode,
        cleanup,
    };
};
