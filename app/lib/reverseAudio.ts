/**
 * Reversed playback.
 *
 * The player is a media element feeding SoundTouch, and a media element cannot play backwards.
 * Rather than rebuild the graph around an `AudioBufferSourceNode` (which would duplicate the
 * tempo, pitch, sine and wobble stages for a second source type), the track is decoded once,
 * its samples are flipped, and the result is handed back to the same element as a WAV blob.
 * Everything downstream then keeps working unchanged: the element still owns the clock and the
 * duration, and `playbackRate` is still the tempo transport.
 *
 * Cost: one decode plus one WAV encode per reversed track (a 4-minute stereo track is ~40 MB of
 * blob), and a short pause before the track starts. Blob URLs are owned by the caller.
 */

const WavHeaderBytes = 44;

/** Flips every channel of a decoded buffer in place. */
export function reverseChannels(channels: Float32Array[]): void {
  for (const channel of channels) { channel.reverse(); }
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}

/**
 * Packs planar float channels into a 16-bit PCM WAV. The element can play this back directly,
 * and the format keeps the encode fast enough to run between tracks.
 */
export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const channelCount = Math.max(1, channels.length);
  const frameCount = channels[0]?.length ?? 0;
  const dataBytes = frameCount * channelCount * 2;
  const buffer = new ArrayBuffer(WavHeaderBytes + dataBytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * 2, true);
  view.setUint16(32, channelCount * 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = WavHeaderBytes;
  for (let frame = 0; frame < frameCount; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = channels[channel]?.[frame] ?? 0;
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * The position that corresponds to `currentTime` in the reversed track. Reversal mirrors the
 * track, so the same musical moment sits at `duration - currentTime`; the caller uses this to
 * switch direction without losing the place.
 */
export function swapPositionForReverse(currentTime: number, duration: number): number {
  if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) {
    return 0;
  }
  return Math.min(duration, Math.max(0, duration - currentTime));
}

/**
 * Fetches (or reads) a track, decodes it, reverses it and returns an object URL of the reversed
 * WAV. The caller must revoke the URL when it is no longer needed.
 */
export async function reverseAudioToObjectUrl(
  sourceUrl: string, signal?: AbortSignal,
): Promise<string> {
  const response = await fetch(sourceUrl, { signal, mode: "cors" });
  if (!response.ok) {
    throw new Error(`Could not fetch the track to reverse: HTTP ${response.status}`);
  }
  const encoded = await response.arrayBuffer();
  if (signal?.aborted) { throw new DOMException("Aborted", "AbortError"); }

  // An offline context decodes without an output device and resamples to 44.1 kHz, which keeps
  // the WAV smaller than the context's default 48 kHz.
  const context = new OfflineAudioContext(1, 1, 44100);
  const decoded = await context.decodeAudioData(encoded);
  const channels: Float32Array[] = [];
  for (let channel = 0; channel < decoded.numberOfChannels; channel += 1) {
    channels.push(decoded.getChannelData(channel));
  }
  reverseChannels(channels);
  return URL.createObjectURL(encodeWav(channels, decoded.sampleRate));
}
