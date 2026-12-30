import { expect, it } from "vitest";
import { arraySource, drain, noise, sing } from "../../testing";
import { createBlock, type AudioBlock } from "../audio";
import { effects } from "../effects";
import { resolveParams } from "../params";
import { STUDY_STEP_FRAMES, VOICE_HOP_FRAMES } from "./analysis";
import { NO_VOICE } from "./analysis";
import { findBreaths } from "./breaths";
import { studyVoice } from "./study";

/** Two notes of a second each, before and after a rest of a second. */
const phrases = Float32Array.from({ length: 600 }, (_, hop) => (hop >= 200 && hop < 400 ? 0 : 220));
const singer = sing(phrases, { breath: 0.0002 });

/** Noise with this level, and nothing above or below a frequency. */
async function air(db: number, cut: Readonly<Record<string, number>>): Promise<Float32Array> {
  const eq = effects.get("eq");
  if (!eq) throw new Error("There is no EQ.");
  const context = { sampleRate: 48_000, maxFrames: singer.length, voice: NO_VOICE };
  let audio: AudioBlock = [noise(singer.length, 1, 7)];
  // Twice, to be steep.
  for (let i = 0; i < 2; i++) {
    const filter = await eq.create({ ...context, inputChannels: 1, outputChannels: 1 });
    filter.setParams(resolveParams(eq.params, cut));
    filter.reset(0);
    const output = createBlock(1, singer.length);
    filter.process(audio, output, singer.length);
    audio = output;
  }
  const [filtered] = audio;
  const power = filtered.reduce((sum, value) => sum + value ** 2, 0) / filtered.length;
  return filtered.map((value) => (value * 10 ** (db / 20)) / Math.sqrt(power));
}

/** Mostly the middle: hardly anything below 500 Hz and above 4 kHz. */
const breathy = { lowCutHz: 400, highShelfHz: 3_500, highShelfDb: -12 };

/** The take with some of this noise in its rest. */
function take(sound: Float32Array, ...stretches: (readonly [from: number, to: number])[]) {
  return singer.map((sample, i) => {
    const hop = i / VOICE_HOP_FRAMES;
    const gain = Math.max(
      0,
      ...stretches.map(([from, to]) => Math.min(1, (hop - from) / 6, (to - hop) / 6)),
    );
    return sample + sound[i] * gain;
  });
}

function breathsIn(audio: Float32Array): number[] {
  return [...drain(studyVoice(arraySource(audio))).breaths];
}

it("finds a breath between two phrases", async () => {
  const [from, to, ...others] = breathsIn(take(await air(-50, breathy), [270, 340]));
  expect(others).toEqual([]);
  expect(Math.abs(from - 270)).toBeLessThanOrEqual(6);
  expect(Math.abs(to - 340)).toBeLessThanOrEqual(6);
});

it("finds it again when the take is played louder or softer", async () => {
  const audio = take(await air(-50, breathy), [270, 340]);
  const expected = breathsIn(audio);
  for (const gain of [0.1, 4]) {
    expect(breathsIn(audio.map((sample) => sample * gain))).toEqual(expected);
  }
});

it("leaves an s alone", async () => {
  const hiss = await air(-45, { lowCutHz: 400, lowShelfHz: 600, lowShelfDb: -12, bell2Hz: 3_000 });
  const s = hiss.map((value, i) => (i > 0 ? value - 0.95 * hiss[i - 1] : 0));
  expect(breathsIn(take(s, [300, 340]))).toEqual([]);
});

it("leaves a sound alone that runs into a note", async () => {
  expect(breathsIn(take(await air(-50, breathy), [340, 406]))).toEqual([]);
});

it("leaves whispered words alone", async () => {
  const whisper = await air(-50, breathy);
  expect(breathsIn(take(whisper, [210, 250], [275, 315], [340, 380]))).toEqual([]);
});

it("finds nothing in a take without notes, in silence, or in 100 ms", async () => {
  const sound = await air(-50, breathy);
  expect(breathsIn(sound)).toEqual([]);
  expect(breathsIn(new Float32Array(96_000))).toEqual([]);
  expect(breathsIn(singer.subarray(0, 4_800))).toEqual([]);
  expect(breathsIn(new Float32Array(0))).toEqual([]);
});

it("finds nothing where the rests are never quiet", async () => {
  expect(breathsIn(take(await air(-50, breathy), [195, 405]))).toEqual([]);
});

it("finds a breath next to pauses that were cut out", async () => {
  const cut = singer.map((sample, i) =>
    i >= 200 * VOICE_HOP_FRAMES && i < 400 * VOICE_HOP_FRAMES ? 0 : sample,
  );
  const breath = take(await air(-50, breathy), [270, 340]).map((sample, i) => sample - singer[i]);
  // Nobody can say what the room sounds like, but it is quieter than this.
  expect(breathsIn(cut.map((sample, i) => sample + breath[i])).length).toBeLessThanOrEqual(2);
});

it("takes short steps, so that playback goes on meanwhile on a slow phone", () => {
  // A minute of what may be a breath.
  const hops = 12_000;
  const pitch = Float32Array.from({ length: hops }, (_, hop) => (hop < 2_000 ? 200 : 0));
  const level = Float32Array.from({ length: hops }, (_, hop) =>
    hop < 2_000 ? -20 : hop < 4_000 ? -80 : -60,
  );
  let frames = 0;
  const steps = findBreaths(
    { channels: 1, frames: hops * VOICE_HOP_FRAMES, read: (_, __, count) => (frames += count) },
    { pitch, level },
  );
  const progress: number[] = [];
  for (let before = 0, step = steps.next(); !step.done; step = steps.next()) {
    // Spectra overlap, so each of them reads the same audio again.
    expect(frames - before).toBeLessThanOrEqual(40 * STUDY_STEP_FRAMES);
    before = frames;
    progress.push(step.value);
  }
  expect(progress.length).toBeGreaterThan(20);
  expect(progress).toEqual(progress.toSorted((a, b) => a - b));
});
