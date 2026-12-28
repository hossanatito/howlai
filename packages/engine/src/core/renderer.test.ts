import { describe, expect, it } from "vitest";
import { loudest, noise, sine } from "../testing/signals";
import { arraySource } from "../testing/sources";
import { testDelay, testEcho, testGain, use } from "../testing/test-modules";
import { createBlock } from "./audio";
import { createRegistry } from "./module";
import { createRenderer, type MixSettings, type Renderer, type RendererOptions } from "./renderer";

const registry = createRegistry([testGain, testDelay, testEcho]);
const unity: MixSettings = { vocalOffsetFrames: 0, beatGainDb: 0, beatMuted: false };

const build = (options: Partial<RendererOptions>) =>
  createRenderer({
    vocal: null,
    beat: null,
    mix: unity,
    modules: [],
    registry,
    mode: "mix",
    ...options,
  });

function renderAll(renderer: Renderer, blockFrames = 4_096, from = 0): Float32Array[] {
  const output = createBlock(renderer.channels, renderer.totalFrames - from);
  renderer.seek(from);
  for (let start = 0; start < output[0].length; start += blockFrames) {
    const block = output.map((channel) => channel.subarray(start, start + blockFrames));
    renderer.render(block, block[0].length);
  }
  return output;
}

const silence = (frames: number) => new Float32Array(frames);
const join = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((part) => [...part]));

describe("a vocal on its own", () => {
  it("comes out exactly as it went in, in mono", async () => {
    const vocal = noise(10_000);
    const mix = { ...unity, vocalOffsetFrames: -500 };
    expect(renderAll(await build({ vocal: arraySource(vocal), mix }))).toEqual([vocal]);
  });

  it("is not moved by an effect that takes time to work", async () => {
    const vocal = noise(10_000);
    const modules = [use("test-delay", { frames: 700 })];
    expect(renderAll(await build({ vocal: arraySource(vocal), modules }))).toEqual([vocal]);
  });

  it("keeps ringing until the last effect has finished", async () => {
    const modules = [use("test-echo", { feedback: 0.5 })];
    const renderer = await build({ vocal: arraySource(noise(5_000)), modules });
    const [output] = renderAll(renderer);
    expect(output.length).toBeGreaterThan(5_000 + 4_800);
    expect(loudest(output.subarray(5_000, 9_800))).toBeGreaterThan(0.1);
    expect(loudest(output.subarray(-100))).toBeLessThan(0.001);
  });
});

describe("a vocal with a beat", () => {
  const vocal = noise(6_000, 0.4, 1);
  const beat = [noise(8_000, 0.4, 2), noise(8_000, 0.4, 3)];
  const sources = { vocal: arraySource(vocal), beat: arraySource(...beat) };

  it("lasts as long as the longer of the two", async () => {
    const late = { ...unity, vocalOffsetFrames: 3_000 };
    expect((await build(sources)).totalFrames).toBe(8_000);
    expect((await build({ ...sources, mix: late })).totalFrames).toBe(9_000);
  });

  it("adds them together in stereo", async () => {
    const output = renderAll(await build(sources));
    expect(output).toHaveLength(2);
    output.forEach((channel, c) => {
      expect(channel[100]).toBeCloseTo(vocal[100] + beat[c][100], 6);
      expect(channel[7_000]).toBe(beat[c][7_000]);
    });
  });

  it.each([
    ["later", 1_000, join(silence(1_000), vocal)],
    ["earlier", -1_000, vocal.slice(1_000)],
  ])(
    "exports the vocal alone in time with the beat when it sits %s",
    async (_, offset, expected) => {
      const mix = { ...unity, vocalOffsetFrames: offset };
      expect(renderAll(await build({ ...sources, mix, mode: "vocal" }))).toEqual([expected]);
    },
  );

  it("plays the beat alone for recording", async () => {
    expect(renderAll(await build({ ...sources, mode: "beat" }))).toEqual(beat);
  });

  it("keeps effects on the vocal and off the beat, and both in time", async () => {
    const modules = [use("test-delay", { frames: 333 }), use("test-gain", { gainDb: -60 })];
    const [left] = renderAll(await build({ ...sources, modules }));
    expect(left[2_000]).toBeCloseTo(vocal[2_000] * 0.001 + beat[0][2_000], 6);
  });

  it("sets the beat's level in decibels, and mutes it", async () => {
    const quieter = { ...unity, beatGainDb: -6.0206 };
    const [left] = renderAll(await build({ ...sources, vocal: null, mix: quieter }));
    expect(left[4_000]).toBeCloseTo(beat[0][4_000] / 2, 5);
    const muted = { ...unity, beatMuted: true };
    expect(renderAll(await build({ ...sources, vocal: null, mix: muted }))).toEqual([
      silence(8_000),
      silence(8_000),
    ]);
  });
});

describe("changes while playing", () => {
  const tone = sine(200, 48_000, 0.5);
  const largestStep = (signal: Float32Array) =>
    signal.reduce((max, v, i) => (i ? Math.max(max, Math.abs(v - signal[i - 1])) : 0), 0);

  async function renderWithChange(options: Partial<RendererOptions>, change: Partial<MixSettings>) {
    const renderer = await build(options);
    const output = createBlock(renderer.channels, 24_000);
    const half = (from: number) => output.map((channel) => channel.subarray(from, from + 12_000));
    renderer.render(half(0), 12_000);
    renderer.updateMix({ ...unity, ...change });
    renderer.render(half(12_000), 12_000);
    return output[0];
  }

  it.each([
    ["muting the beat", { beatMuted: true }],
    ["turning the beat down", { beatGainDb: -20 }],
  ])("does not click when %s", async (_, change) => {
    const output = await renderWithChange({ beat: arraySource(tone, tone) }, change);
    expect(largestStep(output)).toBeLessThan(0.02);
  });

  it("does not click when the vocal is nudged", async () => {
    const options = {
      vocal: arraySource(tone),
      beat: arraySource(silence(48_000), silence(48_000)),
    };
    const output = await renderWithChange(options, { vocalOffsetFrames: 120 });
    expect(largestStep(output)).toBeLessThan(0.02);
    expect(output[20_000]).toBeCloseTo(tone[19_880], 6);
  });

  it("says when effects changed too much to update in place", async () => {
    const renderer = await build({ vocal: arraySource(tone) });
    expect(renderer.updateModules([])).toBe(true);
    expect(renderer.updateModules([use("test-gain")])).toBe(false);
  });
});

describe("rendering in pieces", () => {
  const options = {
    vocal: arraySource(noise(20_000, 0.4, 1)),
    beat: arraySource(noise(24_000, 0.4, 2), noise(24_000, 0.4, 3)),
    mix: { vocalOffsetFrames: -777, beatGainDb: -3, beatMuted: false },
    modules: [use("test-gain", { gainDb: 3 }), use("test-delay", { frames: 480 })],
  };

  it("gives the same audio whatever the block size", async () => {
    const expected = renderAll(await build(options));
    expect(renderAll(await build(options), 333)).toEqual(expected);
    expect(renderAll(await build(options), 1)).toEqual(expected);
  });

  it("gives the same audio from the middle as from the start", async () => {
    const [whole] = renderAll(await build(options));
    const [part] = renderAll(await build(options), 4_096, 9_001);
    expect(part).toEqual(whole.slice(9_001));
  });
});
