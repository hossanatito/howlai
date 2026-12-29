import { expect, it, vi } from "vitest";
import { amplitudeAt, describeModuleContract, impulse, noise, runEffect } from "../../testing";
import { resolveParams, type ParamValues } from "../params";
import { NO_VOICE } from "../voice/analysis";
import { designFilter, FilterRun } from "./filter";
import { reverbEffect } from "./reverb-effect";

const SECOND = 48_000;
const powerOf = (audio: Float32Array) => audio.reduce((sum, value) => sum + value * value, 0);
const inDb = (power: number) => 10 * Math.log10(power);

/** What a single click leaves behind in the room, without the click itself. */
async function respond(params: ParamValues, seconds: number): Promise<Float32Array[]> {
  const click = [impulse(seconds * SECOND)];
  const output = await runEffect(reverbEffect, { mix: 100, preDelayMs: 0, ...params }, click);
  return output.map((channel) => {
    channel[0] -= 1;
    return channel;
  });
}

/** Only what is around a frequency. */
function around(hz: number, audio: Float32Array): Float32Array {
  const low = new FilterRun(designFilter({ shape: "lowCut", hz: hz * 0.7 }));
  const high = new FilterRun(designFilter({ shape: "highCut", hz: hz * 1.4 }));
  return audio.map((sample) => high.next(low.next(sample)));
}

/** How long a sound takes to fade by 60 dB, seen from the way it fades from -5 to -35 dB. */
function fadeSeconds(audio: Float32Array): number {
  const total = powerOf(audio);
  let left = total;
  let start = 0;
  for (let i = 0; i < audio.length; i++) {
    left -= audio[i] ** 2;
    if (inDb(left / total) > -5) start = i;
    if (inDb(left / total) < -35) return (2 * (i - start)) / SECOND;
  }
  return Infinity;
}

describeModuleContract(reverbEffect, [
  { size: 100, seconds: 6, brightness: 100, mix: 100, preDelayMs: 100 },
  { size: 0, seconds: 0.3, preDelayMs: 0 },
]);

it.each([0.5, 1.5, 3, 6])("fades in %s seconds", async (seconds) => {
  const [left] = await respond({ seconds }, seconds * 1.4);
  expect(Math.abs(fadeSeconds(around(500, left)) / seconds - 1)).toBeLessThan(0.12);
});

it("fades sooner in the highs, less so when bright", async () => {
  const highs = await Promise.all(
    [0, 50, 100].map(async (brightness) => {
      const [left] = await respond({ seconds: 2, brightness }, 3);
      return fadeSeconds(around(6_000, left));
    }),
  );
  expect(highs[0]).toBeLessThan(1);
  expect(highs[1]).toBeGreaterThan(highs[0] * 1.5);
  expect(highs[2]).toBeGreaterThan(highs[1] * 1.15);
  expect(highs[2]).toBeLessThan(2);
});

it.each([0, 50])("is smooth, not a row of echoes, at a size of %i", async (size) => {
  const [left] = await respond({ size }, 0.7);
  // In noise, this share of the samples is further than one deviation from 0.
  const inNoise = 0.3173;
  for (let from = 4_800; from + 960 <= left.length; from += 960) {
    const piece = left.subarray(from, from + 960);
    const deviation = Math.sqrt(powerOf(piece) / piece.length);
    const beyond = piece.filter((value) => Math.abs(value) > deviation).length / piece.length;
    expect(beyond / inNoise).toBeGreaterThan(0.85);
  }
});

it.each([
  [0, 1],
  [50, 1.5],
  [100, 6],
])("does not ring on one note at a size of %i and %s seconds", async (size, seconds) => {
  const frames = 16_384;
  const [left] = await respond({ size, seconds }, 0.6);
  // As loud at its end as at its start, so that all of it counts.
  const steady = left
    .subarray(9_600, 9_600 + frames)
    .map((value, i) => value * Math.exp((6.9 * i) / (seconds * SECOND)));
  for (const middle of [300, 600, 1_200, 2_400]) {
    const powers: number[] = [];
    for (let hz = middle / 1.12; hz < middle * 1.12; hz += SECOND / frames) {
      powers.push(amplitudeAt(hz, steady) ** 2);
    }
    const average = powers.reduce((sum, power) => sum + power, 0) / powers.length;
    expect(inDb(Math.max(...powers) / average)).toBeLessThan(14);
  }
});

it("is wide", async () => {
  const [left, right] = await respond({}, 1);
  const shared = left.reduce((sum, value, i) => sum + value * right[i], 0);
  expect(Math.abs(shared) / Math.sqrt(powerOf(left) * powerOf(right))).toBeLessThan(0.15);
});

it("is about as loud as the voice at any size and length", async () => {
  for (const size of [0, 50, 100]) {
    for (const seconds of [1, 6]) {
      const [left] = await respond({ size, seconds }, seconds * 1.2);
      expect(Math.abs(inDb(powerOf(left)))).toBeLessThan(3);
    }
  }
});

it("keeps the voice exactly as it is", async () => {
  const voice = noise(960);
  expect(await runEffect(reverbEffect, { mix: 100 }, [voice])).toEqual([voice, voice]);
});

it("works out another room before it has to be heard", async () => {
  const processor = await reverbEffect.create({
    sampleRate: SECOND,
    maxFrames: 480,
    inputChannels: 1,
    outputChannels: 2,
    voice: NO_VOICE,
  });
  processor.setParams(resolveParams(reverbEffect.params, {}));
  processor.reset(0);
  processor.setParams(resolveParams(reverbEffect.params, { size: 90, seconds: 4 }));

  const input = [noise(480)];
  const output = [new Float32Array(480), new Float32Array(480)];
  const from = vi.spyOn(Array, "from");
  const map = vi.spyOn(Array.prototype, "map");
  for (let blocks = 0; blocks < 20; blocks++) processor.process(input, output, 480);
  const calls = [from.mock.calls.length, map.mock.calls.length];
  from.mockRestore();
  map.mockRestore();
  expect(calls).toEqual([0, 0]);
});
