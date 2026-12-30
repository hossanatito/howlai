import { expect, it } from "vitest";
import { arraySource, drain, noise, sing } from "../../testing";
import type { AudioBlock } from "../audio";
import { studyVoice } from "../voice/study";
import { measureTone, TONE_HZ } from "./voice-tone";

/** Five seconds of singing up and down, with a rest in the middle. */
const melody = (hz: number) =>
  Float32Array.from({ length: 1_000 }, (_, hop) =>
    hop > 480 && hop < 560 ? 0 : hz * 2 ** (Math.sin(hop / 40) / 4),
  );

function toneOf(...channels: AudioBlock) {
  const source = arraySource(...channels);
  return drain(measureTone(source, drain(studyVoice(arraySource(channels[0])))));
}

it("knows the tone of a voice, however loud it is and in two channels", () => {
  const voice = sing(melody(200), { breath: 0.002 });
  const tone = toneOf(voice);
  expect(tone?.db).toHaveLength(TONE_HZ.length);
  const quiet = voice.map((sample) => sample / 4);
  const others = [toneOf(quiet), toneOf(quiet, quiet)];
  for (const other of others) {
    other?.db.forEach((db, band) => {
      if (other.evidence[band] === 0) return;
      expect(db - (tone?.db[band] ?? NaN)).toBeCloseTo(-20 * Math.log10(4), 1);
    });
    expect(other?.evidence).toEqual(tone?.evidence);
  }
});

it("does not ask a high voice about low bands", () => {
  const evidence = toneOf(sing(melody(480)))?.evidence ?? [];
  TONE_HZ.forEach((hz, band) => {
    if (hz < 330) expect(evidence[band], `${hz} Hz`).toBe(0);
    if (hz > 640) expect(evidence[band], `${hz} Hz`).toBe(1);
  });
});

it("does not mind what is between the notes", () => {
  const pitch = melody(200);
  const voice = sing(pitch);
  const rest = noise(80 * 240, 0.05);
  const study = drain(studyVoice(arraySource(voice)));
  const noisy = voice.slice();
  noisy.subarray(485 * 240, 555 * 240).forEach((_, i, part) => (part[i] += rest[i]));
  expect(drain(measureTone(arraySource(noisy), study))).toEqual(
    drain(measureTone(arraySource(voice), study)),
  );
});

it("looks at a long take in eight places only, from front to back", () => {
  const once = melody(200);
  const pitch = Float32Array.from({ length: 24_000 }, (_, hop) => once[hop % 1_000]);
  const reads: { from: number; frames: number }[] = [];
  const source = {
    channels: 1,
    frames: pitch.length * 240,
    read: (from: number, [output]: AudioBlock, frames: number) => {
      reads.push({ from, frames });
      output.fill(0.1);
    },
  };
  const level = new Float32Array(pitch.length).fill(-20);
  const steps = [...measureTone(source, { pitch, level })];
  const jumps = reads.filter(
    ({ from }, i) => i > 0 && from !== reads[i - 1].from + reads[i - 1].frames,
  );
  expect(jumps).toHaveLength(7);
  expect(reads.every(({ from }, i) => i === 0 || from > reads[i - 1].from)).toBe(true);
  expect(reads.reduce((sum, { frames }) => sum + frames, 0)).toBeLessThanOrEqual(32 * 48_000);
  expect(steps).toEqual(steps.toSorted((a, b) => a - b));
  expect(steps.at(-1)).toBeLessThanOrEqual(1);
  expect(steps.length).toBeGreaterThan(200);
});

it("is null without singing", () => {
  expect(toneOf(noise(96_000, 0.1))).toBeNull();
  expect(toneOf(new Float32Array(0))).toBeNull();
  // A third of a second.
  const pitch = Float32Array.from({ length: 400 }, (_, hop) => (hop < 70 ? 200 : 0));
  expect(toneOf(sing(pitch))).toBeNull();
});
