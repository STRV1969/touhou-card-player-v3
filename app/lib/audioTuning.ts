/**
 * Tempo and pitch are independent controls:
 * - tempo changes playback speed while SoundTouch removes the resulting pitch change;
 * - pitch changes the key while the source's playback rate stays untouched.
 *
 * Both are continuous AudioParams, so their sliders use a fine grid (0.01x and 0.1 st) and the
 * readouts double as text fields. A typed value is clamped to the nearest legal value when it
 * is out of range; anything that is not a number leaves the current value untouched.
 */

export const MinTempo = 0.5;
export const MaxTempo = 2;
export const DefaultTempo = 1;
export const TempoStep = 0.01;

export const MinPitchSemitones = -12;
export const MaxPitchSemitones = 12;
export const DefaultPitchSemitones = 0;
export const PitchStep = 0.1;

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

/** Rounds to the slider's grid, so a typed value and a dragged one are stored the same way. */
export function snapTempo(value: number): number {
  const clamped = clampTempo(value);
  const steps = Math.round(clamped / TempoStep);
  return Number((steps * TempoStep).toFixed(2));
}

export function snapPitchSemitones(value: number): number {
  const clamped = clampPitchSemitones(value);
  const steps = Math.round(clamped / PitchStep);
  return Number((steps * PitchStep).toFixed(1));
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

/** Accepts a plain decimal (`+3`, `-1.5`, `.5`); rejects hex, exponents and stray text. */
const PlainDecimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

function parseNumericInput(text: string, units: readonly string[]): number | null {
  if (typeof text !== "string") { return null; }
  let candidate = text.trim().toLowerCase();
  if (candidate === "") { return null; }
  for (const unit of units) {
    if (unit.length > 0 && candidate.endsWith(unit)) {
      candidate = candidate.slice(0, -unit.length).trim();
      break;
    }
  }
  if (!PlainDecimal.test(candidate)) { return null; }
  const value = Number(candidate);
  return Number.isFinite(value) ? value : null;
}

/**
 * A typed tempo. Returns null when the text is not a number, so the caller keeps the current
 * value; an out-of-range number is clamped to the nearest bound, and both ends are snapped to
 * the slider's grid.
 */
export function parseTempoInput(text: string): number | null {
  const value = parseNumericInput(text, ["x"]);
  return value === null ? null : snapTempo(value);
}

/** A typed pitch shift, with the same clamp-or-ignore rule as `parseTempoInput`. */
export function parsePitchInput(text: string): number | null {
  const value = parseNumericInput(text, ["st", "半音"]);
  return value === null ? null : snapPitchSemitones(value);
}

/** Picks a tempo on the slider's grid across the full supported range. */
export function pickRandomTempo(random: () => number = Math.random): number {
  const steps = Math.round((MaxTempo - MinTempo) / TempoStep);
  const index = Math.min(steps, Math.floor(random() * (steps + 1)));
  return Number((MinTempo + index * TempoStep).toFixed(2));
}

/** Picks a whole semitone across the full supported pitch range. */
export function pickRandomPitchSemitones(random: () => number = Math.random): number {
  const span = MaxPitchSemitones - MinPitchSemitones;
  return MinPitchSemitones + Math.min(span, Math.floor(random() * (span + 1)));
}
