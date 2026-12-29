import { chooseLevels, MAX_BOOST_DB, studyVoice } from "@howlsai/engine";
import {
  arraySource,
  drain,
  loudnessOf,
  readRealVocal,
  realVocals,
  renderSong,
  truePeakDb,
} from "@howlsai/engine/testing";
import { describe, expect, it } from "vitest";
import { presets } from "./index";

/** What VocalSet calls its songs. The rest are exercises, which can swing from a whisper to a shout. */
const SONG = /caro|dona|row/;
/** How loud a take is before its preset, unless it is so quiet that the most boost there is falls short. */
const UNTOUCHED_LUFS = -16;

describe.skipIf(realVocals.length === 0)("presets on real singing", () => {
  it.each(realVocals)("%s", { timeout: 60_000 }, async (name) => {
    const take = readRealVocal(name);
    const vocal = arraySource(take);
    const voice = drain(studyVoice(vocal));
    const levels = chooseLevels({ loudness: loudnessOf([take]) }, null);
    // Original has nothing that makes up for what the last limiter takes off its peaks.
    for (const { name: preset, modules, trimDb } of presets.slice(1)) {
      const mix = { vocalTrimDb: trimDb };
      const output = await renderSong({ vocal, voice, levels, modules, mix });
      for (const channel of output) expect(truePeakDb(channel), preset).toBeLessThan(-1);
      if (levels.vocalDb === MAX_BOOST_DB) continue;
      const change = Math.abs(loudnessOf(output) - UNTOUCHED_LUFS);
      expect(change, preset).toBeLessThan(SONG.test(name) ? 1.5 : 2);
    }
  });
});
