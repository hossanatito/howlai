import { describe, expect, it } from "vitest";
import { studyVoice } from "../core/voice/study";
import { drain } from "./drain";
import { marked } from "./marked-breaths";
import { readRealVocal, realVocals } from "./real-vocals";
import { arraySource } from "./sources";

type Pair = readonly [from: number, to: number];

const names = realVocals.filter((name) => marked[name]);

describe.skipIf(names.length === 0)("breaths of real singers", () => {
  it("are mostly found", { timeout: 300_000 }, () => {
    let found = 0;
    let all = 0;
    for (const name of names) {
      const { breaths } = drain(studyVoice(arraySource(readRealVocal(name))));
      for (const [from, to] of pairsOf(marked[name]?.breaths ?? [])) {
        all++;
        if (pairsOf(breaths).some((breath) => breath[0] < to && breath[1] > from)) found++;
      }
    }
    expect(found / all).toBeGreaterThan(0.8);
  });
});

function pairsOf(ends: ArrayLike<number>): readonly Pair[] {
  return Array.from({ length: ends.length / 2 }, (_, i) => [ends[2 * i], ends[2 * i + 1]]);
}
