/**
 * Test harness for the AudioWorklet DSP files in `public/`.
 *
 * Those files are classic scripts that only need `AudioWorkletProcessor`, `registerProcessor`
 * and `sampleRate`, so a minimal stand-in for those globals is enough to instantiate and drive
 * the real processor from Node. That keeps the shipped DSP and the tested DSP the same code.
 */

import { readFileSync } from "node:fs";

export type WorkletProcessorInstance = {
  process: (
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ) => boolean;
};

export type WorkletProcessorConstructor = new () => WorkletProcessorInstance;

export type LoadedWorklet = {
  constructor: WorkletProcessorConstructor;
  registeredNames: string[];
};

export function loadWorklet(
  fileUrl: string | URL,
  exportedName: string,
  sampleRate: number,
): LoadedWorklet {
  const source = readFileSync(fileUrl, "utf8");
  const factory = new Function(
    "AudioWorkletProcessor",
    "registerProcessor",
    "sampleRate",
    `${source}\nreturn ${exportedName};`,
  ) as (
    base: unknown,
    register: (name: string, ctor: unknown) => void,
    rate: number,
  ) => WorkletProcessorConstructor;

  const registeredNames: string[] = [];
  const BaseProcessor = class {
    port = { postMessage: () => undefined, onmessage: null };
  };
  const constructor = factory(
    BaseProcessor,
    (name) => { registeredNames.push(name); },
    sampleRate,
  );
  return { constructor, registeredNames };
}

/** Amplitude of the `hz` component of a buffer, by correlation over [from, to). */
export function toneAmplitude(
  samples: Float32Array, from: number, to: number, hz: number, sampleRate: number,
): number {
  let real = 0;
  let imaginary = 0;
  for (let index = from; index < to; index += 1) {
    const phase = (2 * Math.PI * hz * index) / sampleRate;
    real += samples[index] * Math.cos(phase);
    imaginary += samples[index] * Math.sin(phase);
  }
  const length = Math.max(1, to - from);
  return (2 * Math.sqrt(real * real + imaginary * imaginary)) / length;
}

export function rms(samples: Float32Array, from: number, to: number): number {
  let sum = 0;
  for (let index = from; index < to; index += 1) { sum += samples[index] * samples[index]; }
  return Math.sqrt(sum / Math.max(1, to - from));
}
