import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { SAMPLE_RATE } from "../core/constants";
import { createResampler } from "../core/resampler";

/**
 * Recordings of real singers are large and not ours to keep here, so tests with them only run when
 * `VOCALS_DIR` names a folder of 16-bit WAV files. VocalSet has good ones: Wilkins, Seetharaman,
 * Wahl and Pardo, CC BY 4.0, doi 10.5281/zenodo.1442513.
 */
const folder = process.env.VOCALS_DIR ?? "";

/** The names of the recordings there are. */
export const realVocals: readonly string[] = folder
  ? readdirSync(folder).filter((name) => name.endsWith(".wav"))
  : [];

/** Whether VocalSet calls this a song. The rest are exercises, which can swing from a whisper to a shout. */
export function isSong(name: string): boolean {
  return /caro|dona|row/.test(name);
}

/** Reads a recording as one channel at the engine's rate. */
export function readRealVocal(name: string): Float32Array {
  const bytes = readFileSync(path.join(folder, name));
  const channels = bytes.readUInt16LE(22);
  const fromRate = bytes.readUInt32LE(24);
  if (bytes.readUInt16LE(34) !== 16) throw new Error(`${name} is not a 16-bit WAV file`);
  const start = bytes.indexOf("data", 12, "latin1") + 8;
  const input = Float32Array.from(
    { length: Math.floor((bytes.length - start) / (2 * channels)) },
    (_, frame) => bytes.readInt16LE(start + frame * 2 * channels) / 2 ** 15,
  );
  const resampler = createResampler({ fromRate, toRate: SAMPLE_RATE, channels: 1 });
  const parts = [resampler.process([input], input.length), resampler.flush()];
  return Float32Array.from(parts.flatMap(([channel]) => [...channel]));
}
