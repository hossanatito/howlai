import { chooseLevels, MAX_BOOST_DB, SAMPLE_RATE, studyVoice, withParam } from "@howlsai/engine";
import {
  arraySource,
  drain,
  isSong,
  loudnessOf,
  readRealVocal,
  realVocals,
  renderSong,
  truePeakDb,
} from "@howlsai/engine/testing";
import { describe, expect, it } from "vitest";
import { presets } from "./index";

/** How loud a take is before its preset, unless it is so quiet that the most boost there is falls short. */
const UNTOUCHED_LUFS = -16;
/** The time to render and measure one sound on one song, with other tests running beside it. */
const SOUND_MS = 8_000;

describe.skipIf(realVocals.length === 0)("presets on real singing", () => {
  it.each(realVocals)("%s", { timeout: presets.length * SOUND_MS }, async (name) => {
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
      expect(change, preset).toBeLessThan(isSong(name) ? 1.5 : 2);
    }
  });
});

describe.skipIf(realVocals.length === 0)("comparing with the original on real songs", () => {
  /** By then, it has heard enough to be fair. */
  const START = 3 * SAMPLE_RATE;
  const END = 20 * SAMPLE_RATE;
  /** How far apart the two may be, and how many may be further. */
  const FAIR_DB = 2;
  const UNFAIR_SHARE = 0.05;
  const SONG_MS = 30_000;
  const songs = realVocals.filter(isSong);

  it(
    "is fair with presets, and with the highs turned all the way up",
    { timeout: songs.length * SONG_MS },
    async () => {
      const differences: number[] = [];
      for (const name of songs) {
        const take = readRealVocal(name).subarray(0, END);
        const vocal = arraySource(take);
        const voice = drain(studyVoice(vocal));
        const levels = chooseLevels({ loudness: loudnessOf([take]) }, null);
        for (const id of ["natural", "worship-hall", "trap-snap"]) {
          const preset = presets.find((candidate) => candidate.id === id);
          if (!preset) throw new Error(`There is no preset ${id}.`);
          const bright = withParam(preset.modules, "eq", "highShelfDb", 12);
          for (const modules of [preset.modules, bright]) {
            const song = { vocal, voice, levels, modules, mix: { vocalTrimDb: preset.trimDb } };
            const loudness = async (hearsOriginal: boolean) => {
              const output = await renderSong({ ...song, hearsOriginal, to: take.length });
              return loudnessOf(output.map((channel) => channel.subarray(START)));
            };
            differences.push(Math.abs((await loudness(true)) - (await loudness(false))));
          }
        }
      }
      const unfair = differences.filter((difference) => difference > FAIR_DB);
      expect(unfair.length / differences.length, `apart: ${unfair.join(", ")}`).toBeLessThanOrEqual(
        UNFAIR_SHARE,
      );
    },
  );
});
