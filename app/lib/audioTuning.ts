/**
 * Tempo and pitch are independent controls:
 * - tempo changes playback speed while SoundTouch removes the resulting pitch change;
 * - pitch changes the key while the source's playback rate stays untouched.
 */

export const MinTempo = 0.5;
export const MaxTempo = 2;
export const DefaultTempo = 1;
export const TempoStep = 0.05;

export const MinPitchSemitones = -12;
export const MaxPitchSemitones = 12;
export const DefaultPitchSemitones = 0;

export type AudioTuning = {
  tempo: number;
  pitchSemitones: number;
};

export function clampTempo(value: number): number {
  if (!Number.isFinite(value)) { return DefaultTempo; }
  return Math.min(MaxTempo, Math.max(MinTempo, value));
}

export function clampPitchSemitones(value: number): number {
  if (!Number.isFinite(value)) { return DefaultPitchSemitones; }
  return Math.min(MaxPitchSemitones, Math.max(MinPitchSemitones, value));
}

/** The `stNode.pitch` AudioParam is a frequency ratio, not semitones. */
export function pitchSemitonesToRatio(semitones: number): number {
  return Math.pow(2, clampPitchSemitones(semitones) / 12);
}

export function formatTempo(tempo: number): string {
  return `${clampTempo(tempo).toFixed(2)}x`;
}

export function formatPitchSemitones(semitones: number): string {
  const rounded = Math.round(clampPitchSemitones(semitones) * 10) / 10;
  if (rounded === 0) { return "0 st"; }
  return `${rounded > 0 ? "+" : "-"}${Math.abs(rounded)} st`;
}

/** Picks a tempo on the slider's grid across the full supported range. */
export function pickRandomTempo(random: () => number = Math.random): number {
  const steps = Math.round((MaxTempo - MinTempo) / TempoStep);
  const index = Math.min(steps, Math.floor(random() * (steps + 1)));
  return Math.round((MinTempo + index * TempoStep) * 100) / 100;
}

/** Picks a whole semitone across the full supported pitch range. */
export function pickRandomPitchSemitones(random: () => number = Math.random): number {
  const span = MaxPitchSemitones - MinPitchSemitones;
  return MinPitchSemitones + Math.min(span, Math.floor(random() * (span + 1)));
}
