import { expect, it } from "vitest";
import { arraySource, describeModuleContract, renderSong, sine, use } from "../../testing";
import { NO_VOICE, type VoiceAnalysis } from "../voice/analysis";
import { breathCurve } from "./breath-curve";
import { breathsEffect } from "./breaths-effect";

const HOP = 240;
const voice: VoiceAnalysis = {
  ...NO_VOICE,
  pitch: new Float32Array(400),
  level: new Float32Array(400).fill(-50),
  breaths: Uint32Array.of(100, 160, 300, 340),
};
const audio = sine(200, 400 * HOP, 0.1);

/** The take with its breaths turned down, and how loud that makes it at a hop, in dB. */
async function turnDown(turnDownDb: number) {
  const modules = [use("breaths", { turnDownDb })];
  const [output] = await renderSong({ vocal: arraySource(audio), voice, modules });
  return output;
}

function changeAt(output: Float32Array, hop: number): number {
  const power = (sound: Float32Array) =>
    sound.subarray(hop * HOP, (hop + 5) * HOP).reduce((sum, value) => sum + value ** 2, 0);
  return 10 * Math.log10(power(output) / power(audio));
}

describeModuleContract(breathsEffect, [{ turnDownDb: 0 }, { turnDownDb: 24 }]);

it("turns a breath down by as much as it says, and nothing else", async () => {
  const output = await turnDown(12);
  expect(changeAt(output, 128)).toBeCloseTo(-12, 2);
  expect(changeAt(output, 318)).toBeCloseTo(-12, 2);
  for (const [from, to] of [
    [0, 102],
    [158, 302],
    [338, 400],
  ]) {
    expect(output.subarray(from * HOP, to * HOP)).toEqual(audio.subarray(from * HOP, to * HOP));
  }
});

it("never cuts a breath out", async () => {
  expect(changeAt(await turnDown(24), 128)).toBeCloseTo(-24, 2);
});

it("changes nothing at 0 dB", async () => {
  expect(await turnDown(0)).toEqual(audio);
});

it("fades in and out in even steps", () => {
  const curve = breathCurve(voice, 12);
  const db = Array.from(curve.subarray(100, 112), (gain) => Math.round(20 * Math.log10(gain) * 10));
  expect(db).toEqual([0, 0, 0, -15, -30, -45, -60, -75, -90, -105, -120, -120]);
  expect(curve.subarray(100, 160)).toEqual(curve.slice(100, 160).reverse());
});

it("knows breaths that begin and end the take", () => {
  const all = { ...voice, breaths: Uint32Array.of(0, 400) };
  const curve = breathCurve(all, 12);
  expect(curve).toHaveLength(400);
  expect(curve[200]).toBeCloseTo(10 ** (-12 / 20), 5);
});
