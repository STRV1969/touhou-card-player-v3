/**
 * Wobble: a slow sine wave applied to the playback speed and/or to the pitch.
 *
 * Each of the two stages has a period and a range, and each of those four values can either be
 * fixed or drawn randomly once per track from a user-set interval. They are driven differently,
 * because the two controls are not the same kind of parameter:
 *
 * - **speed**: `HTMLMediaElement.playbackRate` is not an AudioParam, so a 50 Hz timer advances
 *   the sine phase and writes `playbackRate` (and SoundTouch's compensating `playbackRate`) —
 *   the speed swings as `base * (1 +/- range)`.
 * - **pitch**: an `OscillatorNode` feeds `stNode.pitch`, so the key swings as
 *   `base * (1 + (2^(semitones/12) - 1) * sin(...))` at audio rate.
 *
 * The speed stage intentionally keeps the key steady: the SoundTouch processor compensates the
 * pitch change of the resampling, exactly like the manual tempo control does.
 */

/** The four adjustable numbers. */
export type WobbleParamKind = "period" | "speedRange" | "semitones";

/** One of the four numbers, its per-track random switch and the interval it draws from. */
export type WobbleParam = {
  /** Used while `random` is off. */
  value: number;
  /** Draw a new value from [min, max] at the start of every track. */
  random: boolean;
  min: number;
  max: number;
};

export type WobbleSetting = {
  enabled: boolean;
  speedEnabled: boolean;
  speedPeriod: WobbleParam;
  speedRange: WobbleParam;
  pitchEnabled: boolean;
  pitchPeriod: WobbleParam;
  pitchSemitones: WobbleParam;
};

/** The numbers that are actually applied to the audio graph, for the current track. */
export type WobbleState = {
  enabled: boolean;
  speedEnabled: boolean;
  speedPeriod: number;
  speedRange: number;
  pitchEnabled: boolean;
  pitchPeriod: number;
  pitchSemitones: number;
};

/** Slider bounds per kind. */
export const WobbleBounds: Record<WobbleParamKind, { min: number; max: number; step: number }> = {
  period: { min: 0.2, max: 10, step: 0.1 },
  speedRange: { min: 0, max: 0.5, step: 0.01 },
  semitones: { min: 0, max: 12, step: 0.1 },
};

/** Default value used when a payload has none. */
const WobbleDefaultValue: Record<WobbleParamKind, number> = {
  period: 2,
  speedRange: 0.15,
  semitones: 1,
};

/** Default interval a random draw uses. */
const WobbleDefaultRandomRange: Record<WobbleParamKind, { min: number; max: number }> = {
  period: { min: 0.5, max: 4 },
  speedRange: { min: 0.05, max: 0.3 },
  semitones: { min: 0.2, max: 2 },
};

export function clampWobbleParam(kind: WobbleParamKind, value: number): number {
  const { min, max } = WobbleBounds[kind];
  if (!Number.isFinite(value)) { return WobbleDefaultValue[kind]; }
  return Math.min(max, Math.max(min, value));
}

/** Rounds to the slider's grid, so typed and dragged values are stored identically. */
export function snapWobbleParam(kind: WobbleParamKind, value: number): number {
  const { step } = WobbleBounds[kind];
  const clamped = clampWobbleParam(kind, value);
  const steps = Math.round(clamped / step);
  const decimals = step >= 0.1 ? 1 : 2;
  return Number((steps * step).toFixed(decimals));
}

/** Readout for the current value, with its unit. */
export function formatWobbleParam(kind: WobbleParamKind, value: number): string {
  const snapped = snapWobbleParam(kind, value);
  if (kind === "period") { return `${snapped.toFixed(1)} s`; }
  if (kind === "speedRange") { return `±${Math.round(snapped * 100)} %`; }
  return `±${snapped.toFixed(1)} st`;
}

/** Editable text for the min/max fields: plain numbers, the unit sits next to them. */
export function formatWobbleParamInput(kind: WobbleParamKind, value: number): string {
  const snapped = snapWobbleParam(kind, value);
  return kind === "speedRange" ? String(Math.round(snapped * 100)) : snapped.toFixed(1);
}

/** Accepts a plain decimal with an optional unit suffix ("2", "2.5 s", "15 %", "1.5 st"). */
const PlainDecimalWithUnit = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:s|st|%|秒|半音)?$/;

export function parseWobbleParamInput(
  kind: WobbleParamKind, text: string,
): number | null {
  if (typeof text !== "string") { return null; }
  const candidate = text.trim().toLowerCase();
  if (!PlainDecimalWithUnit.test(candidate)) { return null; }
  const value = Number(candidate.replace(/(?:s|st|%|秒|半音)$/u, "").trim());
  if (!Number.isFinite(value)) { return null; }
  // The speed range field edits percent, the others edit their own unit.
  const scaled = kind === "speedRange" ? value / 100 : value;
  return snapWobbleParam(kind, scaled);
}

function normalizeParam(kind: WobbleParamKind, value: unknown): WobbleParam {
  const defaults = WobbleDefaultRandomRange[kind];
  const source = typeof value === "number"
    ? { value, random: false }
    : (value ?? {}) as Partial<WobbleParam>;
  const rawMin = Number(source.min);
  const rawMax = Number(source.max);
  let min = snapWobbleParam(kind, Number.isFinite(rawMin) ? rawMin : defaults.min);
  let max = snapWobbleParam(kind, Number.isFinite(rawMax) ? rawMax : defaults.max);
  if (min > max) { [min, max] = [max, min]; }
  return {
    value: snapWobbleParam(kind, Number.isFinite(Number(source.value))
      ? Number(source.value)
      : WobbleDefaultValue[kind]),
    random: source.random === true,
    min,
    max,
  };
}

/** Accepts a stored or partial value and always returns a complete, in-range setting. */
export function normalizeWobbleSetting(
  value: Partial<WobbleSetting> | null | undefined,
): WobbleSetting {
  const source = value ?? {};
  return {
    enabled: source.enabled === true,
    // Payloads that predate the per-stage switches run both stages.
    speedEnabled: source.speedEnabled !== false,
    speedPeriod: normalizeParam("period", source.speedPeriod),
    speedRange: normalizeParam("speedRange", source.speedRange),
    pitchEnabled: source.pitchEnabled !== false,
    pitchPeriod: normalizeParam("period", source.pitchPeriod),
    pitchSemitones: normalizeParam("semitones", source.pitchSemitones),
  };
}

/** A random draw for one parameter, on the slider grid inside [min, max]. */
export function drawWobbleParam(
  kind: WobbleParamKind, param: WobbleParam, random: () => number = Math.random,
): number {
  const span = param.max - param.min;
  if (span <= 0) { return param.min; }
  const draw = Math.min(0.999999, Math.max(0, random()));
  return snapWobbleParam(kind, param.min + draw * span);
}

/** The four numbers to use for a track: fixed values when random is off, fresh draws when on. */
export function resolveWobbleState(
  setting: WobbleSetting, random: () => number = Math.random,
): WobbleState {
  const pick = (kind: WobbleParamKind, param: WobbleParam): number => (
    param.random ? drawWobbleParam(kind, param, random) : snapWobbleParam(kind, param.value)
  );
  return {
    enabled: setting.enabled,
    speedEnabled: setting.speedEnabled,
    speedPeriod: pick("period", setting.speedPeriod),
    speedRange: pick("speedRange", setting.speedRange),
    pitchEnabled: setting.pitchEnabled,
    pitchPeriod: pick("period", setting.pitchPeriod),
    pitchSemitones: pick("semitones", setting.pitchSemitones),
  };
}

/** The speed range the timer should use, or 0 when that stage is off. */
export function effectiveWobbleSpeedRange(state: WobbleState): number {
  if (!state.enabled || !state.speedEnabled) { return 0; }
  return clampWobbleParam("speedRange", state.speedRange);
}

/** The pitch range the LFO should run at, or 0 when that stage is off. */
export function effectiveWobbleSemitones(state: WobbleState): number {
  if (!state.enabled || !state.pitchEnabled) { return 0; }
  return clampWobbleParam("semitones", state.pitchSemitones);
}

/**
 * The speed multiplier at `cycles` turns of the LFO. `range` is the fraction of the base rate,
 * so 0.15 gives 0.85..1.15 and never a negative or zero rate.
 */
export function wobbleSpeedFactor(range: number, cycles: number): number {
  const clamped = clampWobbleParam("speedRange", range);
  return 1 + clamped * Math.sin(2 * Math.PI * cycles);
}

/**
 * Peak deviation added to `stNode.pitch` (a frequency ratio) so the key swings about
 * `semitones` either way around `baseRatio`.
 */
export function wobblePitchAmplitude(baseRatio: number, semitones: number): number {
  const ratio = Number.isFinite(baseRatio) && baseRatio > 0 ? baseRatio : 1;
  return ratio * (Math.pow(2, clampWobbleParam("semitones", semitones) / 12) - 1);
}
