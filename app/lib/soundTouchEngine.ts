import type { SoundTouchNode as SoundTouchNodeInstance } from "@soundtouchjs/audio-worklet";
import { pitchSemitonesToRatio } from "./audioTuning";
import {
  clampSineAmplitude,
  clampSineFrequency,
  clampSineVoices,
  DefaultSineAmplitude,
  DefaultSineFrequency,
  DefaultSineVoices,
  effectiveSineDepth,
  effectiveSineVoices,
} from "./sine";
import type { SineSetting } from "./sine";
import {
  clampWobbleParam,
  effectiveWobbleSemitones,
  effectiveWobbleSpeedRange,
  wobblePitchAmplitude,
  wobbleSpeedFactor,
} from "./wobble";
import type { WobbleState } from "./wobble";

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
 * One optional pair of timbre stages follows the worklet, both filters rather than added tones,
 * switched together by the single Sine option:
 *
 *   media -> SoundTouch -> spectrum sine -> sine timbre -> music gain -> analyser -> destination
 *
 * - spectrum sine multiplies the spectrum by a sine wave over frequency (a notch comb);
 * - sine timbre re-synthesises the track from its strongest spectral peaks as pure sinusoids.
 */

const SpectrumSineProcessorName = "spectrum-sine";
const SineTimbreProcessorName = "sine-timbre";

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
  sineAvailable: boolean;
  sineEnabled: boolean;
  sineSpectrum: boolean;
  sineTimbre: boolean;
  sineFrequency: number;
  sineDepth: number;
  sineVoices: number;
  wobbleEnabled: boolean;
  wobbleSpeed: number;
  wobbleSpeedPeriod: number;
  wobblePitch: number;
  wobblePitchPeriod: number;
};

export type SoundTouchEngine = {
  readonly context: AudioContext;
  readonly tempo: number;
  readonly pitchSemitones: number;
  resume: () => Promise<void>;
  setTempo: (tempo: number) => void;
  setPitchSemitones: (semitones: number) => void;
  setVolume: (volume: number) => void;
  /** Drives both sine stages (spectral comb and sine-timbre resynthesis) from one setting. */
  setSine: (setting: SineSetting) => void;
  /** Periodic sine swing of the output level and of the key. */
  setWobble: (state: WobbleState) => void;
  debugSnapshot: () => SoundTouchDebugSnapshot;
  dispose: () => Promise<void>;
};

export type CreateSoundTouchEngineOptions = {
  audio: HTMLAudioElement;
  tempo: number;
  pitchSemitones: number;
  volume: number;
  /** Initial sine settings; both stages start bypassed unless this says otherwise. */
  sine?: SineSetting;
  /** Initial wobble; it starts stationary unless this says otherwise. */
  wobble?: WobbleState;
  processorUrl?: string;
  spectrumProcessorUrl?: string;
  sineTimbreProcessorUrl?: string;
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
 * Builds the graph `media element -> SoundTouchNode -> spectrum sine -> sine timbre -> gain ->
 * destination`. Must be called from a user gesture the first time, because the AudioContext
 * starts suspended.
 */
export async function createSoundTouchEngine(
  options: CreateSoundTouchEngineOptions,
): Promise<SoundTouchEngine> {
  const { audio, tempo, pitchSemitones, volume } = options;
  const initialSine: SineSetting = options.sine ?? {
    enabled: false,
    spectrum: true,
    timbre: true,
    frequency: DefaultSineFrequency,
    amplitude: DefaultSineAmplitude,
    voices: DefaultSineVoices,
  };
  const initialWobble: WobbleState = options.wobble ?? {
    enabled: false,
    speedEnabled: true,
    speedPeriod: 2,
    speedRange: 0.15,
    pitchEnabled: true,
    pitchPeriod: 2,
    pitchSemitones: 1,
  };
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
  // Relative to the document so the worklets also load under a deployment base path
  // (e.g. GitHub Pages project sites served from /<repo>/).
  const processorUrl = new URL(
    options.processorUrl ?? "./soundtouch-processor.js", window.location.href,
  ).href;
  const spectrumProcessorUrl = new URL(
    options.spectrumProcessorUrl ?? "./spectrum-sine-processor.js", window.location.href,
  ).href;
  const sineTimbreProcessorUrl = new URL(
    options.sineTimbreProcessorUrl ?? "./sine-timbre-processor.js", window.location.href,
  ).href;

  let stNode: SoundTouchNodeInstance | null = null;
  let gainNode: GainNode | null = null;
  let analyserNode: AnalyserNode | null = null;
  let sourceNode: MediaElementAudioSourceNode | null = null;
  let spectrumNode: AudioWorkletNode | null = null;
  let timbreNode: AudioWorkletNode | null = null;
  let pitchLfoNode: OscillatorNode | null = null;
  let pitchLfoGainNode: GainNode | null = null;

  try {
    const { SoundTouchNode } = await import("@soundtouchjs/audio-worklet");
    await SoundTouchNode.register(context, processorUrl);

    stNode = new SoundTouchNode({ context, outputChannelCount: 2 });
    stNode.onprocessorerror = () => console.error("[audio] SoundTouch processor crashed");
    gainNode = context.createGain();
    analyserNode = context.createAnalyser();
    analyserNode.fftSize = 8192;
    analyserNode.smoothingTimeConstant = 0.15;
    sourceNode = context.createMediaElementSource(audio);

    // The pitch wobble is an oscillator on the pitch ratio; the speed wobble is a timer in the
    // engine (playbackRate is not an AudioParam). Both start stationary.
    pitchLfoNode = context.createOscillator();
    pitchLfoNode.type = "sine";
    pitchLfoNode.frequency.value = 1 / clampWobbleParam("period", initialWobble.pitchPeriod);
    pitchLfoGainNode = context.createGain();
    pitchLfoGainNode.gain.value = 0;
    pitchLfoNode.connect(pitchLfoGainNode);
    pitchLfoGainNode.connect(stNode.pitch);
    pitchLfoNode.start();

    // Both timbre stages are optional: a module that fails to load must not silence playback.
    try {
      await context.audioWorklet.addModule(spectrumProcessorUrl);
      spectrumNode = new AudioWorkletNode(context, SpectrumSineProcessorName, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: "explicit",
      });
      spectrumNode.parameters.get("depth")?.setValueAtTime(0, context.currentTime);
      spectrumNode.parameters.get("spacing")
        ?.setValueAtTime(clampSineFrequency(initialSine.frequency), context.currentTime);
      spectrumNode.onprocessorerror = () => console.error("[audio] Spectrum sine crashed");
    } catch (error) {
      spectrumNode = null;
      console.error("[audio] Spectrum sine shaper unavailable:", error);
    }

    try {
      await context.audioWorklet.addModule(sineTimbreProcessorUrl);
      timbreNode = new AudioWorkletNode(context, SineTimbreProcessorName, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: "explicit",
      });
      timbreNode.parameters.get("voices")?.setValueAtTime(0, context.currentTime);
      timbreNode.onprocessorerror = () => console.error("[audio] Sine timbre crashed");
    } catch (error) {
      timbreNode = null;
      console.error("[audio] Sine timbre unavailable:", error);
    }

    // Build the chain from whatever stages exist: media -> SoundTouch -> [shaper] -> [timbre]
    // -> gain -> analyser -> destination. The media source must start the chain, otherwise the
    // element is never pulled and playback sits at 0:00 in silence.
    let previous: AudioNode = sourceNode;
    for (const stage of [stNode, spectrumNode, timbreNode]) {
      if (!stage) { continue; }
      previous.connect(stage);
      previous = stage;
    }
    previous.connect(gainNode);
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
    try { spectrumNode?.disconnect(); } catch { /* noop */ }
    try { timbreNode?.disconnect(); } catch { /* noop */ }
    try { gainNode?.disconnect(); } catch { /* noop */ }
    try { pitchLfoNode?.stop(); } catch { /* noop */ }
    try { pitchLfoNode?.disconnect(); } catch { /* noop */ }
    try { pitchLfoGainNode?.disconnect(); } catch { /* noop */ }
    try { analyserNode?.disconnect(); } catch { /* noop */ }
    try { await context.close(); } catch { /* noop */ }
    throw error;
  }

  await initialResume;
  if (context.state === "suspended") {
    try { await context.resume(); } catch { /* the next click will retry */ }
  }

  const soundTouch = stNode;
  const shaper = spectrumNode;
  const timbre = timbreNode;
  let currentTempo = tempo;
  let currentPitchSemitones = pitchSemitones;
  let currentSine: SineSetting = {
    enabled: initialSine.enabled,
    spectrum: initialSine.spectrum !== false,
    timbre: initialSine.timbre !== false,
    frequency: clampSineFrequency(initialSine.frequency),
    amplitude: clampSineAmplitude(initialSine.amplitude),
    voices: clampSineVoices(initialSine.voices),
  };
  let currentWobble: WobbleState = {
    enabled: initialWobble.enabled,
    speedEnabled: initialWobble.speedEnabled !== false,
    speedPeriod: clampWobbleParam("period", initialWobble.speedPeriod),
    speedRange: clampWobbleParam("speedRange", initialWobble.speedRange),
    pitchEnabled: initialWobble.pitchEnabled !== false,
    pitchPeriod: clampWobbleParam("period", initialWobble.pitchPeriod),
    pitchSemitones: clampWobbleParam("semitones", initialWobble.pitchSemitones),
  };
  let disposed = false;

  /**
   * The speed wobble is a timer, because `playbackRate` is a plain media property: every tick
   * advances the sine phase and writes `tempo * (1 + range * sin)`. SoundTouch's `playbackRate`
   * follows the same value, so the processor compensates the pitch and only the speed moves.
   */
  let speedTimer: ReturnType<typeof setInterval> | null = null;
  let speedPhase = 0;
  let lastSpeedTick = 0;
  let currentSpeedFactor = 1;

  const applyPlaybackRate = () => {
    const rate = currentTempo * currentSpeedFactor;
    audio.playbackRate = rate;
    // Must be the same value at the same moment as the element's rate, otherwise the processor
    // compensates the wrong resampling and the wobble turns into a pitch wobble.
    soundTouch.playbackRate.value = rate;
  };

  const tickSpeed = () => {
    if (disposed) { return; }
    const now = performance.now();
    const deltaSeconds = Math.min(0.25, Math.max(0, (now - lastSpeedTick) / 1000));
    lastSpeedTick = now;
    speedPhase += deltaSeconds / clampWobbleParam("period", currentWobble.speedPeriod);
    speedPhase -= Math.floor(speedPhase);
    currentSpeedFactor = wobbleSpeedFactor(
      effectiveWobbleSpeedRange(currentWobble), speedPhase,
    );
    applyPlaybackRate();
  };

  const stopSpeedTimer = () => {
    if (speedTimer === null) { return; }
    clearInterval(speedTimer);
    speedTimer = null;
  };

  /**
   * Pushes the wobble settings onto its two drivers. The speed stage runs (or stops) the timer;
   * the pitch stage scales the oscillator's deviation around the manually set key.
   */
  const applyWobble = () => {
    if (disposed) { return; }
    const range = effectiveWobbleSpeedRange(currentWobble);
    if (range > 0) {
      if (speedTimer === null) {
        speedPhase = 0;
        currentSpeedFactor = 1;
        lastSpeedTick = performance.now();
        speedTimer = setInterval(tickSpeed, 20);
      }
    } else if (speedTimer !== null) {
      stopSpeedTimer();
      currentSpeedFactor = 1;
      applyPlaybackRate();
    }

    const now = context.currentTime;
    const semitones = effectiveWobbleSemitones(currentWobble);
    pitchLfoGainNode?.gain.setTargetAtTime(
      wobblePitchAmplitude(pitchSemitonesToRatio(currentPitchSemitones), semitones), now, 0.02,
    );
    pitchLfoNode?.frequency
      .setTargetAtTime(1 / clampWobbleParam("period", currentWobble.pitchPeriod), now, 0.02);
  };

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
      // new track is selected while the current tempo is not 1x. A running speed wobble
      // multiplies this base on its next tick.
      audio.defaultPlaybackRate = nextTempo;
      applyPlaybackRate();
    },
    setPitchSemitones(nextSemitones) {
      if (disposed) { return; }
      currentPitchSemitones = nextSemitones;
      soundTouch.pitch.value = pitchSemitonesToRatio(nextSemitones);
      // The pitch LFO's deviation is relative to the key, so it follows a manual change.
      applyWobble();
    },
    setVolume(nextVolume) {
      if (disposed || !gainNode) { return; }
      gainNode.gain.value = nextVolume;
    },
    setSine(setting) {
      if (disposed) { return; }
      currentSine = {
        enabled: setting.enabled,
        spectrum: setting.spectrum !== false,
        timbre: setting.timbre !== false,
        frequency: clampSineFrequency(setting.frequency),
        amplitude: clampSineAmplitude(setting.amplitude),
        voices: clampSineVoices(setting.voices),
      };
      const now = context.currentTime;
      // Ramp every AudioParam: a jump on the comb spacing or a voice step clicks.
      shaper?.parameters.get("depth")
        ?.setTargetAtTime(effectiveSineDepth(currentSine), now, 0.03);
      shaper?.parameters.get("spacing")
        ?.setTargetAtTime(currentSine.frequency, now, 0.03);
      // The worklet rounds, so the ramp walks through the integer voice counts one by one.
      timbre?.parameters.get("voices")
        ?.setTargetAtTime(effectiveSineVoices(currentSine), now, 0.05);
    },
    setWobble(state) {
      if (disposed) { return; }
      currentWobble = {
        enabled: state.enabled,
        speedEnabled: state.speedEnabled !== false,
        speedPeriod: clampWobbleParam("period", state.speedPeriod),
        speedRange: clampWobbleParam("speedRange", state.speedRange),
        pitchEnabled: state.pitchEnabled !== false,
        pitchPeriod: clampWobbleParam("period", state.pitchPeriod),
        pitchSemitones: clampWobbleParam("semitones", state.pitchSemitones),
      };
      applyWobble();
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
        sineAvailable: shaper !== null && timbre !== null,
        sineEnabled: currentSine.enabled,
        sineSpectrum: currentSine.spectrum,
        sineTimbre: currentSine.timbre,
        sineFrequency: currentSine.frequency,
        sineDepth: shaper ? (shaper.parameters.get("depth")?.value ?? 0) : 0,
        sineVoices: timbre
          ? Math.round(timbre.parameters.get("voices")?.value ?? 0)
          : 0,
        wobbleEnabled: currentWobble.enabled,
        wobbleSpeed: effectiveWobbleSpeedRange(currentWobble),
        wobbleSpeedPeriod: currentWobble.speedPeriod,
        wobblePitch: effectiveWobbleSemitones(currentWobble),
        wobblePitchPeriod: currentWobble.pitchPeriod,
      };
    },
    async dispose() {
      if (disposed) { return; }
      disposed = true;
      stopSpeedTimer();
      try { sourceNode?.disconnect(); } catch { /* noop */ }
      try { soundTouch.disconnect(); } catch { /* noop */ }
      try { shaper?.disconnect(); } catch { /* noop */ }
      try { timbre?.disconnect(); } catch { /* noop */ }
      try { gainNode?.disconnect(); } catch { /* noop */ }
      try { pitchLfoNode?.stop(); } catch { /* noop */ }
      try { pitchLfoNode?.disconnect(); } catch { /* noop */ }
      try { pitchLfoGainNode?.disconnect(); } catch { /* noop */ }
      try { analyserNode?.disconnect(); } catch { /* noop */ }
      try { await context.close(); } catch { /* noop */ }
    },
  };

  applyWobble();
  return engine;
}
