import { describe, expect, it } from "vitest";
import {
  clampWobbleParam,
  drawWobbleParam,
  effectiveWobbleSemitones,
  effectiveWobbleSpeedRange,
  formatWobbleParam,
  formatWobbleParamInput,
  normalizeWobbleSetting,
  parseWobbleParamInput,
  resolveWobbleState,
  snapWobbleParam,
  wobblePitchAmplitude,
  wobbleSpeedFactor,
} from "./wobble";
import type { WobbleSetting } from "./wobble";

const base: WobbleSetting = {
  enabled: true,
  speedEnabled: true,
  speedPeriod: { value: 2, random: false, min: 0.5, max: 4 },
  speedRange: { value: 0.15, random: false, min: 0.05, max: 0.3 },
  pitchEnabled: true,
  pitchPeriod: { value: 2, random: false, min: 0.5, max: 4 },
  pitchSemitones: { value: 1, random: false, min: 0.2, max: 2 },
};

describe("wobble parameters", () => {
  it("clamps and snaps each kind to its own grid", () => {
    expect(clampWobbleParam("period", 0)).toBe(0.2);
    expect(clampWobbleParam("period", 99)).toBe(10);
    expect(clampWobbleParam("speedRange", 2)).toBe(0.5);
    expect(clampWobbleParam("semitones", -1)).toBe(0);
    expect(snapWobbleParam("period", 2.04)).toBe(2);
    expect(snapWobbleParam("period", 2.06)).toBe(2.1);
    expect(snapWobbleParam("speedRange", 0.123)).toBe(0.12);
    expect(snapWobbleParam("semitones", 1.27)).toBe(1.3);
  });

  it("formats readouts and editable fields", () => {
    expect(formatWobbleParam("period", 2)).toBe("2.0 s");
    expect(formatWobbleParam("speedRange", 0.15)).toBe("±15 %");
    expect(formatWobbleParam("semitones", 1.5)).toBe("±1.5 st");
    expect(formatWobbleParamInput("period", 2)).toBe("2.0");
    expect(formatWobbleParamInput("speedRange", 0.15)).toBe("15");
    expect(formatWobbleParamInput("semitones", 1.5)).toBe("1.5");
  });

  it("parses typed values, including units", () => {
    expect(parseWobbleParamInput("period", "2.5")).toBe(2.5);
    expect(parseWobbleParamInput("period", "2.5 s")).toBe(2.5);
    expect(parseWobbleParamInput("speedRange", "15")).toBe(0.15);
    expect(parseWobbleParamInput("speedRange", "15 %")).toBe(0.15);
    expect(parseWobbleParamInput("semitones", "1.5 st")).toBe(1.5);
    expect(parseWobbleParamInput("period", "60")).toBe(10);
    expect(parseWobbleParamInput("period", "abc")).toBeNull();
    expect(parseWobbleParamInput("period", "")).toBeNull();
    expect(parseWobbleParamInput("semitones", "1.2.3")).toBeNull();
  });
});

describe("wobble random draws", () => {
  it("draws inside the interval, on the grid", () => {
    const param = { value: 1, random: true, min: 1, max: 3 };
    expect(drawWobbleParam("period", param, () => 0)).toBe(1);
    expect(drawWobbleParam("period", param, () => 0.999999)).toBe(3);
    expect(drawWobbleParam("period", param, () => 0.5)).toBe(2);
    const draw = drawWobbleParam("speedRange", { value: 0, random: true, min: 0.1, max: 0.4 }, () => 0.5);
    expect(draw).toBeCloseTo(0.25, 5);
  });

  it("falls back to the minimum when the interval is empty", () => {
    expect(drawWobbleParam("period", { value: 1, random: true, min: 2, max: 2 })).toBe(2);
  });

  it("resolves fixed values when random is off and draws when on", () => {
    const setting: WobbleSetting = {
      ...base,
      speedPeriod: { value: 3, random: false, min: 0.5, max: 4 },
      speedRange: { value: 0.2, random: true, min: 0.1, max: 0.4 },
      pitchPeriod: { value: 1.5, random: false, min: 0.5, max: 4 },
      pitchSemitones: { value: 2, random: true, min: 0.5, max: 3 },
    };
    const state = resolveWobbleState(setting, () => 0);
    expect(state.speedPeriod).toBe(3);
    expect(state.speedRange).toBe(0.1);
    expect(state.pitchPeriod).toBe(1.5);
    expect(state.pitchSemitones).toBe(0.5);
    const other = resolveWobbleState(setting, () => 0.999999);
    expect(other.speedRange).toBe(0.4);
    expect(other.pitchSemitones).toBe(3);
  });

  it("gates each stage from the master and its own switch", () => {
    const state = resolveWobbleState(base);
    expect(effectiveWobbleSpeedRange(state)).toBe(0.15);
    expect(effectiveWobbleSemitones(state)).toBe(1);
    expect(effectiveWobbleSpeedRange({ ...state, enabled: false })).toBe(0);
    expect(effectiveWobbleSemitones({ ...state, enabled: false })).toBe(0);
    expect(effectiveWobbleSpeedRange({ ...state, speedEnabled: false })).toBe(0);
    expect(effectiveWobbleSemitones({ ...state, speedEnabled: false })).toBe(1);
    expect(effectiveWobbleSemitones({ ...state, pitchEnabled: false })).toBe(0);
    expect(effectiveWobbleSpeedRange({ ...state, pitchEnabled: false })).toBe(0.15);
  });
});

describe("wobble normalization", () => {
  it("fills defaults for a missing payload", () => {
    const normalized = normalizeWobbleSetting(null);
    expect(normalized.enabled).toBe(false);
    expect(normalized.speedPeriod.value).toBe(2);
    expect(normalized.speedPeriod.random).toBe(false);
    expect(normalized.speedPeriod.min).toBe(0.5);
    expect(normalized.speedPeriod.max).toBe(4);
  });

  it("upgrades the flat payload from before random ranges existed", () => {
    const normalized = normalizeWobbleSetting({
      enabled: true,
      speedEnabled: false,
      speedPeriod: 3,
      speedRange: 0.2,
      pitchPeriod: 1.5,
      pitchSemitones: 2,
    } as unknown as Partial<WobbleSetting>);
    expect(normalized.enabled).toBe(true);
    expect(normalized.speedEnabled).toBe(false);
    expect(normalized.speedPeriod).toEqual({ value: 3, random: false, min: 0.5, max: 4 });
    expect(normalized.speedRange).toEqual({ value: 0.2, random: false, min: 0.05, max: 0.3 });
    expect(normalized.pitchSemitones).toEqual({ value: 2, random: false, min: 0.2, max: 2 });
  });

  it("orders an inverted interval and clamps it to the slider bounds", () => {
    const normalized = normalizeWobbleSetting({
      speedPeriod: { value: 2, random: true, min: 8, max: 1 },
      semitones: 0,
    } as unknown as Partial<WobbleSetting>);
    expect(normalized.speedPeriod.min).toBe(1);
    expect(normalized.speedPeriod.max).toBe(8);

    const wide = normalizeWobbleSetting({
      speedRange: { value: 0.2, random: true, min: -1, max: 9 },
    } as unknown as Partial<WobbleSetting>);
    expect(wide.speedRange.min).toBe(0);
    expect(wide.speedRange.max).toBe(0.5);
  });
});

describe("wobble maths", () => {
  it("swings the speed around the base rate without stalling", () => {
    expect(wobbleSpeedFactor(0.2, 0)).toBe(1);
    expect(wobbleSpeedFactor(0.2, 0.25)).toBeCloseTo(1.2, 10);
    expect(wobbleSpeedFactor(0.2, 0.75)).toBeCloseTo(0.8, 10);
    expect(wobbleSpeedFactor(0, 0.25)).toBe(1);
    expect(wobbleSpeedFactor(0.5, 0.75)).toBeCloseTo(0.5, 10);
    expect(wobbleSpeedFactor(0.5, 0.75)).toBeGreaterThan(0);
  });

  it("converts a semitone range into a ratio deviation", () => {
    expect(wobblePitchAmplitude(1, 0)).toBe(0);
    expect(wobblePitchAmplitude(1, 12)).toBeCloseTo(1, 10);
    expect(wobblePitchAmplitude(1, 1)).toBeCloseTo(0.059463, 5);
    expect(wobblePitchAmplitude(2, 12)).toBeCloseTo(2, 10);
  });
});
