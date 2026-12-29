import { expect, it } from "vitest";
import { arraySource, drain, noise, sing } from "../../testing";
import { MAX_PULSE_GAP_FRAMES, STUDY_STEP_FRAMES } from "./analysis";
import { findPulses } from "./pulses";

const gaps = (pulses: Float64Array) => Array.from(pulses.subarray(1), (at, i) => at - pulses[i]);

it("finds one pulse per period", () => {
  const pitch = new Float32Array(200).fill(220);
  const pulses = drain(findPulses(arraySource(sing(pitch)), pitch));
  const period = 48_000 / 220;
  const inside = gaps(pulses.filter((at) => at > 0 && at < 48_000 - period));
  const mean = inside.reduce((sum, gap) => sum + gap, 0) / inside.length;
  expect(Math.abs(mean - period)).toBeLessThan(0.5);
  for (const gap of inside) expect(Math.abs(gap - period)).toBeLessThan(2);
});

it("marks the same point of every period, however long a note is held", () => {
  for (const hz of [196, 261.6, 392, 784, 987.8]) {
    const pitch = new Float32Array(600).fill(hz);
    const pulses = drain(findPulses(arraySource(sing(pitch)), pitch));
    const periods = [...pulses]
      .filter((at) => at > 4_800 && at < 139_200)
      .map((at) => (at * hz) / 48_000);
    const strays = periods.map((at) => at - periods[0] - Math.round(at - periods[0]));
    // In almost three seconds. That is less than a tenth of a cent.
    expect(Math.max(...strays.map(Math.abs)), `${hz} Hz`).toBeLessThan(0.05);
  }
});

it("covers the whole take without holes", () => {
  const pitch = new Float32Array(700);
  pitch.fill(61, 0, 150);
  pitch.fill(1_050, 160, 300);
  pitch.fill(196, 420, 700);
  const voice = sing(pitch, { breath: 0.01 });
  const pulses = drain(findPulses(arraySource(voice), pitch));
  expect(pulses[0]).toBeLessThanOrEqual(-240);
  expect(pulses.at(-1)).toBeGreaterThan(voice.length);
  expect(Math.min(...gaps(pulses))).toBeGreaterThan(0);
  expect(Math.max(...gaps(pulses))).toBeLessThanOrEqual(MAX_PULSE_GAP_FRAMES);
});

it("spaces pulses evenly where nothing is sung", () => {
  const pulses = drain(findPulses(arraySource(noise(24_000)), new Float32Array(100)));
  expect(new Set(gaps(pulses))).toEqual(new Set([240]));
});

it("takes short steps, so that playback goes on meanwhile on a slow phone", () => {
  const pitch = new Float32Array(600).fill(180, 50, 500);
  const voice = sing(pitch);
  const steps = [0, ...findPulses(arraySource(voice), pitch)].map((step) => step * voice.length);
  const sung = steps.filter((frame) => frame > 60 * 240 && frame < 500 * 240);
  expect(sung.length).toBeGreaterThan(10);
  sung.slice(1).forEach((frame, i) => {
    expect(frame - sung[i]).toBeLessThan(STUDY_STEP_FRAMES + 2 * (48_000 / 180));
  });
});
