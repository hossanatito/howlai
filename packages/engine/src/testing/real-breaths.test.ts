import { describe, expect, it } from "vitest";
import { quantile } from "../core/level/room";
import { VOICE_HOP_FRAMES, type VoiceAnalysis } from "../core/voice/analysis";
import { studyVoice } from "../core/voice/study";
import { drain } from "./drain";
import { marked } from "./marked-breaths";
import { readRealVocal, realVocals } from "./real-vocals";
import { renderSong } from "./render-song";
import { arraySource } from "./sources";
import { use } from "./test-modules";

type Pair = readonly [from: number, to: number];

/** 80 ms. */
const MIN_NOTE_HOPS = 16;
/** Pitches further below the loud notes are found in breaths and echoes. */
const NOTE_RANGE_DB = 28;

const names = realVocals.filter((name) => marked[name]);

describe.skipIf(names.length === 0)("breaths of real singers", () => {
  it("are mostly found, and nothing else is turned down", { timeout: 300_000 }, async () => {
    let found = 0;
    let all = 0;
    for (const name of names) {
      const vocal = arraySource(readRealVocal(name));
      const voice = drain(studyVoice(vocal));
      const breaths = pairsOf(voice.breaths);
      for (const [from, to] of pairsOf(marked[name]?.breaths ?? [])) {
        all++;
        if (breaths.some((breath) => breath[0] < to && breath[1] > from)) found++;
      }

      const sounds = [...notesOf(voice), ...pairsOf(marked[name]?.consonants ?? [])];
      const [before] = await renderSong({ vocal, voice });
      for (const turnDownDb of [12, 24]) {
        const modules = [use("breaths", { turnDownDb })];
        const [after] = await renderSong({ vocal, voice, modules });
        for (const [from, to] of sounds) {
          const stretch = [from * VOICE_HOP_FRAMES, to * VOICE_HOP_FRAMES] as const;
          const loss = levelDb(before.subarray(...stretch)) - levelDb(after.subarray(...stretch));
          expect(loss, `${name}, hop ${from}, at ${turnDownDb} dB`).toBeLessThan(1);
        }
      }
    }
    expect(found / all).toBeGreaterThan(0.8);
  });
});

function pairsOf(ends: ArrayLike<number>): readonly Pair[] {
  return Array.from({ length: ends.length / 2 }, (_, i) => [ends[2 * i], ends[2 * i + 1]]);
}

function notesOf({ pitch, level }: VoiceAnalysis): readonly Pair[] {
  const softest = quantile(level, 0.95) - NOTE_RANGE_DB;
  const notes: Pair[] = [];
  let from = 0;
  for (let to = 0; to <= pitch.length; to++) {
    if (pitch[to] > 0) continue;
    const isNote = to - from >= MIN_NOTE_HOPS && quantile(level.subarray(from, to), 0.5) > softest;
    if (isNote) notes.push([from, to]);
    from = to + 1;
  }
  return notes;
}

function levelDb(sound: Float32Array): number {
  return 10 * Math.log10(sound.reduce((sum, sample) => sum + sample ** 2, 0));
}
