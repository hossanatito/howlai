import { expect, it } from "vitest";
import {
  amplitudeAt,
  arraySource,
  describeModuleContract,
  drain,
  noise,
  renderSong,
  sing,
  use,
} from "../../testing";
import type { VoiceAnalysis } from "../voice/analysis";
import { studyVoice } from "../voice/study";
import { cleanupEffect } from "./cleanup-effect";

describeModuleContract(cleanupEffect, [{ amount: 18 }, { amount: 0 }]);

/** Five seconds: a rest of one second, a note of one second, and so on. */
const melody = Float32Array.from({ length: 1_000 }, (_, hop) => (hop % 400 < 200 ? 0 : 220));
const singer = sing(melody);
const hiss = (db: number) => noise(singer.length, Math.sqrt(3) * 10 ** (db / 20), 5);
const mix = (...signals: Float32Array[]) =>
  signals[0].map((_, i) => signals.reduce((sum, signal) => sum + signal[i], 0));

const studied = (take: Float32Array) => drain(studyVoice(arraySource(take)));
const clean = async (take: Float32Array, amount: number, voice?: VoiceAnalysis) => {
  const [output] = await renderSong({
    vocal: arraySource(take),
    voice: voice ?? studied(take),
    modules: [use("cleanup", { amount })],
  });
  return output;
};
const powerOf = (signal: Float32Array, fromSeconds: number, toSeconds: number) => {
  const part = signal.subarray(fromSeconds * 48_000, toSeconds * 48_000);
  return 10 * Math.log10(part.reduce((sum, value) => sum + value ** 2, 0) / part.length);
};
/** How much quieter a stretch got, in dB. */
const lost = (before: Float32Array, after: Float32Array, from: number, to: number) =>
  powerOf(before, from, to) - powerOf(after, from, to);

it("turns down the hiss in a pause", async () => {
  const take = mix(singer, hiss(-50));
  expect(lost(take, await clean(take, 18), 2.3, 2.9)).toBeGreaterThan(12);
  const some = lost(take, await clean(take, 6), 2.3, 2.9);
  expect(some).toBeGreaterThan(5);
  expect(some).toBeLessThan(6.1);
});

it("leaves held notes alone", async () => {
  // The synthetic singer has a level of -10 dB.
  const take = mix(singer, hiss(-45));
  const output = await clean(take, 18);
  for (const note of [1, 3]) {
    for (let at = note + 0.1; at < note + 0.8; at += 0.1) {
      expect(Math.abs(lost(take, output, at, at + 0.2)), `at ${at}`).toBeLessThan(0.3);
    }
  }
});

it("keeps the quiet overtones of a note", async () => {
  const take = mix(singer, hiss(-50));
  const output = await clean(take, 18);
  // Its 16th is no louder than the hiss around it.
  const overtone = (audio: Float32Array) =>
    20 * Math.log10(amplitudeAt(16 * 220, audio.subarray(52_800, 86_400)));
  expect(overtone(take) - overtone(output)).toBeLessThan(4);
});

it("changes nothing without a known noise, or at 0 dB", async () => {
  const take = mix(singer, hiss(-50));
  const voice = studied(take);
  expect((await clean(take, 0)).subarray(0, take.length)).toEqual(take);
  const unknown = { ...voice, noise: new Float32Array(0) };
  expect((await clean(take, 18, unknown)).subarray(0, take.length)).toEqual(take);
});

it("cleans a take the same at any level", async () => {
  const take = mix(singer, hiss(-50));
  const quiet = take.map((value) => value * 10 ** (-18 / 20));
  const [expected, output] = await Promise.all(
    [
      { take, vocalDb: 0 },
      { take: quiet, vocalDb: 18 },
    ].map(async (song) => {
      const [sound] = await renderSong({
        vocal: arraySource(song.take),
        voice: studied(song.take),
        modules: [use("cleanup", { amount: 18 })],
        levels: { vocalDb: song.vocalDb, beatDb: 0 },
      });
      return sound;
    }),
  );
  for (const at of [0.5, 1.5, 2.5, 3.5]) {
    expect(Math.abs(lost(expected, output, at, at + 0.4))).toBeLessThan(0.01);
  }
});

it("does not eat the voice when the room gets louder half way", async () => {
  const louder = hiss(-50).map((value, i) => (i > 2.5 * 48_000 ? value * 10 : value));
  const take = mix(singer, louder);
  expect(lost(take, await clean(take, 18), 3.1, 3.9)).toBeLessThan(0.5);
});

it("goes on after a broken sample", async () => {
  const take = mix(singer, hiss(-50));
  const voice = studied(take);
  const whole = await clean(take, 18, voice);
  take[96_000] = NaN;
  const output = await clean(take, 18, voice);
  expect(output.every(Number.isFinite)).toBe(true);
  const difference = output.map((value, i) => value - whole[i]);
  expect(powerOf(difference, 2.3, 5)).toBeLessThan(-90);
});

it("sounds the same from the middle as from the start", async () => {
  const take = mix(singer, hiss(-50));
  const song = {
    vocal: arraySource(take),
    voice: studied(take),
    modules: [use("cleanup", { amount: 18 })],
  };
  const [whole] = await renderSong(song);
  for (const from of [60_001, 110_000]) {
    const [part] = await renderSong({ ...song, from });
    const difference = part.map((value, i) => value - whole[from + i]);
    expect(powerOf(difference, 0, 1) - powerOf(whole, 1.2, 1.8)).toBeLessThan(-40);
  }
});
