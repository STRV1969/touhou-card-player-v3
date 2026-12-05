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
  parsePitchInput,
  parseTempoInput,
  pickRandomPitchSemitones,
  pickRandomTempo,
  pitchSemitonesToRatio,
  snapPitchSemitones,
  snapTempo,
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

  it("snaps both controls to their fine slider grid", () => {
    expect(snapTempo(1.234)).toBe(1.23);
    expect(snapTempo(1.235)).toBe(1.24);
    expect(snapTempo(3)).toBe(MaxTempo);
    expect(snapPitchSemitones(2.04)).toBe(2);
    expect(snapPitchSemitones(2.06)).toBe(2.1);
    expect(snapPitchSemitones(-2.5)).toBe(-2.5);
    expect(snapPitchSemitones(-99)).toBe(MinPitchSemitones);
  });

  it("parses a typed tempo, clamping anything out of range", () => {
    expect(parseTempoInput("1.2")).toBe(1.2);
    expect(parseTempoInput("1.2x")).toBe(1.2);
    expect(parseTempoInput(" 1.25 ")).toBe(1.25);
    expect(parseTempoInput("+1.5")).toBe(1.5);
    expect(parseTempoInput("1.234")).toBe(1.23);
    expect(parseTempoInput("5")).toBe(MaxTempo);
    expect(parseTempoInput("0.1")).toBe(MinTempo);
    expect(parseTempoInput("-2")).toBe(MinTempo);
  });

  it("ignores a tempo that is not a number", () => {
    expect(parseTempoInput("")).toBeNull();
    expect(parseTempoInput("   ")).toBeNull();
    expect(parseTempoInput("abc")).toBeNull();
    expect(parseTempoInput("1.2.3")).toBeNull();
    expect(parseTempoInput("0x10")).toBeNull();
    expect(parseTempoInput("1e3")).toBeNull();
    expect(parseTempoInput("+")).toBeNull();
    expect(parseTempoInput(".")).toBeNull();
    expect(parseTempoInput("x")).toBeNull();
  });

  it("parses a typed pitch, clamping anything out of range", () => {
    expect(parsePitchInput("3")).toBe(3);
    expect(parsePitchInput("+3")).toBe(3);
    expect(parsePitchInput("-3")).toBe(-3);
    expect(parsePitchInput("-2.5")).toBe(-2.5);
    expect(parsePitchInput("3 st")).toBe(3);
    expect(parsePitchInput("2.04")).toBe(2);
    expect(parsePitchInput("2.06")).toBe(2.1);
    expect(parsePitchInput("20")).toBe(MaxPitchSemitones);
    expect(parsePitchInput("-20")).toBe(MinPitchSemitones);
  });

  it("ignores a pitch that is not a number", () => {
    expect(parsePitchInput("")).toBeNull();
    expect(parsePitchInput("st")).toBeNull();
    expect(parsePitchInput("two")).toBeNull();
    expect(parsePitchInput("--1")).toBeNull();
  });
});
