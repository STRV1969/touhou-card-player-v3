import type { SoundTouchNode as SoundTouchNodeInstance } from "@soundtouchjs/audio-worklet";
import { pitchSemitonesToRatio } from "./audioTuning";

/**
 * The SoundTouch side of the audio graph.
 *
 * The browser's native varispeed (`playbackRate` / `detune` alone) changes pitch and speed
 * together. Here the media element's playback rate is used only as the tempo transport, and
 * the SoundTouch AudioWorklet removes the pitch change that resampling introduced:
 *
 *   media element playbackRate = tempo
 *   stNode.playbackRate        = tempo   (tells the processor to compensate)
 *   stNode.pitch               = 2^(semitones / 12) (independent key control)
 *
 * Every control is an AudioParam or a media property that can change while audio is playing.
 */

export type AudioEngineStatus = "idle" | "loading" | "ready" | "error" | "unsupported";

export type SoundTouchDebugSnapshot = {
  contextState: string;
  tempo: number;
  pitchSemitones: number;
  pitchRatio: number;
  sourcePlaybackRate: number;
  stPlaybackRate: number;
  stPitch: number;
  preservesPitch: boolean | null;
  processorUrl: string;
  outputLevel: number;
  dominantFrequency: number;
};

export type SoundTouchEngine = {
  readonly context: AudioContext;
  readonly tempo: number;
  readonly pitchSemitones: number;
  resume: () => Promise<void>;
  setTempo: (tempo: number) => void;
  setPitchSemitones: (semitones: number) => void;
  setVolume: (volume: number) => void;
  debugSnapshot: () => SoundTouchDebugSnapshot;
  dispose: () => Promise<void>;
};

export type CreateSoundTouchEngineOptions = {
  audio: HTMLAudioElement;
  tempo: number;
  pitchSemitones: number;
  volume: number;
  processorUrl?: string;
};

export class AudioWorkletUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AudioWorkletUnavailableError";
  }
}

type AudioContextConstructor = new (options?: AudioContextOptions) => AudioContext;

type AudioContextWindow = {
  AudioContext?: AudioContextConstructor;
  webkitAudioContext?: AudioContextConstructor;
};

type LegacyAudioElement = HTMLAudioElement & {
  webkitPreservesPitch?: boolean;
  mozPreservesPitch?: boolean;
};

export function isAudioWorkletSupported(): boolean {
  if (typeof window === "undefined") { return false; }
  const audioWindow = window as unknown as AudioContextWindow;
  const ContextConstructor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
  return Boolean(
    ContextConstructor
    && "audioWorklet" in ContextConstructor.prototype
    && typeof AudioWorkletNode !== "undefined",
  );
}

function audioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === "undefined") { return null; }
  const audioWindow = window as unknown as AudioContextWindow;
  return audioWindow.AudioContext ?? audioWindow.webkitAudioContext ?? null;
}

/** `preservesPitch` is still prefixed in some browsers. */
function disableBrowserPitchCorrection(audio: HTMLAudioElement): void {
  const legacy = audio as LegacyAudioElement;
  try { audio.preservesPitch = false; } catch { /* not implemented */ }
  try { legacy.webkitPreservesPitch = false; } catch { /* not implemented */ }
  try { legacy.mozPreservesPitch = false; } catch { /* not implemented */ }
}

function browserPreservesPitch(audio: HTMLAudioElement): boolean | null {
  const legacy = audio as LegacyAudioElement;
  if (typeof audio.preservesPitch === "boolean") { return audio.preservesPitch; }
  if (typeof legacy.webkitPreservesPitch === "boolean") { return legacy.webkitPreservesPitch; }
  if (typeof legacy.mozPreservesPitch === "boolean") { return legacy.mozPreservesPitch; }
  return null;
}

/**
 * Builds the graph `media element -> SoundTouchNode -> gain -> destination`.
 * Must be called from a user gesture the first time, because the AudioContext starts suspended.
 */
export async function createSoundTouchEngine(
  options: CreateSoundTouchEngineOptions,
): Promise<SoundTouchEngine> {
  const { audio, tempo, pitchSemitones, volume } = options;
  const ContextConstructor = audioContextConstructor();
  if (!ContextConstructor) {
    throw new AudioWorkletUnavailableError("Web Audio is not available in this browser.");
  }
  if (!isAudioWorkletSupported()) {
    throw new AudioWorkletUnavailableError(
      "AudioWorklet is not available. Open the page over http://localhost or https://.",
    );
  }

  const context = new ContextConstructor({ latencyHint: "playback" });
  // Stay inside the user gesture for the initial resume; registration can finish afterwards.
  const initialResume = context.resume().catch(() => undefined);
  const processorUrl = new URL(
    // Relative to the document so it also works under a deployment base path (GitHub Pages).
    options.processorUrl ?? "./soundtouch-processor.js", window.location.href,
  ).href;

  let stNode: SoundTouchNodeInstance | null = null;
  let gainNode: GainNode | null = null;
  let analyserNode: AnalyserNode | null = null;
  let sourceNode: MediaElementAudioSourceNode | null = null;

  try {
    const { SoundTouchNode } = await import("@soundtouchjs/audio-worklet");
    await SoundTouchNode.register(context, processorUrl);

    stNode = new SoundTouchNode({ context, outputChannelCount: 2 });
    gainNode = context.createGain();
    analyserNode = context.createAnalyser();
    analyserNode.fftSize = 8192;
    analyserNode.smoothingTimeConstant = 0.15;
    sourceNode = context.createMediaElementSource(audio);

    sourceNode.connect(stNode);
    stNode.connect(gainNode);
    gainNode.connect(analyserNode);
    analyserNode.connect(context.destination);

    // From here on SoundTouch is the only pitch authority; the element must not correct it.
    disableBrowserPitchCorrection(audio);
    audio.volume = 1;
    gainNode.gain.value = volume;

    // These assignments are the actual independent controls. They are legal while playing.
    audio.defaultPlaybackRate = tempo;
    audio.playbackRate = tempo;
    stNode.playbackRate.value = tempo;
    stNode.pitch.value = pitchSemitonesToRatio(pitchSemitones);
  } catch (error) {
    try { sourceNode?.disconnect(); } catch { /* noop */ }
    try { stNode?.disconnect(); } catch { /* noop */ }
    try { gainNode?.disconnect(); } catch { /* noop */ }
    try { analyserNode?.disconnect(); } catch { /* noop */ }
    try { await context.close(); } catch { /* noop */ }
    throw error;
  }

  await initialResume;
  if (context.state === "suspended") {
    try { await context.resume(); } catch { /* the next click will retry */ }
  }

  const soundTouch = stNode;
  let currentTempo = tempo;
  let currentPitchSemitones = pitchSemitones;
  let disposed = false;

  const engine: SoundTouchEngine = {
    context,
    get tempo() { return currentTempo; },
    get pitchSemitones() { return currentPitchSemitones; },
    async resume() {
      if (!disposed && context.state === "suspended") {
        await context.resume();
      }
    },
    setTempo(nextTempo) {
      if (disposed) { return; }
      currentTempo = nextTempo;
      // `load()` resets playbackRate to defaultPlaybackRate, so keep both in sync when a
      // new track is selected while the current tempo is not 1x.
      audio.defaultPlaybackRate = nextTempo;
      audio.playbackRate = nextTempo;
      soundTouch.playbackRate.value = nextTempo;
    },
    setPitchSemitones(nextSemitones) {
      if (disposed) { return; }
      currentPitchSemitones = nextSemitones;
      soundTouch.pitch.value = pitchSemitonesToRatio(nextSemitones);
    },
    setVolume(nextVolume) {
      if (disposed || !gainNode) { return; }
      gainNode.gain.value = nextVolume;
    },
    debugSnapshot() {
      let outputLevel = 0;
      let dominantFrequency = 0;
      if (analyserNode) {
        const samples = new Float32Array(analyserNode.fftSize);
        analyserNode.getFloatTimeDomainData(samples);
        let sum = 0;
        for (let i = 0; i < samples.length; i++) { sum += samples[i] * samples[i]; }
        outputLevel = Math.sqrt(sum / samples.length);

        const spectrum = new Float32Array(analyserNode.frequencyBinCount);
        analyserNode.getFloatFrequencyData(spectrum);
        let peak = -Infinity;
        let peakIndex = 0;
        for (let i = 1; i < spectrum.length; i++) {
          if (spectrum[i] > peak) { peak = spectrum[i]; peakIndex = i; }
        }
        dominantFrequency = peakIndex * context.sampleRate / analyserNode.fftSize;
      }
      return {
        contextState: context.state,
        tempo: currentTempo,
        pitchSemitones: currentPitchSemitones,
        pitchRatio: soundTouch.pitch.value,
        sourcePlaybackRate: audio.playbackRate,
        stPlaybackRate: soundTouch.playbackRate.value,
        stPitch: soundTouch.pitch.value,
        preservesPitch: browserPreservesPitch(audio),
        processorUrl,
        outputLevel,
        dominantFrequency,
      };
    },
    async dispose() {
      if (disposed) { return; }
      disposed = true;
      try { sourceNode?.disconnect(); } catch { /* noop */ }
      try { soundTouch.disconnect(); } catch { /* noop */ }
      try { gainNode?.disconnect(); } catch { /* noop */ }
      try { analyserNode?.disconnect(); } catch { /* noop */ }
      try { await context.close(); } catch { /* noop */ }
    },
  };

  return engine;
}
