import { expect, it } from "vitest";
import { arraySource, describeModuleContract, drain, noise, sing, use } from "../../testing";
import { createBlock } from "../audio";
import { effects } from "../effects";
import type { ParamValues } from "../params";
import { createRenderer, type Renderer } from "../renderer";
import { NO_VOICE, type VoiceAnalysis } from "../voice/analysis";
import { studyVoice } from "../voice/study";
import { gateEffect } from "./gate-effect";

const HOP = 240;
/** A room at -50 dB, one second of singing, one of rest, and one of singing. */
const ROOM = 10 ** (-50 / 20) * Math.sqrt(3);
const pitch = Float32Array.from({ length: 600 }, (_, hop) => (hop < 200 || hop >= 400 ? 200 : 0));
const take = sing(pitch, { breath: ROOM });

interface GateOptions {
  readonly params?: ParamValues;
  readonly voice?: VoiceAnalysis;
}

const open = (audio: Float32Array, { params = {}, voice }: GateOptions = {}) =>
  createRenderer({
    vocal: arraySource(audio),
    voice: voice ?? drain(studyVoice(arraySource(audio))),
    beat: null,
    mix: {
      vocalOffsetFrames: 0,
      beatGainDb: 0,
      beatMuted: false,
      duckDb: 0,
      vocalTrimDb: 0,
      vocalTone: null,
    },
    modules: [use("gate", params)],
    registry: effects,
    mode: "mix",
    levels: null,
    vocalPeaks: null,
  });

function play(renderer: Renderer, frames: number): Float32Array {
  const output = createBlock(1, frames);
  renderer.render(output, frames);
  return output[0];
}

/** How much louder a stretch became, in dB. */
function change(before: Float32Array, after: Float32Array, fromHop: number, toHop: number) {
  const power = (audio: Float32Array) =>
    audio.subarray(fromHop * HOP, toHop * HOP).reduce((sum, value) => sum + value ** 2, 0);
  return 10 * Math.log10(power(after) / power(before));
}

describeModuleContract(gateEffect, [
  { sensitivityDb: 6, depthDb: 30 },
  { sensitivityDb: 24, depthDb: 0 },
]);

it("turns down what is between the notes, and leaves the notes alone", async () => {
  const output = play(await open(take), take.length);
  expect(change(take, output, 320, 390)).toBeCloseTo(-18, 0);
  for (let hop = 4; hop < 196; hop++) {
    expect(change(take, output, hop, hop + 1)).toBeGreaterThan(-0.01);
    expect(change(take, output, 400 + hop, 401 + hop)).toBeGreaterThan(-0.01);
  }
});

it("leaves a consonant alone", async () => {
  const audio = take.slice();
  const burst = noise(12 * HOP, 10 ** (-30 / 20) * Math.sqrt(3), 5);
  burst.forEach((value, i) => (audio[310 * HOP + i] += value));
  const output = play(await open(audio), audio.length);
  expect(change(audio, output, 298, 303)).toBeLessThan(-15);
  expect(change(audio, output, 310, 322)).toBeGreaterThan(-0.01);
});

it("does not swallow words when no notes are known", async () => {
  // The second word is 17 dB quieter than the first. Between them is only the room.
  const audio = take.map((value, i) => (i >= 400 * HOP ? value / 7 : value));
  const voice = drain(studyVoice(arraySource(audio)));
  const unknown = { ...voice, pitch: new Float32Array(voice.pitch.length) };
  const output = play(await open(audio, { voice: unknown }), audio.length);
  expect(change(audio, output, 320, 390)).toBeLessThan(-15);
  for (let hop = 4; hop < 196; hop++) {
    expect(change(audio, output, hop, hop + 1)).toBeGreaterThan(-0.1);
    expect(change(audio, output, 400 + hop, 401 + hop)).toBeGreaterThan(-0.1);
  }
});

it("sounds the same after a seek", async () => {
  const whole = play(await open(take), take.length);
  const renderer = await open(take);
  renderer.seek(70_001);
  expect(play(renderer, 40_000)).toEqual(whole.slice(70_001, 110_001));
});

it("moves to new settings without a click", async () => {
  // A steady hum with a note known only in its second half, so that the first half is turned down.
  const hum = Float32Array.from({ length: 96_000 }, (_, i) => 0.1 * Math.sin(i / 50));
  const level = new Float32Array(400).fill(-60);
  const voice = {
    ...NO_VOICE,
    pitch: new Float32Array(400).fill(200, 300),
    pulses: Float64Array.of(-240),
    level,
  };
  const renderer = await open(hum, { voice });
  play(renderer, 24_000);
  const output = [play(renderer, 512)];
  for (const depthDb of [0, 30, 10]) {
    renderer.updateModules([use("gate", { depthDb })]);
    output.push(play(renderer, 200), play(renderer, 1_024));
  }
  const joined = Float32Array.from(output.flatMap((part) => [...part]));
  const largestStep = joined.reduce(
    (max, value, i) => (i > 0 ? Math.max(max, Math.abs(value - joined[i - 1])) : 0),
    0,
  );
  expect(largestStep).toBeLessThan(0.0035);
  expect(Math.abs(joined[511])).toBeLessThan(0.02);
});
