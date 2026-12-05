/**
 * Sine timbre.
 *
 * Re-synthesises the incoming music as a bank of pure sine waves: every STFT frame is reduced
 * to its strongest spectral peaks (up to `voices` of them, found by parabolic interpolation of
 * the magnitude spectrum), and those partials are re-rendered as sinusoids and overlap-added.
 * The result keeps the melody, harmony and rhythm of the original but has a sine-wave timbre,
 * because all of the original harmonics/noise that were not picked as peaks are simply gone.
 *
 *   analysis:  sqrt-Hann window, 50 % overlap, 2048-point FFT
 *   synthesis: the partials of one frame are summed and faded with a Hann window, whose
 *              overlap-add at 50 % is exactly 1, so the level of a surviving partial is kept
 *
 * `voices` = 0 bypasses the node completely: no latency, no FFT cost. Any positive value starts
 * the STFT, which delays the output by FFT_SIZE / 2 samples (~21 ms at 48 kHz).
 *
 * Self-contained by necessity: an AudioWorklet cannot import from the app bundle, so the DSP
 * lives here rather than next to its TypeScript caller.
 */

const FFT_SIZE = 2048;
const HOP_SIZE = FFT_SIZE / 2;
const MAX_VOICES = 64;
const MAX_PEAKS = 256;
/** Peaks more than ~55 dB below the frame's loudest partial are treated as noise. */
const RELATIVE_FLOOR = 0.0018;

function wrapIndex(index) {
  return index >= FFT_SIZE ? index - FFT_SIZE : index;
}

class SineTimbreProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: "voices",
        defaultValue: 0,
        minValue: 0,
        maxValue: MAX_VOICES,
        automationRate: "k-rate",
      },
    ];
  }

  constructor() {
    super();
    this.active = false;
    this.channels = [];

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

    // Analysis is sqrt-Hann; synthesis is its square (a Hann), whose 50 % overlap sums to 1.
    this.analysisWindow = new Float32Array(FFT_SIZE);
    this.synthesisWindow = new Float32Array(FFT_SIZE);
    let windowSum = 0;
    for (let index = 0; index < FFT_SIZE; index += 1) {
      const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / FFT_SIZE);
      const analysis = Math.sqrt(hann);
      this.analysisWindow[index] = analysis;
      this.synthesisWindow[index] = hann;
      windowSum += analysis;
    }
    // A sinusoid of amplitude A peaks at |X| = A * windowSum / 2 in the analysis frame.
    this.amplitudeScale = 2 / windowSum;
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
        magnitudes: new Float32Array(FFT_SIZE / 2 + 1),
        peakBins: new Uint16Array(MAX_PEAKS),
        peakMagnitudes: new Float32Array(MAX_PEAKS),
        remaining: new Float32Array(MAX_PEAKS),
        chosenBins: new Uint16Array(MAX_VOICES),
        chosenMagnitudes: new Float32Array(MAX_VOICES),
        chosenCount: 0,
        frame: new Float32Array(FFT_SIZE),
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

  /** Fills `chosen*` with the `voices` loudest local maxima of the current frame. */
  pickPeaks(state, voices) {
    const half = FFT_SIZE / 2;
    const real = state.real;
    const imaginary = state.imaginary;
    const magnitudes = state.magnitudes;
    let loudest = 0;
    for (let bin = 1; bin < half; bin += 1) {
      const re = real[bin];
      const im = imaginary[bin];
      const magnitude = Math.sqrt(re * re + im * im);
      magnitudes[bin] = magnitude;
      if (magnitude > loudest) { loudest = magnitude; }
    }
    if (loudest <= 0) {
      state.chosenCount = 0;
      return;
    }

    const floor = loudest * RELATIVE_FLOOR;
    let count = 0;
    for (let bin = 2; bin < half - 1; bin += 1) {
      const magnitude = magnitudes[bin];
      if (magnitude < floor) { continue; }
      if (magnitude > magnitudes[bin - 1] && magnitude >= magnitudes[bin + 1]) {
        if (count < MAX_PEAKS) {
          state.peakBins[count] = bin;
          state.peakMagnitudes[count] = magnitude;
          count += 1;
        }
      }
    }

    const keep = Math.min(voices, count);
    for (let index = 0; index < count; index += 1) {
      state.remaining[index] = state.peakMagnitudes[index];
    }
    for (let voice = 0; voice < keep; voice += 1) {
      let best = -1;
      let bestMagnitude = -1;
      for (let index = 0; index < count; index += 1) {
        if (state.remaining[index] > bestMagnitude) {
          bestMagnitude = state.remaining[index];
          best = index;
        }
      }
      if (best < 0) { break; }
      state.remaining[best] = -1;
      state.chosenBins[voice] = state.peakBins[best];
      state.chosenMagnitudes[voice] = bestMagnitude;
    }
    state.chosenCount = keep;
  }

  /** Renders the picked partials over one frame and overlap-adds them into the output. */
  renderFrame(state) {
    const N = FFT_SIZE;
    const frame = state.frame;
    frame.fill(0);

    for (let voice = 0; voice < state.chosenCount; voice += 1) {
      const bin = state.chosenBins[voice];
      const magnitude = state.chosenMagnitudes[voice];
      const left = state.magnitudes[bin - 1] || 0;
      const right = state.magnitudes[bin + 1] || 0;
      const denominator = left - 2 * magnitude + right;
      let delta = 0;
      if (denominator !== 0) {
        delta = (0.5 * (left - right)) / denominator;
        if (delta > 0.5) { delta = 0.5; }
        if (delta < -0.5) { delta = -0.5; }
      }
      const frequency = ((bin + delta) * sampleRate) / N;
      const amplitude = this.amplitudeScale * magnitude / (1 - 0.5 * delta * delta);
      // A sine's DFT bin carries its phase shifted by -pi/2.
      const phase = Math.atan2(state.imaginary[bin], state.real[bin]) + Math.PI / 2;

      const step = (2 * Math.PI * frequency) / sampleRate;
      const stepCos = Math.cos(step);
      const stepSin = Math.sin(step);
      let cos = Math.cos(phase);
      let sin = Math.sin(phase);
      for (let n = 0; n < N; n += 1) {
        frame[n] += amplitude * sin;
        const nextCos = cos * stepCos - sin * stepSin;
        sin = sin * stepCos + cos * stepSin;
        cos = nextCos;
      }
    }

    const window = this.synthesisWindow;
    let index = state.outputIndex;
    for (let n = 0; n < N; n += 1) {
      state.output[index] += frame[n] * window[n];
      index = wrapIndex(index + 1);
    }
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) { return true; }

    const inputChannels = input ? input.length : 0;
    const outputChannels = output.length;
    const voices = Math.max(0, Math.min(MAX_VOICES, Math.round(parameters.voices[0])));

    if (voices === 0) {
      this.active = false;
      for (let channel = 0; channel < outputChannels; channel += 1) {
        const source = channel < inputChannels ? input[channel] : null;
        if (source) { output[channel].set(source); } else { output[channel].fill(0); }
      }
      return true;
    }

    if (!this.active) {
      this.resetState();
      this.active = true;
    }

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
          state.accumulation.copyWithin(0, HOP_SIZE);
          state.accumulation.set(state.pending, FFT_SIZE - HOP_SIZE);
          for (let n = 0; n < FFT_SIZE; n += 1) {
            state.real[n] = state.accumulation[n] * this.analysisWindow[n];
            state.imaginary[n] = 0;
          }
          this.fft(state.real, state.imaginary, false);
          this.pickPeaks(state, voices);
          this.renderFrame(state);
          state.pendingCount = 0;
        }
      }
    }

    return true;
  }
}

registerProcessor("sine-timbre", SineTimbreProcessor);
