import type { AudioBlock } from "./audio";

export const WAV_HEADER_BYTES = 44;
export const PCM24_BYTES = 3;

const PCM_FORMAT = 1;
const FULL_SCALE = 2 ** 23;

export interface WavFormat {
  readonly sampleRate: number;
  readonly channels: number;
  readonly frames: number;
}

/**
 * The header of a 24-bit PCM WAV file. An odd number of audio bytes must be followed by one padding
 * byte, which the header already counts.
 */
export function createWavHeader({
  sampleRate,
  channels,
  frames,
}: WavFormat): Uint8Array<ArrayBuffer> {
  const bytesPerFrame = channels * PCM24_BYTES;
  const dataBytes = frames * bytesPerFrame;
  const header = new Uint8Array(WAV_HEADER_BYTES);
  const view = new DataView(header.buffer);
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) header[offset + i] = text.charCodeAt(i);
  };

  writeText(0, "RIFF");
  view.setUint32(4, WAV_HEADER_BYTES - 8 + dataBytes + (dataBytes % 2), true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, PCM_FORMAT, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerFrame, true);
  view.setUint16(32, bytesPerFrame, true);
  view.setUint16(34, PCM24_BYTES * 8, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);
  return header;
}

/** Writes interleaved 24-bit samples into `output`. Returns how many went beyond full scale. */
export function encodePcm24(input: AudioBlock, frames: number, output: Uint8Array): number {
  let clipped = 0;
  let offset = 0;
  for (let i = 0; i < frames; i++) {
    for (const channel of input) {
      const sample = channel[i];
      if (sample > 1 || sample < -1) clipped++;
      const value = Math.max(
        -FULL_SCALE,
        Math.min(FULL_SCALE - 1, Math.round(sample * FULL_SCALE)),
      );
      output[offset++] = value;
      output[offset++] = value >> 8;
      output[offset++] = value >> 16;
    }
  }
  return clipped;
}
