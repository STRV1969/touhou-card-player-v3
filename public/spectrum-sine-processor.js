/**
 * Spectrum-sine shaper.
 *
 * Multiplies the spectrum of the input by a sine wave over frequency, i.e. a periodic notch
 * comb that follows the music instead of adding a tone to it:
 *
 *   gain(f) = 1 - depth + depth * (0.5 + 0.5 * sin(2 * pi * f / spacing))
 *
 * `spacing` is the frequency distance between two notches, so the spectrum is multiplied by
 * one full sine cycle every `spacing` Hz; `depth` is how far the multiplier swings (0 leaves
 * the signal untouched, 1 swings all the way from 0 to 1). The curve never boosts.
 *
 * Implementation: a short-time Fourier transform with Hann analysis and synthesis windows at
 * 50 % overlap. The product of the two sqrt-Hann windows is a Hann window, whose overlap-add
 * sums to exactly 1, so the reconstruction is unity gain where the multiplier is 1.
 *
 * With depth = 0 the node is a plain passthrough: no latency, no FFT cost. Enabling it starts
 * the STFT, which delays the output by FFT_SIZE / 2 samples (~21 ms at 48 kHz).
 *
 * This file is served from public/ as a self-contained module: an AudioWorklet cannot import
 * from the app bundle, so the DSP lives here rather than next to its TypeScript caller.
 */

const FFT_SIZE = 2048;
const HOP_SIZE = FFT_SIZE / 2;
const MIN_DEPTH = 0.0005;

function wrapIndex(index) {
  return index >= FFT_SIZE ? index - FFT_SIZE : index;
}

class SpectrumSineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: "depth",
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        // The notch spacing in Hz: one sine cycle of the multiplier per this many Hz.
        name: "spacing",
        defaultValue: 200,
        minValue: 1,
        maxValue: 20000,
        automationRate: "k-rate",
      },
    ];
  }

  constructor() {
    super();
    this.active = false;
    this.channels = [];
    this.gainCurve = new Float32Array(FFT_SIZE / 2 + 1);
    this.gainDepth = -1;
    this.gainSpacing = -1;

    this.bitReverse = new Uint16Array(FFT_SIZE);
    let bitCount = 0;
    while ((1 << bitCount) < FFT_SIZE) { bitCount += 1; }
    for (let index = 0; index < FFT_SIZE; index += 1) {
      let reversed = 0;
      let value = index;
      for (let bit = 0; bit < bitCount; bit += 1) {
        reversed = (reversed << 1) | (value & 1);
        value >>= 1;
      }
      this.bitReverse[index] = reversed;
    }

    this.cosTable = new Float32Array(FFT_SIZE / 2);
    this.sinTable = new Float32Array(FFT_SIZE / 2);
    for (let index = 0; index < FFT_SIZE / 2; index += 1) {
      const angle = (2 * Math.PI * index) / FFT_SIZE;
      this.cosTable[index] = Math.cos(angle);
      this.sinTable[index] = Math.sin(angle);
    }

    // sqrt-Hann: analysis * synthesis is a Hann window, which overlaps to unity at 50 %.
    this.window = new Float32Array(FFT_SIZE);
    for (let index = 0; index < FFT_SIZE; index += 1) {
      this.window[index] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * index) / FFT_SIZE));
    }
  }

  channelState(channel) {
    let state = this.channels[channel];
    if (!state) {
      state = {
        accumulation: new Float32Array(FFT_SIZE),
        pending: new Float32Array(HOP_SIZE),
        pendingCount: 0,
        output: new Float32Array(FFT_SIZE),
        outputIndex: 0,
        real: new Float32Array(FFT_SIZE),
        imaginary: new Float32Array(FFT_SIZE),
      };
      this.channels[channel] = state;
    }
    return state;
  }

  resetState() {
    for (const state of this.channels) {
      if (!state) { continue; }
      state.accumulation.fill(0);
      state.pending.fill(0);
      state.pendingCount = 0;
      state.output.fill(0);
      state.outputIndex = 0;
    }
  }

  /** Rebuilds the per-bin multiplier, only when a parameter actually moved. */
  buildGainCurve(depth, spacing) {
    if (depth === this.gainDepth && spacing === this.gainSpacing) {
      return this.gainCurve;
    }
    this.gainDepth = depth;
    this.gainSpacing = spacing;
    const binWidth = sampleRate / FFT_SIZE;
    const offset = 1 - depth;
    for (let bin = 0; bin <= FFT_SIZE / 2; bin += 1) {
      const frequency = bin * binWidth;
      this.gainCurve[bin] = offset
        + depth * (0.5 + 0.5 * Math.sin((2 * Math.PI * frequency) / spacing));
    }
    return this.gainCurve;
  }

  fft(real, imaginary, inverse) {
    const N = FFT_SIZE;
    const bitReverse = this.bitReverse;
    for (let index = 0; index < N; index += 1) {
      const target = bitReverse[index];
      if (target > index) {
        let swap = real[index];
        real[index] = real[target];
        real[target] = swap;
        swap = imaginary[index];
        imaginary[index] = imaginary[target];
        imaginary[target] = swap;
      }
    }

    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1;
      const tableStep = N / size;
      for (let start = 0; start < N; start += size) {
        for (let k = 0; k < half; k += 1) {
          const tableIndex = k * tableStep;
          const cos = this.cosTable[tableIndex];
          const sin = this.sinTable[tableIndex];
          const wr = cos;
          const wi = inverse ? sin : -sin;
          const lower = start + k;
          const upper = lower + half;
          const tr = real[upper] * wr - imaginary[upper] * wi;
          const ti = real[upper] * wi + imaginary[upper] * wr;
          real[upper] = real[lower] - tr;
          imaginary[upper] = imaginary[lower] - ti;
          real[lower] += tr;
          imaginary[lower] += ti;
        }
      }
    }

    if (inverse) {
      const scale = 1 / N;
      for (let index = 0; index < N; index += 1) {
        real[index] *= scale;
        imaginary[index] *= scale;
      }
    }
  }

  /** Windows the newest hop into the analysis frame, filters it and overlap-adds it back. */
  renderFrame(state) {
    const N = FFT_SIZE;
    const window = this.window;
    const gain = this.buildGainCurve(this.frameDepth, this.frameSpacing);

    state.accumulation.copyWithin(0, HOP_SIZE);
    state.accumulation.set(state.pending, N - HOP_SIZE);

    for (let index = 0; index < N; index += 1) {
      state.real[index] = state.accumulation[index] * window[index];
      state.imaginary[index] = 0;
    }

    this.fft(state.real, state.imaginary, false);

    // DC and Nyquist are their own mirror image; the rest of the bins come in pairs.
    state.real[0] *= gain[0];
    state.imaginary[0] *= gain[0];
    state.real[N / 2] *= gain[N / 2];
    state.imaginary[N / 2] *= gain[N / 2];
    for (let bin = 1; bin < N / 2; bin += 1) {
      const multiplier = gain[bin];
      state.real[bin] *= multiplier;
      state.imaginary[bin] *= multiplier;
      const mirror = N - bin;
      state.real[mirror] *= multiplier;
      state.imaginary[mirror] *= multiplier;
    }

    this.fft(state.real, state.imaginary, true);

    let index = state.outputIndex;
    for (let frameIndex = 0; frameIndex < N; frameIndex += 1) {
      state.output[index] += state.real[frameIndex] * window[frameIndex];
      index = wrapIndex(index + 1);
    }
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) { return true; }

    const inputChannels = input ? input.length : 0;
    const outputChannels = output.length;
    const depth = Math.min(1, Math.max(0, parameters.depth[0]));
    const spacing = Math.max(1, parameters.spacing[0]);
    const active = depth > MIN_DEPTH;

    if (!active) {
      if (this.active) { this.active = false; }
      for (let channel = 0; channel < outputChannels; channel += 1) {
        const source = channel < inputChannels ? input[channel] : null;
        if (source) { output[channel].set(source); } else { output[channel].fill(0); }
      }
      return true;
    }

    if (!this.active) {
      // Entering the FFT path: start from silence rather than the audio of an older run.
      this.resetState();
      this.active = true;
    }

    this.frameDepth = depth;
    this.frameSpacing = spacing;

    for (let channel = 0; channel < outputChannels; channel += 1) {
      const source = channel < inputChannels ? input[channel] : null;
      const destination = output[channel];
      const state = this.channelState(channel);
      const length = destination.length;
      for (let index = 0; index < length; index += 1) {
        const sample = state.output[state.outputIndex];
        state.output[state.outputIndex] = 0;
        state.outputIndex = wrapIndex(state.outputIndex + 1);
        destination[index] = sample;
        state.pending[state.pendingCount] = source ? source[index] : 0;
        state.pendingCount += 1;
        if (state.pendingCount === HOP_SIZE) {
          this.renderFrame(state);
          state.pendingCount = 0;
        }
      }
    }

    return true;
  }
}

registerProcessor("spectrum-sine", SpectrumSineProcessor);
