import { useState, useRef, useEffect } from 'react';
import { Audio } from 'expo-av';
import { Alert } from 'react-native';

export const useAudioPlayer = () => {
    const [sound, setSound] = useState(null);
    const soundRef = useRef(null); // Ref to hold the current sound object
    const [currentlyPlaying, setCurrentlyPlaying] = useState(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [loadingAyah, setLoadingAyah] = useState(null);
    const [isSequentialMode, setIsSequentialMode] = useState(false);
    const isSequentialModeRef = useRef(false);
    const playlistRef = useRef([]);
    const currentIndexRef = useRef(0);
    const isLoadingRef = useRef(false);
    const playbackTokenRef = useRef(0);
    const nextSoundRef = useRef(null);
    const nextAudioUrlRef = useRef(null);

    useEffect(() => {
        // Initialize audio mode once when hook is mounted
        Audio.setAudioModeAsync({
            playsInSilentModeIOS: true,
            staysActiveInBackground: true,
            shouldDuckAndroid: true,
        }).catch(err => console.log('Failed to set audio mode:', err));
    }, []);

    const triggerPreload = (indexToPreload) => {
        if (!isSequentialModeRef.current || !playlistRef.current || indexToPreload >= playlistRef.current.length) return;
        const nextUrl = playlistRef.current[indexToPreload].audio;
        if (nextAudioUrlRef.current === nextUrl) return; // Already preloaded or preloading

        // Clear existing preload if mismatched
        if (nextSoundRef.current) {
            nextSoundRef.current.unloadAsync().catch(() => { });
            nextSoundRef.current = null;
        }

        nextAudioUrlRef.current = nextUrl;
        console.log('Preloading next ayah audio...');
        Audio.Sound.createAsync({ uri: nextUrl }, { shouldPlay: false })
            .then(result => {
                if (nextAudioUrlRef.current === nextUrl) {
                    nextSoundRef.current = result.sound;
                } else {
                    result.sound.unloadAsync().catch(() => { });
                }
            })
            .catch(e => console.log('Preload error:', e));
    };

    const setupPlaybackListener = (targetSound, token) => {
        targetSound.setOnPlaybackStatusUpdate((status) => {
            if (token !== playbackTokenRef.current) return;

            if (status.didJustFinish) {
                if (isSequentialModeRef.current && playlistRef.current.length > 0) {
                    const currentIndex = currentIndexRef.current;
                    const nextIndex = currentIndex + 1;

                    if (nextIndex < playlistRef.current.length) {
                        currentIndexRef.current = nextIndex;
                        const nextUrl = playlistRef.current[nextIndex].audio;
                        const nextAyahNum = playlistRef.current[nextIndex].numberInSurah;

                        if (nextSoundRef.current && nextAudioUrlRef.current === nextUrl) {
                            console.log('Using preloaded sound for gapless transition');
                            const preloadedSound = nextSoundRef.current;
                            nextSoundRef.current = null;
                            nextAudioUrlRef.current = null;

                            // Stop old sound immediately to prevent overlap
                            let oldSound = null;
                            if (soundRef.current) {
                                oldSound = soundRef.current;
                                oldSound.setOnPlaybackStatusUpdate(null);
                            }

                            // Start preloaded sound INSTANTLY - keeps iOS audio session active!
                            preloadedSound.playAsync();

                            soundRef.current = preloadedSound;
                            setSound(preloadedSound);
                            setCurrentlyPlaying(nextAyahNum);

                            setupPlaybackListener(preloadedSound, token);

                            // Safely unload old sound
                            if (oldSound) {
                                oldSound.unloadAsync().catch(() => { });
                            }

                            // Trigger next preload
                            triggerPreload(nextIndex + 1);
                        } else {
                            // Preload wasn't ready, fallback
                            playAudio(nextUrl, nextAyahNum, { forceLoad: true });
                        }
                    } else {
                        // Playlist finished
                        setIsPlaying(false);
                        setCurrentlyPlaying(null);
                        setIsSequentialMode(false);
                        isSequentialModeRef.current = false;
                        playlistRef.current = [];
                        currentIndexRef.current = 0;
                    }
                } else {
                    setIsPlaying(false);
                    setCurrentlyPlaying(null);
                }
            }
        });
    };

    const playAudio = async (audioUrl, ayahNumber, options = {}) => {
        try {
            const { forceLoad = false } = options;

            if (isLoadingRef.current) {
                console.log('Audio already loading, ignoring click');
                return;
            }

            if (!forceLoad) {
                if (currentlyPlaying === ayahNumber && isPlaying) {
                    if (soundRef.current) await soundRef.current.pauseAsync();
                    setIsPlaying(false);
                    return;
                }
                if (currentlyPlaying === ayahNumber && !isPlaying && soundRef.current) {
                    await soundRef.current.playAsync();
                    setIsPlaying(true);
                    return;
                }
            }

            const playbackToken = ++playbackTokenRef.current;
            isLoadingRef.current = true;
            setIsLoading(true);
            setLoadingAyah(ayahNumber);

            if (!audioUrl) {
                Alert.alert("Error", "Audio not available for this Ayah.");
                isLoadingRef.current = false;
                setIsLoading(false);
                setLoadingAyah(null);
                return;
            }

            let previousSound = null;
            if (soundRef.current) {
                previousSound = soundRef.current;
                previousSound.setOnPlaybackStatusUpdate(null);
                previousSound.pauseAsync().catch(() => { });
                soundRef.current = null;
                setSound(null);
            }

            const soundResult = await Audio.Sound.createAsync(
                { uri: audioUrl },
                { shouldPlay: false }
            );

            if (playbackToken !== playbackTokenRef.current) {
                // Playback was cancelled or another track was selected during load
                soundResult.sound.unloadAsync().catch(() => {});
                return;
            }

            if (previousSound) {
                previousSound.unloadAsync().catch(err => console.log('Error unloading previous sound:', err));
            }

            const { sound: newSound } = soundResult;
            soundRef.current = newSound;
            setSound(newSound);
            setCurrentlyPlaying(ayahNumber);
            setLoadingAyah(null);
            
            // Start playback only after confirming no cancellations
            await newSound.playAsync();
            
            setIsPlaying(true);
            isLoadingRef.current = false;
            setIsLoading(false);

            setupPlaybackListener(newSound, playbackToken);

            // Trigger preload for the next Ayah if sequential
            if (isSequentialModeRef.current) {
                triggerPreload(currentIndexRef.current + 1);
            }

        } catch (error) {
            console.error('Error playing audio:', error);
            isLoadingRef.current = false;
            setIsLoading(false);
            setLoadingAyah(null);
            setIsPlaying(false);
            Alert.alert("Error", "Failed to play audio. Please try again.");
        }
    };

    const playSequential = async (ayahs, startIndex = 0) => {
        if (!ayahs || ayahs.length === 0) return;

        playlistRef.current = ayahs;
        currentIndexRef.current = startIndex;
        setIsSequentialMode(true);
        isSequentialModeRef.current = true;

        const firstAyah = ayahs[startIndex];
        await playAudio(firstAyah.audio, firstAyah.numberInSurah, { forceLoad: true });
    };

    const pauseSequential = async () => {
        playbackTokenRef.current += 1; // Abort any pending loads
        if (soundRef.current && isPlaying) {
            setIsPlaying(false); // optimistic update
            await soundRef.current.pauseAsync();
        }
        setIsPlaying(false);
        setIsLoading(false);
        isLoadingRef.current = false;
        setLoadingAyah(null);
    };

    const resumeSequential = async () => {
        if (soundRef.current && !isPlaying && isSequentialModeRef.current) {
            await soundRef.current.playAsync();
            setIsPlaying(true);
        }
    };

    const stopSequential = async () => {
        playbackTokenRef.current += 1;
        setIsSequentialMode(false);
        isSequentialModeRef.current = false;
        playlistRef.current = [];
        currentIndexRef.current = 0;
        
        setIsPlaying(false); // optimistic
        setIsLoading(false);
        isLoadingRef.current = false;
        setLoadingAyah(null);
        setCurrentlyPlaying(null);

        if (soundRef.current) {
            try {
                // Unload instead of stop for complete reset
                const currentSound = soundRef.current; // access ref properly

                // Clear ref immediately to prevent race conditions
                soundRef.current = null;
                setSound(null);

                currentSound.setOnPlaybackStatusUpdate(null);

                // Then unload the captured sound instance
                await currentSound.unloadAsync();
            } catch (error) {
                console.log('Error unloading sound:', error);
            }
        }
    };

    const cleanup = async () => {
        playbackTokenRef.current += 1;
        const soundsToUnload = [];

        if (soundRef.current) {
            const currentSound = soundRef.current;
            soundRef.current = null;
            currentSound.setOnPlaybackStatusUpdate(null);
            soundsToUnload.push(currentSound.unloadAsync().catch(() => { }));
        }

        if (nextSoundRef.current) {
            const preloadedSound = nextSoundRef.current;
            nextSoundRef.current = null;
            preloadedSound.setOnPlaybackStatusUpdate(null);
            soundsToUnload.push(preloadedSound.unloadAsync().catch(() => { }));
        }

        if (silentSoundRef.current) {
            const silentSound = silentSoundRef.current;
            silentSoundRef.current = null;
            soundsToUnload.push(silentSound.unloadAsync().catch(() => { }));
        }

        if (soundsToUnload.length > 0) {
            await Promise.all(soundsToUnload);
        }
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
        cleanup
    };
};
