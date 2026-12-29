import { expect, it } from "vitest";
import { arraySource, drain, sing } from "../../testing";
import { STUDY_STEP_FRAMES } from "./analysis";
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
  expect(voice.level).toHaveLength(voice.pitch.length);
  expect(voice.level[400]).toBeGreaterThan(-20);
  expect(voice.level[20]).toBeCloseTo(-58.8, 0);
});

it("marks held notes at exactly their pitch", () => {
  // Those between the keys and A5 all had marks 6 to 17 cents off once.
  for (const note of [57, 64.25, 64.5, 69.75, 70.25, 81]) {
    const hz = 440 * 2 ** ((note - 69) / 12);
    const held = sing(new Float32Array(300).fill(hz));
    const { pulses } = drain(studyVoice(arraySource(held)));
    const inside = pulses.filter((at) => at > 9_600 && at < 62_400);
    const period = (inside[inside.length - 1] - inside[0]) / (inside.length - 1);
    const cents = 1_200 * Math.log2(48_000 / period / hz);
    expect(Math.abs(cents), `note ${note}`).toBeLessThan(0.5);
  }
});

it("reports progress that only rises", () => {
  const steps = [...studyVoice(arraySource(audio))];
  expect(steps).toEqual(steps.toSorted((a, b) => a - b));
  expect(steps[0]).toBeGreaterThanOrEqual(0);
  expect(steps.at(-1)).toBe(1);
});

it("takes short steps, so that playback goes on meanwhile on a slow phone", () => {
  let frames = 0;
  const source = arraySource(audio);
  const steps = studyVoice({
    ...source,
    read: (position, block, count) => {
      frames += count;
      source.read(position, block, count);
    },
  });
  while (frames < audio.length) {
    const before = frames;
    steps.next();
    expect(frames - before).toBeLessThanOrEqual(STUDY_STEP_FRAMES);
  }
});
