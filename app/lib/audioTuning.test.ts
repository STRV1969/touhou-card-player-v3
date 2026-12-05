import { describe, expect, it } from "vitest";
import {
  clampPitchSemitones,
  clampTempo,
  formatPitchSemitones,
  formatTempo,
  MaxPitchSemitones,
  MaxTempo,
  MinPitchSemitones,
  MinTempo,
  pickRandomPitchSemitones,
  pickRandomTempo,
  pitchSemitonesToRatio,
} from "./audioTuning";

describe("audio tuning", () => {
  it("clamps tempo independently to the supported range", () => {
    expect(clampTempo(0.25)).toBe(MinTempo);
    expect(clampTempo(2.5)).toBe(MaxTempo);
    expect(clampTempo(1.25)).toBe(1.25);
    expect(clampTempo(Number.NaN)).toBe(1);
  });

  it("clamps pitch to one octave in either direction", () => {
    expect(clampPitchSemitones(-99)).toBe(MinPitchSemitones);
    expect(clampPitchSemitones(99)).toBe(MaxPitchSemitones);
    expect(clampPitchSemitones(-3)).toBe(-3);
    expect(clampPitchSemitones(Number.NaN)).toBe(0);
  });

  it("converts semitones to the ratio used by stNode.pitch", () => {
    expect(pitchSemitonesToRatio(0)).toBe(1);
    expect(pitchSemitonesToRatio(12)).toBeCloseTo(2, 12);
    expect(pitchSemitonesToRatio(-12)).toBeCloseTo(0.5, 12);
    expect(pitchSemitonesToRatio(7)).toBeCloseTo(1.498307, 5);
  });

  it("formats both controls for the readout", () => {
    expect(formatTempo(1)).toBe("1.00x");
    expect(formatTempo(2)).toBe("2.00x");
    expect(formatPitchSemitones(0)).toBe("0 st");
    expect(formatPitchSemitones(3)).toBe("+3 st");
    expect(formatPitchSemitones(-2)).toBe("-2 st");
  });

  it("picks random tuning inside the supported ranges", () => {
    expect(pickRandomTempo(() => 0)).toBe(MinTempo);
    expect(pickRandomTempo(() => 0.999999)).toBe(MaxTempo);
    expect(pickRandomPitchSemitones(() => 0)).toBe(MinPitchSemitones);
    expect(pickRandomPitchSemitones(() => 0.999999)).toBe(MaxPitchSemitones);
    expect(pickRandomTempo(() => 0.5)).toBe(1.25);
    expect(pickRandomPitchSemitones(() => 0.5)).toBe(0);
  });
});
