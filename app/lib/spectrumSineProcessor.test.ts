/**
 * Runs the real `public/spectrum-sine-processor.js` in Node, against a minimal stand-in for
 * the AudioWorklet globals, so the FFT, the overlap-add and the measured comb can be checked
 * instead of trusted. A sine at a comb trough must disappear; a sine at a crest must survive
 * untouched; depth 0 must be a bit-exact passthrough with no latency.
 */

import { describe, expect, it } from "vitest";
import {
  spectrumNotchFrequency,
  spectrumTransfer,
} from "./sine";
import { loadWorklet, rms } from "../test/workletHarness";

const SAMPLE_RATE = 48000;
const BLOCK = 128;

const { constructor: Processor, registeredNames } = loadWorklet(
  new URL("../../public/spectrum-sine-processor.js", import.meta.url),
  "SpectrumSineProcessor",
  SAMPLE_RATE,
);
expect(registeredNames).toContain("spectrum-sine");

/** Feeds `toneHz` through a fresh processor and returns input and output buffers. */
function run(
  toneHz: number, spacingHz: number, depth: number, seconds = 1,
): { input: Float32Array; output: Float32Array } {
  const processor = new Processor();
  const total = Math.floor(SAMPLE_RATE * seconds);
  const input = new Float32Array(total);
  for (let index = 0; index < total; index += 1) {
    input[index] = Math.sin((2 * Math.PI * toneHz * index) / SAMPLE_RATE);
  }

  const output = new Float32Array(total);
  for (let start = 0; start < total; start += BLOCK) {
    const frames = Math.min(BLOCK, total - start);
    const inputBlock = [input.subarray(start, start + frames)];
    const outputBlock = [new Float32Array(frames)];
    processor.process(
      [inputBlock],
      [outputBlock],
      { depth: new Float32Array([depth]), spacing: new Float32Array([spacingHz]) },
    );
    output.set(outputBlock[0], start);
  }
  return { input, output };
}

/** Skips the STFT latency at the start and the tail of a 1 s run. */
function measuredGain(toneHz: number, spacingHz: number, depth: number): number {
  const { input, output } = run(toneHz, spacingHz, depth);
  const from = 4096;
  const to = input.length - 1024;
  return rms(output, from, to) / rms(input, from, to);
}

// 48 kHz / 2048 puts bin centres every 23.4375 Hz, so these tones land exactly on bins and
// their energy cannot leak around a notch.
const BinWidth = SAMPLE_RATE / 2048;
const Spacing = BinWidth * 8; // 187.5 Hz; a trough sits on bin 6 and a crest on bin 2.

describe("spectrum sine processor", () => {
  it("is a bit-exact, latency-free passthrough at depth 0", () => {
    const { input, output } = run(BinWidth * 2, Spacing, 0);
    expect(output.length).toBe(input.length);
    for (let index = 0; index < input.length; index += 1) {
      expect(output[index]).toBe(input[index]);
    }
  });

  it("cuts a tone that sits on a comb trough by more than 20 dB", () => {
    const trough = spectrumNotchFrequency(0, Spacing); // bin 6
    expect(trough).toBeCloseTo(BinWidth * 6, 9);
    // A bin-wide notch cannot erase a Hann-windowed tone completely: the neighbours the
    // window spreads it into are only partly attenuated, which leaves about -30 dB here.
    expect(measuredGain(trough, Spacing, 1)).toBeLessThan(0.05);
  });

  it("leaves a tone on a comb crest untouched", () => {
    const crest = Spacing * 0.25; // bin 2
    expect(crest).toBeCloseTo(BinWidth * 2, 9);
    expect(measuredGain(crest, Spacing, 1)).toBeGreaterThan(0.95);
    expect(measuredGain(crest, Spacing, 1)).toBeLessThan(1.02);
  });

  it("follows the documented curve at half depth", () => {
    const trough = spectrumNotchFrequency(0, Spacing);
    const expected = spectrumTransfer(trough, Spacing, 0.5);
    expect(expected).toBeCloseTo(0.5, 10);
    const measured = measuredGain(trough, Spacing, 0.5);
    expect(measured).toBeGreaterThan(0.47);
    expect(measured).toBeLessThan(0.57);
  });

  it("moves the notches when the spacing changes", () => {
    const spacing = BinWidth * 4; // 93.75 Hz: half the previous spacing
    const trough = spectrumNotchFrequency(0, spacing); // bin 3
    expect(trough).toBeCloseTo(BinWidth * 3, 9);
    expect(measuredGain(trough, spacing, 1)).toBeLessThan(0.15);
    // Bin 5 is a crest of the new comb, so the tone there comes through.
    expect(measuredGain(BinWidth * 5, spacing, 1)).toBeGreaterThan(0.9);
  });
});

