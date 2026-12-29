import { readdirSync } from "node:fs";
import path from "node:path";
import { readWav } from "./read-wav";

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

/** Reads the first channel of a recording at the engine's rate. */
export function readRealVocal(name: string): Float32Array {
  return readWav(path.join(folder, name))[0];
}
