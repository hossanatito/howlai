import { describe, expect, it } from "vitest";
import {
  arraySource,
  describeModuleContract,
  drain,
  noise,
  sing,
  testGain,
  use,
} from "../../testing";
import { createBlock } from "../audio";
import { createRegistry } from "../module";
import type { ParamValues } from "../params";
import { createRenderer, type Renderer } from "../renderer";
import { studyVoice } from "../voice/study";
import { KEY_NAMES } from "./melody";
import { pitchEffect, withSongKey } from "./pitch-effect";

const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const cents = (a: number, b: number) => 1_200 * Math.log2(a / b);
const inC = { root: "C", scale: "major" };

const open = (audio: Float32Array, params: ParamValues) =>
  createRenderer({
    vocal: arraySource(audio),
    voice: drain(studyVoice(arraySource(audio))),
    beat: null,
    mix: { vocalOffsetFrames: 0, beatGainDb: 0, beatMuted: false, duckDb: 0, vocalTrimDb: 0 },
    modules: [use("pitch", params)],
    registry: createRegistry([pitchEffect]),
    mode: "mix",
    levels: null,
    vocalPeaks: null,
  });

function play(renderer: Renderer, frames: number): Float32Array {
  const output = createBlock(1, frames);
  renderer.render(output, frames);
  return output[0];
}

const tune = async (audio: Float32Array, params: ParamValues) =>
  play(await open(audio, params), audio.length);

/** The period around a frame, found by comparing just two neighbouring periods. */
function periodAt(audio: Float32Array, frame: number, guess: number): number {
  const likeness = (lag: number) => {
    let [product, a, b] = [0, 0, 0];
    for (let i = frame; i < frame + guess; i++) {
      product += audio[i] * audio[i + lag];
      a += audio[i] ** 2;
      b += audio[i + lag] ** 2;
    }
    return product / Math.sqrt(a * b);
  };
  let best = Math.round(guess * 0.85);
  for (let lag = best; lag < guess * 1.15; lag++) if (likeness(lag) > likeness(best)) best = lag;
  const [before, here, after] = [likeness(best - 1), likeness(best), likeness(best + 1)];
  return best + (0.5 * (before - after)) / (before - 2 * here + after);
}

describeModuleContract(pitchEffect, [
  { speedMs: 0 },
  { speedMs: 400, amount: 50, root: "A", scale: "minor" },
]);

describe("tuning", () => {
  it("changes nothing when there is nothing to correct", async () => {
    const audio = sing(new Float32Array(300).fill(hz(60.4)), { breath: 0.01 });
    expect(await tune(audio, { speedMs: 0, amount: 0 })).toEqual(audio);
  });

  it("leaves noise and silence exactly as they were", async () => {
    const audio = new Float32Array(60_000);
    audio.set(noise(40_000), 10_000);
    expect(await tune(audio, { speedMs: 0, ...inC })).toEqual(audio);
  });

  it("brings a scale that is up to 40 cents off into the key", async () => {
    const scale = [48, 50, 52, 53, 55, 57, 59, 60];
    const offsets = [0.4, -0.4, 0.3, -0.2, -0.35, 0.4, -0.3, 0.25];
    const hopsPerNote = 60;
    const pitch = Float32Array.from({ length: scale.length * hopsPerNote }, (_, hop) => {
      const index = Math.floor(hop / hopsPerNote);
      return hz(scale[index] + offsets[index]);
    });
    const tuned = await tune(sing(pitch, { breath: 0.002 }), { speedMs: 0, ...inC });
    const heard = drain(studyVoice(arraySource(tuned))).pitch;
    scale.forEach((note, index) => {
      const held = heard.slice(index * hopsPerNote + 8, (index + 1) * hopsPerNote - 8).sort();
      expect(Math.abs(cents(held[held.length / 2], hz(note))), `note ${note}`).toBeLessThan(5);
    });
    heard.forEach((value, hop) => {
      const before = heard[hop - 1];
      if (value > 0 && before > 0) expect(Math.abs(cents(value, before))).toBeLessThan(700);
    });
  });

  it("arrives within 10 ms with speed 0", async () => {
    const changeHop = 100;
    const pitch = Float32Array.from({ length: 200 }, (_, hop) =>
      hop < changeHop ? hz(57.3) : hz(58.7),
    );
    const tuned = await tune(sing(pitch), { speedMs: 0, ...inC });
    const period = 48_000 / hz(59);
    const after = periodAt(tuned, changeHop * 240 + 480, period);
    expect(Math.abs(cents(period, after))).toBeLessThan(5);
  });

  it("glides slowly with a high speed", async () => {
    // A slide up from A to a sharp B, over 40 ms.
    const pitch = Float32Array.from({ length: 200 }, (_, hop) =>
      hz(57 + 2.4 * Math.min(1, Math.max(0, (hop - 96) / 8))),
    );
    const tuned = await tune(sing(pitch), { speedMs: 200 });
    const heard = drain(studyVoice(arraySource(tuned))).pitch;
    // Right after the slide it is still sharp. Half a second later it is nearly there.
    expect(cents(heard[108], hz(59))).toBeGreaterThan(25);
    expect(Math.abs(cents(heard[195], hz(59)))).toBeLessThan(8);
  });

  it("glides without a click when settings change while singing", async () => {
    const audio = sing(new Float32Array(400).fill(hz(57.4)));
    const largestStep = (signal: Float32Array) =>
      signal.reduce((max, v, i) => (i ? Math.max(max, Math.abs(v - signal[i - 1])) : 0), 0);
    const renderer = await open(audio, { amount: 0 });
    const settings: ParamValues[] = [
      { speedMs: 0 },
      { speedMs: 0, root: "F♯", scale: "minor" },
      { speedMs: 0, amount: 0 },
      { speedMs: 200, root: "C", scale: "major" },
    ];
    for (const params of settings) {
      play(renderer, 12_345);
      expect(renderer.updateModules([use("pitch", params)])).toBe(true);
      expect(largestStep(play(renderer, 6_000))).toBeLessThan(2 * largestStep(audio));
    }
  });
});

describe("withSongKey", () => {
  const modules = [use("pitch", { speedMs: 0 }), use(testGain.type, { gainDb: 3 })];

  it("gives the key of the song to the effects that need it", () => {
    expect(withSongKey(modules, { root: KEY_NAMES.indexOf("A"), scale: "minor" })).toEqual([
      use("pitch", { speedMs: 0, root: "A", scale: "minor" }),
      modules[1],
    ]);
  });

  it("asks for the nearest note when the song has no key", () => {
    const keyed = withSongKey(modules, { root: 9, scale: "minor" });
    expect(withSongKey(keyed, null)[0].params).toMatchObject({ root: "nearest" });
  });
});
