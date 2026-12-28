import { expect, it } from "vitest";
import { arraySource, drain, sing } from "../../testing";
import { studyVoice, VoiceStudy } from "./study";

const pitch = new Float32Array(800).fill(180, 50, 700);
const audio = sing(pitch, { breath: 0.002 });

it("gives the same result however the vocal comes in", () => {
  const study = new VoiceStudy();
  for (let at = 0; at < audio.length; at += 1_000) {
    const block = audio.subarray(at, at + 1_000);
    study.add([block], block.length);
  }
  const voice = drain(study.finish(arraySource(audio)));
  expect(voice).toEqual(drain(studyVoice(arraySource(audio))));
  expect(voice.pitch[400]).toBeCloseTo(180, 0);
  expect(voice.pulses.length).toBeGreaterThan(600);
});

it("reports progress that only rises, at least once per second of audio", () => {
  const steps = [...studyVoice(arraySource(audio))];
  expect(steps.length).toBeGreaterThanOrEqual(8);
  expect(steps).toEqual(steps.toSorted((a, b) => a - b));
  expect(steps[0]).toBeGreaterThanOrEqual(0);
  expect(steps.at(-1)).toBe(1);
});
