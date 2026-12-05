"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CharacterId, createPlayingOrder, GlobalData, MusicSelectionMap, MusicUniqueId,
  PlaybackSetting, PlaybackState,
} from "../types/Configs";
import {
  clampPitchSemitones,
  clampTempo,
  DefaultPitchSemitones,
  DefaultTempo,
  pickRandomPitchSemitones,
  pickRandomTempo,
} from "./audioTuning";
import { musicSourceFor } from "./music";
import {
  loadAudioPitchSemitones, loadAudioTempo, loadLocalSources, loadReverse,
  loadReverseImmediate, loadSineSetting, loadVolume, loadWobbleSetting,
  saveAudioPitchSemitones, saveAudioTempo, saveLocalSources, saveReverse,
  saveReverseImmediate, saveSineSetting, saveVolume, saveWobbleSetting,
} from "./persistence";
import { normalizeSineSetting } from "./sine";
import type { SineSetting } from "./sine";
import { normalizeWobbleSetting, resolveWobbleState } from "./wobble";
import type { WobbleSetting, WobbleState } from "./wobble";
import { reverseAudioToObjectUrl, swapPositionForReverse } from "./reverseAudio";
import { withLocalSource } from "./localSources";
import {
  createSoundTouchEngine, isAudioWorkletSupported,
} from "./soundTouchEngine";
import type { SoundTouchEngine } from "./soundTouchEngine";

/**
 * The audio engine: one <audio> for the soundtrack plus one for the countdown bell, the
 * transport controls the Player/List tabs drive, and the hooks GameTab calls when a match
 * starts or ends. Extracted from the page component so it no longer mixes with routing.
 *
 * The soundtrack is routed through a SoundTouch AudioWorklet once playback starts. The
 * element's playbackRate is the tempo transport; the worklet removes the pitch change that
 * the resulting resampling introduces. Pitch is a separate AudioParam. See soundTouchEngine.ts.
 */

const PRNG_MAX = 2147483647;

export type MusicPlayerOptions = {
  globalData: GlobalData;
  musicSelection: MusicSelectionMap;
  playingOrder: Array<CharacterId>;
  characterTemporaryDisabled: Map<CharacterId, boolean>;
  currentCharacterId: CharacterId;
  setCurrentCharacterId: (characterId: CharacterId) => void;
  setPlayingOrder: (order: Array<CharacterId>) => void;
  setCharacterTemporaryDisabled: (map: Map<CharacterId, boolean>) => void;
  /** False until the dataset has loaded; the player stays idle until then. */
  ready: boolean;
};

export type MusicPlayerStore = {
  audioRef: React.RefObject<HTMLAudioElement | null>;
  countdownAudioRef: React.RefObject<HTMLAudioElement | null>;
  audioElementProps: {
    onLoadStart: () => void;
    onLoadedData: () => void;
    onLoadedMetadata: () => void;
  };
  countdownElementProps: {
    onEnded: () => void;
  };
  /** Duration of the loaded track. The live position lives in `useAudioClock`. */
  duration: number;
  playbackState: PlaybackState;
  setPlaybackState: (state: PlaybackState) => void;
  playbackSetting: PlaybackSetting;
  setPlaybackSetting: (setting: PlaybackSetting) => void;
  volume: number;
  setVolume: (volume: number) => void;
  /** Independent tempo control; 1.0 is the original speed. */
  tempo: number;
  setTempo: (tempo: number) => void;
  /** Independent key shift in semitones; 0 is the original pitch. */
  pitchSemitones: number;
  setPitchSemitones: (semitones: number) => void;
  /**
   * Spectrum-sine shaping: the music's spectrum is multiplied by a sine wave over frequency
   * (a notch comb), so this filters the playback instead of adding a tone to it.
   */
  /**
   * The two sine stages, driven by one option: the spectral comb that multiplies the spectrum
   * by a sine wave, and the resynthesis that turns the track into pure sine waves.
   */
  sine: SineSetting;
  setSine: (setting: SineSetting) => void;
  /** Periodic sine swing of the playback speed and of the key, with optional per-track draws. */
  wobble: WobbleSetting;
  setWobble: (setting: WobbleSetting) => void;
  /** The values the current track actually uses (a random draw where the switch is on). */
  wobbleActive: WobbleState;
  /**
   * Reversed playback. The switch only takes effect from the next track on: the state is
   * captured when a track starts, so flipping it never restarts what is already playing.
   */
  reverse: boolean;
  setReverse: (reverse: boolean) => void;
  /** When true, toggling Reverse re-prepares the current track instead of the next one. */
  reverseImmediate: boolean;
  setReverseImmediate: (immediate: boolean) => void;
  /**
   * Per-song local audio addresses. A song with an entry plays from that address instead of
   * the cloud source; removing the entry puts it back on the cloud.
   */
  localSources: Map<MusicUniqueId, string>;
  setLocalSource: (musicId: MusicUniqueId, address: string | null) => void;
  /** Applies a peer's tuning without overwriting this device's saved solo preferences. */
  setRemoteAudioTuning: (tempo: number, pitchSemitones: number) => void;
  /** Clients follow the host's random draws instead of drawing independent values. */
  setRandomTuningSuppressed: (suppressed: boolean) => void;
  resetAudioTuning: () => void;
  audioEngineError: string;
  musicStartTimestamp: number;
  setNextSongPRNGSeed: (seed: number) => void;
  inGame: boolean;
  /** Turns the out-of-game countdown off and remembers it (the About tab previews music). */
  suspendOutOfGameCountdown: () => void;
  /** Puts the out-of-game countdown back exactly as it was. */
  restoreOutOfGameCountdown: () => void;
  play: () => void;
  pause: () => void;
  previous: () => void;
  next: () => void;
  setPlaybackTime: (time: number) => void;
  playCountdownAudio: () => void;
  pauseForGame: () => void;
  /** Called by GameTab when a match begins; returns the order actually played. */
  startGame: (order: Array<CharacterId> | null) => Array<CharacterId>;
  endGame: () => void;
};

export function useMusicPlayer(options: MusicPlayerOptions): MusicPlayerStore {
  const {
    globalData, musicSelection, playingOrder, characterTemporaryDisabled,
    currentCharacterId, setCurrentCharacterId, setPlayingOrder,
    setCharacterTemporaryDisabled, ready,
  } = options;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const countdownAudioRef = useRef<HTMLAudioElement | null>(null);
  // null until first needed, so no randomness is produced during render
  const nextSongPRNGSeedRef = useRef<number | null>(null);
  // Handles are refs, not state: they are never rendered, and putting them in state turned
  // every pause/resume into an extra re-render of the whole page.
  const pauseTimeoutHandleRef = useRef<NodeJS.Timeout | null>(null);

  const [duration, setDuration] = useState<number>(0);
  const [playbackState, setPlaybackState] = useState<PlaybackState>(PlaybackState.Stopped);
  const [playbackSetting, setPlaybackSetting] = useState<PlaybackSetting>({
    countdown: false, randomStartPosition: false, randomPitch: false, randomTempo: false,
    playbackDuration: 0,
  });
  const [volume, setVolumeState] = useState<number>(() => loadVolume());
  const [tempo, setTempoState] = useState<number>(() => loadAudioTempo());
  const [pitchSemitones, setPitchSemitonesState] = useState<number>(
    () => loadAudioPitchSemitones(),
  );
  const [sine, setSineState] = useState<SineSetting>(() => loadSineSetting());
  const [wobble, setWobbleState] = useState<WobbleSetting>(
    () => normalizeWobbleSetting(loadWobbleSetting()),
  );
  const [wobbleActive, setWobbleActiveState] = useState<WobbleState>(
    () => resolveWobbleState(wobble),
  );
  const [reverse, setReverseState] = useState<boolean>(() => loadReverse());
  const [reverseImmediate, setReverseImmediateState] = useState<boolean>(
    () => loadReverseImmediate(),
  );
  const [localSources, setLocalSourcesState] = useState<Map<MusicUniqueId, string>>(
    () => loadLocalSources(),
  );
  const [audioEngineError, setAudioEngineError] = useState<string>("");
  const [musicStartTimestamp, setMusicStartTimestamp] = useState<number>(0);
  const [inGame, setInGame] = useState<boolean>(false);
  // True while something (the About tab) asked for the countdown to stay off temporarily.
  const countdownSuspendedRef = useRef<boolean>(false);

  // The SoundTouch graph is created lazily on the first play gesture. Keeping it out of state
  // means re-renders never try to rebuild an AudioContext (or a MediaElementSource).
  const engineRef = useRef<SoundTouchEngine | null>(null);
  const enginePromiseRef = useRef<Promise<SoundTouchEngine> | null>(null);
  const mountedRef = useRef<boolean>(true);
  const randomTuningSuppressedRef = useRef<boolean>(false);
  const tuningRef = useRef({ tempo, pitchSemitones });
  const volumeRef = useRef(volume);
  const sineRef = useRef<SineSetting>(sine);
  const wobbleRef = useRef<WobbleSetting>(wobble);
  const wobbleActiveRef = useRef<WobbleState>(wobbleActive);
  const randomizedCharacterRef = useRef<CharacterId | "">("");
  // Reverse is captured per track: the switch only changes what the *next* track does.
  const reverseRef = useRef<boolean>(reverse);
  const reverseImmediateRef = useRef<boolean>(reverseImmediate);
  const trackReverseRef = useRef<boolean>(reverse);
  // The source currently loaded, so an unchanged track is never re-decoded or restarted.
  const preparedKeyRef = useRef<string>("");
  const reverseTokenRef = useRef<number>(0);
  const reversedBlobUrlRef = useRef<string | null>(null);
  // Bumped when the current track has to be re-prepared (Reverse switched immediately).
  const [sourceRevision, setSourceRevision] = useState<number>(0);
  const resumePositionRef = useRef<{ characterId: CharacterId; time: number } | null>(null);

  // Keep the latest values available to <audio> event handlers without re-binding them.
  const stateRef = useRef({ playbackSetting, playbackState });
  useEffect(() => {
    stateRef.current = { playbackSetting, playbackState };
  }, [playbackSetting, playbackState]);

  /**
   * The sine stages filter whatever the track plays, so they need no transport gating: with the
   * option off both worklets bypass (no latency, no FFT), and switching it on starts them. The
   * volume stage sits after them, so the volume slider still mutes everything.
   */
  const applySine = useCallback(() => {
    engineRef.current?.setSine(sineRef.current);
  }, []);

  const setSine = useCallback((setting: SineSetting) => {
    const next = normalizeSineSetting(setting);
    sineRef.current = next;
    setSineState(next);
    saveSineSetting(next);
    applySine();
  }, [applySine]);

  /**
   * Wobble modulates the graph's gain and pitch params directly, so it needs no gating. The
   * applied values come from `wobbleActive`, which a new track re-draws when a random switch is
   * on; editing the settings re-draws immediately so a range tweak is audible at once.
   */
  const applyWobble = useCallback(() => {
    engineRef.current?.setWobble(wobbleActiveRef.current);
  }, []);

  const drawAndApplyWobble = useCallback((setting: WobbleSetting) => {
    const next = resolveWobbleState(setting);
    wobbleActiveRef.current = next;
    setWobbleActiveState(next);
    applyWobble();
  }, [applyWobble]);

  const setWobble = useCallback((setting: WobbleSetting) => {
    const next = normalizeWobbleSetting(setting);
    wobbleRef.current = next;
    setWobbleState(next);
    saveWobbleSetting(next);
    drawAndApplyWobble(next);
  }, [drawAndApplyWobble]);

  /**
   * Records the request. By default only the *next* track picks it up; with "immediate" on, the
   * current track is re-prepared right away and resumes at the mirrored position.
   */
  const setReverse = useCallback((next: boolean) => {
    const value = next === true;
    const changed = value !== reverseRef.current;
    reverseRef.current = value;
    setReverseState(value);
    saveReverse(value);
    if (!changed || !reverseImmediateRef.current) { return; }

    const audio = audioRef.current;
    if (!audio || currentCharacterId === "") { return; }
    resumePositionRef.current = {
      characterId: currentCharacterId,
      time: swapPositionForReverse(audio.currentTime, audio.duration),
    };
    trackReverseRef.current = value;
    preparedKeyRef.current = "";
    setSourceRevision((revision) => revision + 1);
  }, [currentCharacterId]);

  const setReverseImmediate = useCallback((immediate: boolean) => {
    const value = immediate === true;
    reverseImmediateRef.current = value;
    setReverseImmediateState(value);
    saveReverseImmediate(value);
  }, []);

  /** Remembers one song's local address; the current track reloads if it is that song. */
  const setLocalSource = useCallback((musicId: MusicUniqueId, address: string | null) => {
    setLocalSourcesState((current) => {
      const next = withLocalSource(current, musicId, address);
      saveLocalSources(next);
      return next;
    });
  }, []);

  const setVolume = useCallback((newVolume: number) => {    const nextVolume = Math.min(1, Math.max(0, Number.isFinite(newVolume) ? newVolume : 1));
    volumeRef.current = nextVolume;
    setVolumeState(nextVolume);
    saveVolume(nextVolume);
    engineRef.current?.setVolume(nextVolume);
    if (audioRef.current) {
      audioRef.current.volume = engineRef.current ? 1 : nextVolume;
    }
  }, []);

  const applyAudioTuning = useCallback((
    newTempo: number, newPitchSemitones: number, persist: boolean,
  ) => {
    const nextTempo = clampTempo(newTempo);
    const nextSemitones = clampPitchSemitones(newPitchSemitones);
    tuningRef.current = { tempo: nextTempo, pitchSemitones: nextSemitones };
    setTempoState(nextTempo);
    setPitchSemitonesState(nextSemitones);
    if (persist) {
      saveAudioTempo(nextTempo);
      saveAudioPitchSemitones(nextSemitones);
    }
    engineRef.current?.setTempo(nextTempo);
    engineRef.current?.setPitchSemitones(nextSemitones);
  }, []);

  const setTempo = useCallback((newTempo: number) => {
    applyAudioTuning(newTempo, tuningRef.current.pitchSemitones, true);
  }, [applyAudioTuning]);

  const setPitchSemitones = useCallback((newSemitones: number) => {
    applyAudioTuning(tuningRef.current.tempo, newSemitones, true);
  }, [applyAudioTuning]);

  const setRemoteAudioTuning = useCallback((
    newTempo: number, newPitchSemitones: number,
  ) => {
    applyAudioTuning(newTempo, newPitchSemitones, false);
  }, [applyAudioTuning]);

  const setRandomTuningSuppressed = useCallback((suppressed: boolean) => {
    randomTuningSuppressedRef.current = suppressed;
  }, []);

  const resetAudioTuning = useCallback(() => {
    applyAudioTuning(DefaultTempo, DefaultPitchSemitones, true);
  }, [applyAudioTuning]);

  /**
   * A random draw happens once per track, when that track becomes current. Enabling an
   * option therefore never changes the song that is already playing; it starts with the
   * next one. Random values are not written to localStorage, so the user's saved manual
   * tuning is still there after a reload.
   */
  const applyRandomAudioTuningForNextTrack = useCallback(() => {
    if (randomTuningSuppressedRef.current) { return; }
    const { randomPitch, randomTempo } = stateRef.current.playbackSetting;
    if (!randomPitch && !randomTempo) { return; }
    const nextTempo = randomTempo ? pickRandomTempo() : tuningRef.current.tempo;
    const nextPitch = randomPitch
      ? pickRandomPitchSemitones()
      : tuningRef.current.pitchSemitones;
    applyAudioTuning(nextTempo, nextPitch, false);
  }, [applyAudioTuning]);

  /** Marks the track and draws once; resuming the same track does not draw again. */
  const ensureRandomTuningForCurrentTrack = useCallback(() => {
    if (currentCharacterId === "") { return; }
    if (randomizedCharacterRef.current === currentCharacterId) { return; }
    randomizedCharacterRef.current = currentCharacterId;
    applyRandomAudioTuningForNextTrack();
  }, [currentCharacterId, applyRandomAudioTuningForNextTrack]);

  useEffect(() => {
    if (currentCharacterId === "") { randomizedCharacterRef.current = ""; }
  }, [currentCharacterId]);

  /** A new source begins loading: this is the "next song" boundary for the random options. */
  const handleAudioLoadStart = useCallback(() => {
    ensureRandomTuningForCurrentTrack();
  }, [ensureRandomTuningForCurrentTrack]);

  const setNextSongPRNGSeed = useCallback((seed: number) => {
    nextSongPRNGSeedRef.current = seed;
  }, []);

  /** Draws a fresh seed the first time one is needed. */
  const takeNextSongPRNGSeed = useCallback((): number => {
    if (nextSongPRNGSeedRef.current === null) {
      nextSongPRNGSeedRef.current = Math.floor(Math.random() * PRNG_MAX);
    }
    return nextSongPRNGSeedRef.current;
  }, []);

  // region audio graph

  /**
   * Builds the SoundTouch graph once. The first call must happen inside a user gesture so
   * the AudioContext is allowed to start.
   */
  const ensureAudioEngine = useCallback(async (): Promise<SoundTouchEngine | null> => {
    if (engineRef.current) {
      await engineRef.current.resume();
      return engineRef.current;
    }
    if (enginePromiseRef.current) {
      return enginePromiseRef.current;
    }
    const audio = audioRef.current;
    if (!audio) { return null; }
    if (!isAudioWorkletSupported()) {
      setAudioEngineError(
        "AudioWorklet is not available. Open this page over http://localhost or https://.",
      );
      return null;
    }

    setAudioEngineError("");
    const promise = createSoundTouchEngine({
      audio,
      tempo: tuningRef.current.tempo,
      pitchSemitones: tuningRef.current.pitchSemitones,
      volume: volumeRef.current,
      sine: sineRef.current,
      wobble: wobbleActiveRef.current,
    }).then((engine) => {
      if (!mountedRef.current) {
        void engine.dispose();
        return engine;
      }
      engineRef.current = engine;
      // The graph's gain is now the only volume stage.
      audio.volume = 1;
      engine.setVolume(volumeRef.current);
      engine.setTempo(tuningRef.current.tempo);
      engine.setPitchSemitones(tuningRef.current.pitchSemitones);
      // Stages that were already switched on must not wait for the next state change.
      applySine();
      applyWobble();
      setAudioEngineError("");

      // Development / ?audioDebug=1 hook used by the local smoke test. It exposes the real
      // AudioParams so independence can be asserted instead of guessed from the UI.
      if (typeof window !== "undefined" && (
        process.env.NODE_ENV !== "production"
        || new URLSearchParams(window.location.search).has("audioDebug")
      )) {
        (window as typeof window & {
          __touhouAudio?: { engine: SoundTouchEngine; audio: HTMLAudioElement };
        }).__touhouAudio = { engine, audio };
      }
      return engine;
    }).catch((error: unknown) => {
      if (!mountedRef.current) { throw error; }
      enginePromiseRef.current = null;
      const message = error instanceof Error ? error.message : String(error);
      setAudioEngineError(message);
      throw error;
    });
    enginePromiseRef.current = promise;
    return promise;
  }, [applySine, applyWobble]);
  const startAudioElement = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) { return; }
    audio.play().catch((error) => {
      // A missing source rejects here before loadeddata; the element is started later.
      if (error?.name !== "AbortError") {
        console.error("[audio] play() failed:", error);
      }
    });
  }, []);

  // region music lookup

  const getMusicSourceUrl = useCallback((character: CharacterId): string | null => {
    return musicSourceFor(globalData, musicSelection, character, localSources);
  }, [globalData, musicSelection, localSources]);

  // region transport

  const clearPauseTimeout = useCallback(() => {
    if (pauseTimeoutHandleRef.current) {
      clearTimeout(pauseTimeoutHandleRef.current);
      pauseTimeoutHandleRef.current = null;
    }
  }, []);

  const resetPauseTimeout = useCallback(() => {
    if (pauseTimeoutHandleRef.current) {
      clearTimeout(pauseTimeoutHandleRef.current);
      pauseTimeoutHandleRef.current = null;
    }
    const { playbackDuration } = stateRef.current.playbackSetting;
    if (playbackDuration > 0) {
      pauseTimeoutHandleRef.current = setTimeout(() => {
        audioRef.current?.pause();
        setPlaybackState(PlaybackState.TimeoutPause);
        pauseTimeoutHandleRef.current = null;
      }, playbackDuration * 1000);
    }
  }, []);

  const setRandomPlaybackPosition = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !stateRef.current.playbackSetting.randomStartPosition) { return; }
    const trackDuration = audio.duration;
    if (isNaN(trackDuration) || trackDuration <= 0) {
      console.log("Audio duration is not available yet.");
      return;
    }
    const random01 = takeNextSongPRNGSeed() / PRNG_MAX;
    const randomPosition = trackDuration < 10 ? 0 : random01 * (trackDuration - 10);
    // The element owns the position now; the clock follows the resulting seek.
    audio.currentTime = randomPosition;
  }, [takeNextSongPRNGSeed]);

  const setPlaybackTime = useCallback((time: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = time;
    }
  }, []);

  const play = useCallback(() => {
    if (!audioRef.current) { return; }
    // Update the transport immediately; the SoundTouch graph is built in the background and
    // the element starts as soon as the context can accept it.
    setPlaybackState(PlaybackState.Playing);
    void ensureAudioEngine()
      .then(() => { startAudioElement(); })
      .catch((error) => {
        console.error("[audio] SoundTouch engine unavailable:", error);
        // Do not fall back to native varispeed. Plain 1x playback remains possible, but the
        // independent controls stay disabled until the worklet can be loaded.
        startAudioElement();
      });
  }, [ensureAudioEngine, startAudioElement]);

  const pause = useCallback(() => {
    clearPauseTimeout();
    if (countdownAudioRef.current) {
      countdownAudioRef.current.pause();
      countdownAudioRef.current.currentTime = 0;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      setPlaybackState(PlaybackState.Stopped);
    }
  }, [clearPauseTimeout]);

  /** Pauses without marking the track stopped, so a later play resumes where it left off. */
  const pauseForGame = useCallback(() => {
    clearPauseTimeout();
    countdownAudioRef.current?.pause();
    if (audioRef.current) {
      audioRef.current.pause();
      setPlaybackState(PlaybackState.TimeoutPause);
    }
  }, [clearPauseTimeout]);

  const playCountdownAudio = useCallback(() => {
    audioRef.current?.pause();
    if (countdownAudioRef.current) {
      countdownAudioRef.current.currentTime = 0;
      countdownAudioRef.current.play();
    }
  }, []);

  const stepCharacter = useCallback((direction: 1 | -1) => {
    const total = playingOrder.length;
    if (total === 0) { return; }
    const currentIndex = playingOrder.indexOf(currentCharacterId);
    for (let offset = 1; offset <= total; offset++) {
      const index = (currentIndex + direction * offset + total * total) % total;
      const characterId = playingOrder[index];
      const selection = musicSelection.get(characterId);
      const isDisabled = characterTemporaryDisabled.get(characterId);
      if (selection !== undefined && selection !== -1 && !isDisabled) {
        setCurrentCharacterId(characterId);
        return;
      }
    }
  }, [
    playingOrder, currentCharacterId, musicSelection, characterTemporaryDisabled,
    setCurrentCharacterId,
  ]);

  const next = useCallback(() => { stepCharacter(1); }, [stepCharacter]);
  const previous = useCallback(() => { stepCharacter(-1); }, [stepCharacter]);

  const handleCountdownEnded = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) { return; }
    if (stateRef.current.playbackSetting.randomStartPosition) {
      setRandomPlaybackPosition();
    }
    let playedDuration = 0;
    const ranges = audio.played;
    for (let i = 0; i < ranges.length; i++) {
      playedDuration += ranges.end(i) - ranges.start(i);
    }
    audio.play().then(() => {
      if (playedDuration < 0.02) {
        console.log("CountdownEnd: Music started at ", Date.now());
        setMusicStartTimestamp(Date.now());
      }
    });
    resetPauseTimeout();
    setPlaybackState(PlaybackState.Playing);
  }, [resetPauseTimeout, setRandomPlaybackPosition]);

  const handleAudioLoadedData = useCallback(() => {
    const { playbackState: state, playbackSetting: setting } = stateRef.current;
    if (state !== PlaybackState.Playing && state !== PlaybackState.TimeoutPause) { return; }
    const audio = audioRef.current;
    if (!audio) { return; }
    if (setting.countdown) {
      // ring the bell first; the track itself starts when the bell ends
      if (countdownAudioRef.current) {
        countdownAudioRef.current.currentTime = 0;
        countdownAudioRef.current.play();
      }
      setPlaybackState(PlaybackState.CountingDown);
      return;
    }
    if (setting.randomStartPosition) {
      setRandomPlaybackPosition();
    }
    audio.play().then(() => {
      console.log("Audio loaded: Music started at ", Date.now());
      setMusicStartTimestamp(Date.now());
    });
    resetPauseTimeout();
    setPlaybackState(PlaybackState.Playing);
  }, [resetPauseTimeout, setRandomPlaybackPosition]);

  const handleAudioLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) { return; }
    setDuration(audio.duration);
    // A direction switch asked to keep the place: seek once the new source knows its length.
    const resume = resumePositionRef.current;
    resumePositionRef.current = null;
    if (resume && Number.isFinite(audio.duration) && audio.duration > 0) {
      audio.currentTime = Math.min(audio.duration, Math.max(0, resume.time));
    }
  }, []);

  // region game integration

  const startGame = useCallback((order: Array<CharacterId> | null): Array<CharacterId> => {
    const newTemporaryDisabled = new Map<CharacterId, boolean>();
    const newOrder = order ?? createPlayingOrder(
      globalData, musicSelection, newTemporaryDisabled, true,
    );
    setCharacterTemporaryDisabled(newTemporaryDisabled);
    setPlayingOrder(newOrder);
    setCurrentCharacterId(newOrder.length > 0 ? newOrder[newOrder.length - 1] : "");
    audioRef.current?.pause();
    setPlaybackState(PlaybackState.Stopped);
    setInGame(true);
    return newOrder;
  }, [
    globalData, musicSelection, setCharacterTemporaryDisabled, setPlayingOrder,
    setCurrentCharacterId,
  ]);

  const endGame = useCallback(() => {
    setInGame(false);
    audioRef.current?.pause();
    setPlaybackState(PlaybackState.Stopped);
    clearPauseTimeout();
    if (countdownAudioRef.current) {
      countdownAudioRef.current.pause();
      countdownAudioRef.current.currentTime = 0;
    }
  }, [clearPauseTimeout]);

  /** Turns the countdown off while a tab (the About tab) previews music without it. */
  const suspendOutOfGameCountdown = useCallback(() => {
    if (!stateRef.current.playbackSetting.countdown) { return; }
    countdownSuspendedRef.current = true;
    setPlaybackSetting((current) => ({ ...current, countdown: false }));
  }, []);

  /** Puts the countdown back after the user leaves that tab. */
  const restoreOutOfGameCountdown = useCallback(() => {
    if (!countdownSuspendedRef.current) { return; }
    countdownSuspendedRef.current = false;
    setPlaybackSetting((current) => ({ ...current, countdown: true }));
  }, []);

  // region effects

  useEffect(() => {
    volumeRef.current = volume;
    if (audioRef.current) {
      // Once the graph is active the GainNode owns volume; avoid applying it twice.
      audioRef.current.volume = engineRef.current ? 1 : volume;
    }
    engineRef.current?.setVolume(volume);
    if (countdownAudioRef.current) { countdownAudioRef.current.volume = volume; }
  }, [volume]);

  // Keep both sine stages in step with their settings; they are filters, so the transport
  // state and the volume are none of their business.
  useEffect(() => {
    sineRef.current = sine;
    applySine();
  }, [sine, applySine]);

  // The wobble setting is mirrored here; the *applied* values are drawn per track below.
  useEffect(() => {
    wobbleRef.current = wobble;
  }, [wobble]);

  // Every new track draws its own wobble values when a random switch is on.
  useEffect(() => {
    if (!ready || currentCharacterId === "") { return; }
    drawAndApplyWobble(wobbleRef.current);
  }, [ready, currentCharacterId, drawAndApplyWobble]);

  useEffect(() => {
    reverseRef.current = reverse;
  }, [reverse]);

  useEffect(() => {
    reverseImmediateRef.current = reverseImmediate;
  }, [reverseImmediate]);

  // A track that is starting fixes the reverse state it will play with. Declared before the
  // source effect so it runs first in the same commit.
  useEffect(() => {
    if (!ready || currentCharacterId === "") { return; }
    trackReverseRef.current = reverseRef.current;
  }, [ready, currentCharacterId]);

  useEffect(() => {
    if (!ready || currentCharacterId === "") { return; }
    const audio = audioRef.current;
    if (!audio) { return; }
    const sourceUrl = getMusicSourceUrl(currentCharacterId);
    const shouldReverse = trackReverseRef.current;
    const key = `${currentCharacterId}|${shouldReverse ? "reverse" : "forward"}`
      + `|${sourceUrl ?? ""}|${sourceRevision}`;
    if (preparedKeyRef.current === key) { return; }
    preparedKeyRef.current = key;

    // A "resume here" request only belongs to the character it was made for.
    if (resumePositionRef.current?.characterId !== currentCharacterId) {
      resumePositionRef.current = null;
    }

    // Any preparation still running belongs to a track that is no longer current.
    const token = reverseTokenRef.current + 1;
    reverseTokenRef.current = token;

    const load = (url: string) => {
      if (token !== reverseTokenRef.current) { return; }
      audio.src = url;
      audio.load();
    };

    if (!sourceUrl) {
      load("");
      return;
    }
    if (!shouldReverse) {
      load(sourceUrl);
      return;
    }

    // Reversing means decode + flip + re-encode, so the track starts a moment later.
    load("");
    void reverseAudioToObjectUrl(sourceUrl)
      .then((blobUrl) => {
        if (token !== reverseTokenRef.current) {
          URL.revokeObjectURL(blobUrl);
          return;
        }
        if (reversedBlobUrlRef.current) { URL.revokeObjectURL(reversedBlobUrlRef.current); }
        reversedBlobUrlRef.current = blobUrl;
        load(blobUrl);
      })
      .catch((error: unknown) => {
        console.error("[audio] Could not reverse the track; playing it normally:", error);
        load(sourceUrl);
      });
  }, [ready, currentCharacterId, getMusicSourceUrl, sourceRevision]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const engine = engineRef.current;
      engineRef.current = null;
      enginePromiseRef.current = null;
      if (engine) { void engine.dispose(); }
      if (reversedBlobUrlRef.current) {
        URL.revokeObjectURL(reversedBlobUrlRef.current);
        reversedBlobUrlRef.current = null;
      }
      if (typeof window !== "undefined") {
        delete (window as typeof window & { __touhouAudio?: unknown }).__touhouAudio;
      }
    };
  }, []);

  return {
    audioRef,
    countdownAudioRef,
    audioElementProps: {
      onLoadStart: handleAudioLoadStart,
      onLoadedData: handleAudioLoadedData,
      onLoadedMetadata: handleAudioLoadedMetadata,
    },
    countdownElementProps: { onEnded: handleCountdownEnded },
    duration,
    playbackState,
    setPlaybackState,
    playbackSetting,
    setPlaybackSetting,
    volume,
    setVolume,
    tempo,
    setTempo,
    pitchSemitones,
    setPitchSemitones,
    sine,
    setSine,
    wobble,
    setWobble,
    wobbleActive,
    reverse,
    setReverse,
    reverseImmediate,
    setReverseImmediate,
    localSources,
    setLocalSource,
    setRemoteAudioTuning,
    setRandomTuningSuppressed,
    resetAudioTuning,
    audioEngineError,
    musicStartTimestamp,
    setNextSongPRNGSeed,
    inGame,
    suspendOutOfGameCountdown,
    restoreOutOfGameCountdown,
    play,
    pause,
    previous,
    next,
    setPlaybackTime,
    playCountdownAudio,
    pauseForGame,
    startGame,
    endGame,
  };
}
