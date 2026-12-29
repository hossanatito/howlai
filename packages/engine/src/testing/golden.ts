import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { expect } from "vitest";
import type { AudioBlock } from "../core/audio";
import { SAMPLE_RATE } from "../core/constants";
import { createWavHeader, encodePcm24, PCM24_BYTES, WAV_HEADER_BYTES } from "../core/wav";
import { decodePcm24 } from "./pcm24";

const TOLERANCE = 1e-6;

/** How many frames a stored file has, or 0 if there is none yet or a new one is about to be stored. */
export function goldenFrames(file: string, channels: number): number {
  if (process.env.UPDATE_GOLDEN === "1" || !existsSync(file)) return 0;
  return decodeWav(readFileSync(file), channels)[0].length;
}

/**
 * Compares audio with a stored WAV file. After a planned change, listen to the result, then run the
 * tests with UPDATE_GOLDEN=1 to store it.
 */
export function expectGolden(file: string, output: AudioBlock): void {
  if (process.env.UPDATE_GOLDEN === "1") {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, encodeWav(output));
  }
  const stored = decodeWav(readFileSync(file), output.length);
  expect(stored.map((channel) => channel.length)).toEqual(output.map((channel) => channel.length));
  output.forEach((channel, c) => {
    const difference = channel.reduce((max, v, i) => Math.max(max, Math.abs(v - stored[c][i])), 0);
    expect(difference, `channel ${c + 1} against ${file}`).toBeLessThan(TOLERANCE);
  });
}

function encodeWav(audio: AudioBlock): Uint8Array {
  const frames = audio[0].length;
  const data = new Uint8Array(frames * audio.length * PCM24_BYTES);
  encodePcm24(audio, frames, data);
  const header = createWavHeader({ sampleRate: SAMPLE_RATE, channels: audio.length, frames });
  return Buffer.concat([header, data, new Uint8Array(data.length % 2)]);
}

function decodeWav(file: Uint8Array, channels: number): Float32Array[] {
  return decodePcm24(file.subarray(WAV_HEADER_BYTES), channels);
}
