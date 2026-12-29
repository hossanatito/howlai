import { readFileSync } from "node:fs";
import type { AudioBlock } from "../core/audio";
import { SAMPLE_RATE } from "../core/constants";
import { createResampler } from "../core/resampler";

/** Reads a 16-bit WAV file at the engine's rate. */
export function readWav(file: string): AudioBlock {
  const bytes = readFileSync(file);
  const channels = bytes.readUInt16LE(22);
  const fromRate = bytes.readUInt32LE(24);
  if (bytes.readUInt16LE(34) !== 16) throw new Error(`${file} is not a 16-bit WAV file`);
  const start = bytes.indexOf("data", 12, "latin1") + 8;
  const frames = Math.floor((bytes.length - start) / (2 * channels));
  const input = Array.from({ length: channels }, (_, channel) =>
    Float32Array.from(
      { length: frames },
      (_, frame) => bytes.readInt16LE(start + 2 * (frame * channels + channel)) / 2 ** 15,
    ),
  );
  if (fromRate === SAMPLE_RATE) return input;
  const resampler = createResampler({ fromRate, toRate: SAMPLE_RATE, channels });
  const [most, rest] = [resampler.process(input, frames), resampler.flush()];
  return most.map((part, channel) => {
    const whole = new Float32Array(part.length + rest[channel].length);
    whole.set(part);
    whole.set(rest[channel], part.length);
    return whole;
  });
}
