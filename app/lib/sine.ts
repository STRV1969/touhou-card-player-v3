/**
 * The sine options, as one setting.
 *
 * `enabled` is the master switch and shows the panel. Inside it two switches pick which stage
 * of the audio graph runs:
 *
 * - **spectrum** (频谱梳状): the music's spectrum is multiplied by a sine wave over frequency
 *   (a notch comb). `frequency` is the comb spacing in Hz, `amplitude` its depth. The
 *   multiplier is `1 - depth + depth * (0.5 + 0.5 * sin(2*pi*f / spacing))`, always inside
 *   [0, 1], so shaping only ever removes energy.
 * - **timbre** (正弦音色): the track is re-synthesised from its strongest spectral peaks as
 *   pure sinusoids. `voices` is how many partials each STFT frame keeps.
 *
 * Both DSPs live in `public/*.js` (an AudioWorklet cannot import this module); a depth of 0
 * and a voice count of 0 are bit-exact, latency-free bypasses there.
 */

/** How far apart two notches are. */
export const MinSineFrequency = 30;
export const MaxSineFrequency = 2000;
export const SineFrequencyStep = 1;
export const DefaultSineFrequency = 200;

/** How far the comb's multiplier swings: 0 is untouched, 1 swings between silence and unity. */
export const MinSineAmplitude = 0;
export const MaxSineAmplitude = 1;
export const SineAmplitudeStep = 0.01;
export const DefaultSineAmplitude = 0.5;

/** How many sinusoids each STFT frame is reduced to. */
export const MinSineVoices = 1;
export const MaxSineVoices = 64;
export const SineVoicesStep = 1;
export const DefaultSineVoices = 24;

export type SineSetting = {
  enabled: boolean;
  /** Whether the spectral comb (frequency + amplitude) runs. */
  spectrum: boolean;
  /** Whether the sine-timbre resynthesis (voices) runs. */
  timbre: boolean;
  /** Comb spacing of the spectral sine, in Hz. */
  frequency: number;
  /** Depth of the spectral sine, 0..1. */
  amplitude: number;
  /** Partial count of the sine-timbre resynthesis. */
  voices: number;
};

export const DefaultSineSetting: SineSetting = {
  enabled: false,
  spectrum: true,
  timbre: true,
  frequency: DefaultSineFrequency,
  amplitude: DefaultSineAmplitude,
  voices: DefaultSineVoices,
};

export function clampSineFrequency(value: number): number {
  if (!Number.isFinite(value)) { return DefaultSineFrequency; }
  return Math.min(MaxSineFrequency, Math.max(MinSineFrequency, value));
}

export function clampSineAmplitude(value: number): number {
  if (!Number.isFinite(value)) { return DefaultSineAmplitude; }
  return Math.min(MaxSineAmplitude, Math.max(MinSineAmplitude, value));
}

export function clampSineVoices(value: number): number {
  if (!Number.isFinite(value)) { return DefaultSineVoices; }
  return Math.min(MaxSineVoices, Math.max(MinSineVoices, Math.round(value)));
}

/**
 * Rounds to the slider's grid so the readout and the AudioParam agree. The amplitude is
 * trimmed to the grid's precision, because `n * 0.01` otherwise keeps binary noise that
 * would make two equal settings compare as different.
 */
export function snapSineFrequency(value: number): number {
  const clamped = clampSineFrequency(value);
  return Math.round(clamped / SineFrequencyStep) * SineFrequencyStep;
}

export function snapSineAmplitude(value: number): number {
  const clamped = clampSineAmplitude(value);
  const steps = Math.round(clamped / SineAmplitudeStep);
  return Number((steps * SineAmplitudeStep).toFixed(4));
}

export function formatSineFrequency(hz: number): string {
  return `${Math.round(clampSineFrequency(hz))} Hz`;
}

export function formatSineAmplitude(amplitude: number): string {
  return `${Math.round(clampSineAmplitude(amplitude) * 100)} %`;
}

export function formatSineVoices(voices: number): string {
  return String(clampSineVoices(voices));
}

/** The depth the shaper worklet should run at: the setting's, or 0 when switched off. */
export function effectiveSineDepth(setting: SineSetting): number {
  if (!setting.enabled || !setting.spectrum) { return 0; }
  return clampSineAmplitude(setting.amplitude);
}

/** The voice count the timbre worklet should run at: the setting's, or 0 when switched off. */
export function effectiveSineVoices(setting: SineSetting): number {
  if (!setting.enabled || !setting.timbre) { return 0; }
  return clampSineVoices(setting.voices);
}

/**
 * The multiplier the shaper applies to bin `frequencyHz`. Mirrors the worklet's curve, and
 * the processor test asserts that the worklet's measured response matches this function.
 */
export function spectrumTransfer(
  frequencyHz: number, spacingHz: number, depth: number,
): number {
  const spacing = Math.max(1, spacingHz);
  const d = clampSineAmplitude(depth);
  return 1 - d + d * (0.5 + 0.5 * Math.sin((2 * Math.PI * frequencyHz) / spacing));
}

/** The frequencies the comb silences: the sine's troughs, every `spacing` Hz. */
export function spectrumNotchFrequency(index: number, spacingHz: number): number {
  return (0.75 + index) * spacingHz;
}

/** Accepts a stored or partial value and always returns a complete, in-range setting. */
export function normalizeSineSetting(
  value: Partial<SineSetting> | null | undefined,
): SineSetting {
  if (!value) { return { ...DefaultSineSetting }; }
  return {
    enabled: value.enabled === true,
    // Payloads written before the two stage switches existed run both stages.
    spectrum: value.spectrum !== false,
    timbre: value.timbre !== false,
    frequency: snapSineFrequency(Number(value.frequency)),
    amplitude: snapSineAmplitude(Number(value.amplitude)),
    voices: clampSineVoices(Number(value.voices)),
  };
}
