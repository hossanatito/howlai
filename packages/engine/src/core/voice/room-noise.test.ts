import { expect, it } from "vitest";
import { arraySource, drain, noise, sing } from "../../testing";
import { STUDY_STEP_FRAMES } from "./analysis";
import { BANDS, SPECTRUM_FRAMES } from "./real-spectrum";
import { learnRoomNoise } from "./room-noise";
import { studyVoice } from "./study";

/** Three seconds of singing, with rests in between of half a second each. */
const melody = Float32Array.from({ length: 800 }, (_, hop) => (hop % 200 < 100 ? 0 : 220));
const singer = sing(melody);
/** Even noise with this level. */
const hiss = (db: number, seed = 5) => noise(singer.length, Math.sqrt(3) * 10 ** (db / 20), seed);
const mix = (...signals: Float32Array[]) =>
  signals[0].map((_, i) => signals.reduce((sum, signal) => sum + signal[i], 0));

const noiseOf = (take: Float32Array) => drain(studyVoice(arraySource(take))).noise;

it("learns the noise of the room", () => {
  const learned = noiseOf(mix(singer, hiss(-50)));
  expect(learned).toHaveLength(BANDS);
  // The window lets half of the power through.
  const expected = 10 * Math.log10((1e-5 * SPECTRUM_FRAMES) / 2);
  learned.subarray(1, -1).forEach((power, band) => {
    expect(Math.abs(10 * Math.log10(power) - expected), `band ${band + 1}`).toBeLessThan(3);
  });
});

it("listens to the quietest pauses only", () => {
  // Somebody clears their throat in all pauses but the first.
  const throat = hiss(-24, 9).map((value, i) => (i > 48_000 && i % 48_000 < 20_000 ? value : 0));
  const learned = noiseOf(mix(singer, hiss(-50), throat));
  const mean = learned.reduce((sum, power) => sum + power, 0) / BANDS;
  expect(Math.abs(10 * Math.log10(mean / ((1e-5 * SPECTRUM_FRAMES) / 2)))).toBeLessThan(1);
});

it("knows no noise in a take without pauses, in silence, and where soft singing is all there is", () => {
  const legato = sing(new Float32Array(800).fill(220));
  expect(noiseOf(mix(legato, hiss(-50)))).toHaveLength(0);
  expect(noiseOf(singer)).toHaveLength(0);
  expect(noiseOf(new Float32Array(192_000))).toHaveLength(0);
  expect(noiseOf(hiss(-30))).toHaveLength(0);
  expect(noiseOf(new Float32Array(0))).toHaveLength(0);
});

it("knows no noise where somebody cut the pauses out: what is left is there on purpose", () => {
  // A breath before every note. All else between the notes is gone.
  const breaths = hiss(-45).map((value, i) =>
    i % 48_000 >= 14_000 && i % 48_000 < 24_000 ? value : 0,
  );
  expect(noiseOf(mix(singer, breaths))).toHaveLength(0);
});

it("knows no noise where a gate left holes in the pauses", () => {
  // 60 ms of breath, then 40 ms of nothing.
  const holes = hiss(-45).map((value, i) => (i % 4_800 < 2_880 ? value : 0));
  expect(noiseOf(mix(singer, holes))).toHaveLength(0);
});

it("still learns the room where the recording broke off for a moment", () => {
  // As long as it takes a busy browser to come back.
  const broken = hiss(-50).map((value, i) => (i >= 60_000 && i < 62_048 ? 0 : value));
  expect(noiseOf(mix(singer, broken))).toHaveLength(BANDS);
});

it("asks for more distance where hardly a note is found", () => {
  // A whisper in bursts, 25 dB above the room: this could be a voice, too.
  const whisper = hiss(-25, 9).map((value, i) => (i % 48_000 < 24_000 ? 0 : value));
  expect(noiseOf(mix(whisper, hiss(-50)))).toHaveLength(0);
  expect(noiseOf(mix(whisper, hiss(-65)))).toHaveLength(BANDS);
});

it("takes short steps, so that playback goes on meanwhile on a slow phone", () => {
  const take = mix(singer, hiss(-50));
  const { pitch, level } = drain(studyVoice(arraySource(take)));
  let frames = 0;
  const source = arraySource(take);
  const steps = learnRoomNoise(
    {
      ...source,
      read: (position, block, count) => {
        frames += count;
        source.read(position, block, count);
      },
    },
    { pitch, level },
  );
  const progress = [];
  for (let before = 0, step = steps.next(); !step.done; step = steps.next()) {
    expect(frames - before).toBeLessThanOrEqual(STUDY_STEP_FRAMES);
    before = frames;
    progress.push(step.value);
  }
  expect(progress.length).toBeGreaterThan(10);
  expect(progress).toEqual(progress.toSorted((a, b) => a - b));
});
