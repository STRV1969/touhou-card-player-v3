import { describe, expect, it } from "vitest";
import {
  clampSineAmplitude,
  clampSineFrequency,
  clampSineVoices,
  DefaultSineAmplitude,
  DefaultSineFrequency,
  DefaultSineSetting,
  DefaultSineVoices,
  effectiveSineDepth,
  effectiveSineVoices,
  formatSineAmplitude,
  formatSineFrequency,
  formatSineVoices,
  MaxSineAmplitude,
  MaxSineFrequency,
  MaxSineVoices,
  MinSineAmplitude,
  MinSineFrequency,
  MinSineVoices,
  normalizeSineSetting,
  snapSineAmplitude,
  snapSineFrequency,
  spectrumNotchFrequency,
  spectrumTransfer,
} from "./sine";

describe("sine setting", () => {
  it("clamps each control to its slider range", () => {
    expect(clampSineFrequency(1)).toBe(MinSineFrequency);
    expect(clampSineFrequency(99999)).toBe(MaxSineFrequency);
    expect(clampSineFrequency(Number.NaN)).toBe(DefaultSineFrequency);

    expect(clampSineAmplitude(-0.5)).toBe(MinSineAmplitude);
    expect(clampSineAmplitude(3)).toBe(MaxSineAmplitude);
    expect(clampSineAmplitude(Number.NaN)).toBe(DefaultSineAmplitude);

    expect(clampSineVoices(0)).toBe(MinSineVoices);
    expect(clampSineVoices(999)).toBe(MaxSineVoices);
    expect(clampSineVoices(23.6)).toBe(24);
    expect(clampSineVoices(Number.NaN)).toBe(DefaultSineVoices);
  });

  it("snaps the continuous controls to the slider grid", () => {
    expect(snapSineFrequency(200.4)).toBe(200);
    expect(snapSineFrequency(200.6)).toBe(201);
    expect(snapSineAmplitude(0.1234)).toBe(0.12);
    expect(snapSineAmplitude(0.5)).toBe(0.5);
  });

  it("formats all three readouts", () => {
    expect(formatSineFrequency(200)).toBe("200 Hz");
    expect(formatSineFrequency(200.4)).toBe("200 Hz");
    expect(formatSineAmplitude(0.5)).toBe("50 %");
    expect(formatSineAmplitude(0)).toBe("0 %");
    expect(formatSineVoices(24)).toBe("24");
  });

  it("gates each stage from the master switch", () => {
    const off: typeof DefaultSineSetting = {
      enabled: false, spectrum: true, timbre: true,
      frequency: 200, amplitude: 0.5, voices: 12,
    };
    const on: typeof DefaultSineSetting = { ...off, enabled: true };
    expect(effectiveSineDepth(off)).toBe(0);
    expect(effectiveSineVoices(off)).toBe(0);
    expect(effectiveSineDepth(on)).toBe(0.5);
    expect(effectiveSineVoices(on)).toBe(12);
  });

  it("gates each stage from its own switch", () => {
    const base: typeof DefaultSineSetting = {
      enabled: true, spectrum: true, timbre: true,
      frequency: 200, amplitude: 0.5, voices: 12,
    };
    expect(effectiveSineDepth({ ...base, spectrum: false })).toBe(0);
    expect(effectiveSineVoices({ ...base, spectrum: false })).toBe(12);
    expect(effectiveSineVoices({ ...base, timbre: false })).toBe(0);
    expect(effectiveSineDepth({ ...base, timbre: false })).toBe(0.5);
    expect(effectiveSineDepth({ ...base, spectrum: false, timbre: false })).toBe(0);
    expect(effectiveSineVoices({ ...base, spectrum: false, timbre: false })).toBe(0);
  });

  it("never boosts: the spectral multiplier stays inside 0..1", () => {
    const samples = [0, 25, 50, 75, 100, 125, 150, 175, 200, 333, 1000, 4000];
    for (const frequency of samples) {
      const multiplier = spectrumTransfer(frequency, 200, 1);
      expect(multiplier).toBeGreaterThanOrEqual(0);
      expect(multiplier).toBeLessThanOrEqual(1);
      expect(spectrumTransfer(frequency, 200, 0)).toBe(1);
    }
  });

  it("puts the spectral notches on the sine's troughs", () => {
    const spacing = 200;
    expect(spectrumTransfer(spectrumNotchFrequency(0, spacing), spacing, 1)).toBeCloseTo(0, 10);
    expect(spectrumTransfer(spectrumNotchFrequency(1, spacing), spacing, 1)).toBeCloseTo(0, 10);
    expect(spectrumTransfer(spacing * 0.25, spacing, 1)).toBeCloseTo(1, 10);
    expect(spectrumTransfer(spectrumNotchFrequency(0, spacing), spacing, 0.5)).toBeCloseTo(0.5, 10);
    expect(spectrumNotchFrequency(1, spacing) - spectrumNotchFrequency(0, spacing)).toBe(spacing);
  });

  it("normalizes stored payloads, falling back field by field", () => {
    expect(normalizeSineSetting(null)).toEqual(DefaultSineSetting);
    expect(normalizeSineSetting({})).toEqual(DefaultSineSetting);
    expect(normalizeSineSetting({ enabled: "yes" as unknown as boolean }))
      .toEqual(DefaultSineSetting);
    // Payloads from before the stage switches existed keep both stages on.
    expect(normalizeSineSetting({ enabled: true, frequency: 201, amplitude: 0.2, voices: 8 }))
      .toEqual({
        enabled: true, spectrum: true, timbre: true,
        frequency: 201, amplitude: 0.2, voices: 8,
      });
    expect(normalizeSineSetting({ enabled: true, spectrum: false, voices: 8 }))
      .toEqual({
        enabled: true, spectrum: false, timbre: true,
        frequency: DefaultSineFrequency, amplitude: DefaultSineAmplitude, voices: 8,
      });
    expect(normalizeSineSetting({ enabled: true, frequency: 5, amplitude: 9, voices: -3 }))
      .toEqual({
        enabled: true,
        spectrum: true,
        timbre: true,
        frequency: MinSineFrequency,
        amplitude: MaxSineAmplitude,
        voices: MinSineVoices,
      });
  });
});
