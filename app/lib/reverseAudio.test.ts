import { describe, expect, it } from "vitest";
import { encodeWav, reverseChannels, swapPositionForReverse } from "./reverseAudio";

/** Reads a WAV blob back into a header view plus interleaved samples. */
async function readWav(blob: Blob) {
  const buffer = await blob.arrayBuffer();
  const view = new DataView(buffer);
  const ascii = (offset: number, length: number) => {
    let text = "";
    for (let index = 0; index < length; index += 1) {
      text += String.fromCharCode(view.getUint8(offset + index));
    }
    return text;
  };
  const samples: number[] = [];
  for (let offset = 44; offset + 1 < buffer.byteLength; offset += 2) {
    samples.push(view.getInt16(offset, true));
  }
  return {
    riff: ascii(0, 4),
    wave: ascii(8, 4),
    dataBytes: view.getUint32(40, true),
    channels: view.getUint16(22, true),
    sampleRate: view.getUint32(24, true),
    bits: view.getUint16(34, true),
    byteLength: buffer.byteLength,
    samples,
  };
}

describe("reverse audio", () => {
  it("flips every channel in place", () => {
    const left = new Float32Array([0.1, 0.2, 0.3]);
    const right = new Float32Array([-0.1, -0.2, -0.3]);
    reverseChannels([left, right]);
    expect(left[0]).toBeCloseTo(0.3, 5);
    expect(left[1]).toBeCloseTo(0.2, 5);
    expect(left[2]).toBeCloseTo(0.1, 5);
    expect(right[0]).toBeCloseTo(-0.3, 5);
    expect(right[1]).toBeCloseTo(-0.2, 5);
    expect(right[2]).toBeCloseTo(-0.1, 5);
  });

  it("writes a stereo 16-bit WAV header", async () => {
    const wav = await readWav(encodeWav(
      [new Float32Array([0, 0.5]), new Float32Array([0, -0.5])],
      44100,
    ));
    expect(wav.riff).toBe("RIFF");
    expect(wav.wave).toBe("WAVE");
    expect(wav.channels).toBe(2);
    expect(wav.sampleRate).toBe(44100);
    expect(wav.bits).toBe(16);
    expect(wav.dataBytes).toBe(2 * 2 * 2);
    expect(wav.byteLength).toBe(44 + 8);
  });

  it("interleaves the channels and clamps out-of-range samples", async () => {
    const wav = await readWav(encodeWav(
      [new Float32Array([0.25, 2]), new Float32Array([-0.25, -2])],
      48000,
    ));
    // frame 0: left 0.25, right -0.25; frame 1: both clamped to full scale.
    expect(wav.samples[0]).toBeGreaterThan(8000);
    expect(wav.samples[1]).toBeLessThan(-8000);
    expect(wav.samples[2]).toBe(0x7fff);
    expect(wav.samples[3]).toBe(-0x8000);
  });

  it("falls back to a single channel when none is given", async () => {
    const wav = await readWav(encodeWav([], 44100));
    expect(wav.channels).toBe(1);
    expect(wav.dataBytes).toBe(0);
    expect(wav.byteLength).toBe(44);
  });

  it("mirrors the position when switching direction", () => {
    expect(swapPositionForReverse(0, 100)).toBe(100);
    expect(swapPositionForReverse(30, 100)).toBe(70);
    expect(swapPositionForReverse(100, 100)).toBe(0);
    expect(swapPositionForReverse(-5, 100)).toBe(100);
    expect(swapPositionForReverse(120, 100)).toBe(0);
    // No usable duration: start from the beginning rather than seek to NaN.
    expect(swapPositionForReverse(10, Number.NaN)).toBe(0);
    expect(swapPositionForReverse(10, 0)).toBe(0);
  });
});
