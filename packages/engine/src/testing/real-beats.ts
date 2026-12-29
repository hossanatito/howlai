import { readFileSync } from "node:fs";
import path from "node:path";
import type { AudioBlock } from "../core/audio";
import type { SongKey } from "../core/pitch/melody";
import { readWav } from "./read-wav";

/**
 * Real beats are not ours to keep here, so tests with them only run when `BEATS_DIR` names a folder
 * of 16-bit WAV files and a `beats.json` with a list of `RealBeat`. Where to find such beats is in
 * docs/spikes/2026-12-29-key-and-tempo.md.
 */
const folder = process.env.BEATS_DIR ?? "";

export interface RealBeat {
  /** The name of its file. */
  readonly name: string;
  readonly group: "song" | "loop" | "drums";
  /** What a person says it is, if anyone does. */
  readonly key: SongKey | null;
  readonly tempo: number | null;
}

export const realBeats: readonly RealBeat[] = folder
  ? (JSON.parse(readFileSync(path.join(folder, "beats.json"), "utf8")) as RealBeat[])
  : [];

export function readRealBeat(name: string): AudioBlock {
  return readWav(path.join(folder, name));
}
