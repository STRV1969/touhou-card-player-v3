/**
 * Drives the real `public/sine-timbre-processor.js`: a pure sine must survive as a sine at the
 * same level, a two-tone chord must come out as those two tones and nothing in between, one
 * voice must keep only the loudest partial, and zero voices must be a bit-exact passthrough.
 */

import { describe, expect, it } from "vitest";
import { loadWorklet, rms, toneAmplitude } from "../test/workletHarness";

const SampleRate = 48000;
const Block = 128;
const BinWidth = SampleRate / 2048;

const { constructor: SineTimbre, registeredNames } = loadWorklet(
  new URL("../../public/sine-timbre-processor.js", import.meta.url),
  "SineTimbreProcessor",
  SampleRate,
);

type Tone = { hz: number; amplitude: number };

function run(tones: Tone[], voices: number, seconds = 1): Float32Array {
  const processor = new SineTimbre();
  const total = Math.floor(SampleRate * seconds);
  const input = new Float32Array(total);
  for (const tone of tones) {
    for (let index = 0; index < total; index += 1) {
      input[index] += tone.amplitude * Math.sin((2 * Math.PI * tone.hz * index) / SampleRate);
    }
  }

  const output = new Float32Array(total);
  for (let start = 0; start < total; start += Block) {
    const frames = Math.min(Block, total - start);
    const out = [new Float32Array(frames)];
    processor.process(
      [[input.subarray(start, start + frames)]],
      [out],
      { voices: new Float32Array([voices]) },
    );
    output.set(out[0], start);
  }
  return output;
}

/** Skips the STFT latency at the start and the analysis tail at the end. */
const From = 8192;
const To = 46000;

describe("sine timbre processor", () => {
  it("registers itself", () => {
    expect(registeredNames).toContain("sine-timbre");
  });

  it("is a bit-exact passthrough with zero voices", () => {
    const tone = BinWidth * 19;
    const processor = new SineTimbre();
    const total = 4096;
    const input = new Float32Array(total);
    for (let index = 0; index < total; index += 1) {
      input[index] = Math.sin((2 * Math.PI * tone * index) / SampleRate);
    }
    const output = new Float32Array(total);
    for (let start = 0; start < total; start += Block) {
      const frames = Math.min(Block, total - start);
      const out = [new Float32Array(frames)];
      processor.process(
        [[input.subarray(start, start + frames)]],
        [out],
        { voices: new Float32Array([0]) },
      );
      output.set(out[0], start);
    }
    expect(Array.from(output)).toEqual(Array.from(input));
  });

  it("resynthesises a single tone with its level intact", () => {
    const hz = BinWidth * 19; // exactly on a bin, so the output frequency is exact
    const output = run([{ hz, amplitude: 0.5 }], 24);
    const measured = toneAmplitude(output, From, To, hz, SampleRate);
    expect(measured).toBeGreaterThan(0.42);
    expect(measured).toBeLessThan(0.58);
    // Everything that is not the tone should be gone.
    expect(toneAmplitude(output, From, To, hz * 1.5, SampleRate)).toBeLessThan(0.01);
  });

  it("keeps a two-tone chord and drops what lies between the tones", () => {
    const low = BinWidth * 19; // 445.3 Hz
    const high = BinWidth * 28; // 656.3 Hz
    const output = run(
      [{ hz: low, amplitude: 0.4 }, { hz: high, amplitude: 0.2 }],
      24,
    );
    expect(toneAmplitude(output, From, To, low, SampleRate)).toBeGreaterThan(0.32);
    expect(toneAmplitude(output, From, To, low, SampleRate)).toBeLessThan(0.48);
    expect(toneAmplitude(output, From, To, high, SampleRate)).toBeGreaterThan(0.15);
    expect(toneAmplitude(output, From, To, high, SampleRate)).toBeLessThan(0.25);
    // Nothing was played between the two partials.
    expect(toneAmplitude(output, From, To, BinWidth * 24, SampleRate)).toBeLessThan(0.02);
  });

  it("keeps only the loudest partial with a single voice", () => {
    const low = BinWidth * 19;
    const high = BinWidth * 28;
    const output = run(
      [{ hz: low, amplitude: 0.3 }, { hz: high, amplitude: 0.05 }],
      1,
    );
    expect(toneAmplitude(output, From, To, low, SampleRate)).toBeGreaterThan(0.24);
    expect(toneAmplitude(output, From, To, high, SampleRate)).toBeLessThan(0.01);
  });

  it("keeps the overall level close to the input", () => {
    const tones = [
      { hz: BinWidth * 8, amplitude: 0.2 },
      { hz: BinWidth * 19, amplitude: 0.15 },
      { hz: BinWidth * 31, amplitude: 0.1 },
    ];
    const output = run(tones, 32);
    const centered = rms(output, From, To);
    const inputRms = Math.sqrt(
      0.2 ** 2 / 2 + 0.15 ** 2 / 2 + 0.1 ** 2 / 2,
    );
    expect(centered).toBeGreaterThan(inputRms * 0.7);
    expect(centered).toBeLessThan(inputRms * 1.3);
  });
});
