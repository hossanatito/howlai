import { describe, expect, it } from "vitest";
import { loudest, noise, sine } from "../testing/signals";
import { arraySource } from "../testing/sources";
import { truePeakDb } from "../testing/true-peak";
import { testDelay, testEcho, testGain, testPosition, use } from "../testing/test-modules";
import { createBlock } from "./audio";
import { chooseLevels } from "./level/levels";
import { LoudnessMeter } from "./level/loudness";
import { createRegistry, type ModuleDefinition } from "./module";
import { createRenderer, type MixSettings, type Renderer, type RendererOptions } from "./renderer";
import { NO_VOICE } from "./voice/analysis";

/** Passes the voice on, a little later. */
const voiceDelay: ModuleDefinition = { ...testDelay, type: "voice-delay", stage: "voice" };
const registry = createRegistry([testGain, testDelay, testEcho, testPosition, voiceDelay]);
const unity: MixSettings = { vocalOffsetFrames: 0, beatGainDb: 0, beatMuted: false };

const build = (options: Partial<RendererOptions>) =>
  createRenderer({
    vocal: null,
    beat: null,
    mix: unity,
    modules: [],
    registry,
    mode: "mix",
    voice: NO_VOICE,
    levels: null,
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

  it.each([
    ["the beat slider moves", { beatGainDb: -20 }],
    ["the vocal is nudged", { vocalOffsetFrames: 60 }],
  ])("does not click when %s while the limiter is at work", async (_, change) => {
    const options = {
      vocal: arraySource(tone),
      beat: arraySource(tone, tone),
      levels: { vocalDb: 6, beatDb: 6 },
    };
    const output = await renderWithChange(options, change);
    expect(loudest(output)).toBeGreaterThan(0.8);
    expect(loudest(output)).toBeLessThan(0.9);
    expect(largestStep(output)).toBeLessThan(0.03);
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

describe("voice effects", () => {
  const vocal = arraySource(noise(20_000));
  const beat = arraySource(silence(24_000));
  const modules = [use("test-position", { frames: 300 }), use("test-delay", { frames: 480 })];
  const placed = (vocalOffsetFrames: number) => ({ ...unity, vocalOffsetFrames });

  /** What `test-position` puts out if it knows its place: the frame of the take. */
  const takeFrames = (from: number, offset: number, frames: number) =>
    Float32Array.from({ length: frames }, (_, i) => from + i - offset);

  it.each([1_200, -1_200])("stay in place after a seek, with an offset of %i", async (offset) => {
    const renderer = await build({ vocal, beat, modules, mix: placed(offset) });
    for (const from of [0, 5_000, 100]) {
      const output = createBlock(1, 3_000);
      renderer.seek(from);
      renderer.render(output, 3_000);
      expect(output[0]).toEqual(takeFrames(from, offset, 3_000));
    }
  });

  it("stay in place after a nudge", async () => {
    const position = [use("test-position", { frames: 300 })];
    const renderer = await build({ vocal, beat, modules: position, mix: placed(0) });
    const output = createBlock(1, 512);
    renderer.render(output, 512);
    renderer.updateMix(placed(700));
    renderer.render(output, 512);
    expect(output[0][511]).toBe(1_023 - 700);
    renderer.render(output, 512);
    expect(output[0]).toEqual(takeFrames(1_024, 700, 512));
  });

  it("run before sound effects, and add to the delay and the tail", async () => {
    const delays = [use("test-delay", { frames: 900 }), use("voice-delay", { frames: 700 })];
    const take = noise(9_000);
    expect(renderAll(await build({ vocal: arraySource(take), modules: delays }))).toEqual([take]);
  });

  it("let an echo ring on through a nudge", async () => {
    const take = noise(6_000);
    const echo = [use("voice-delay", { frames: 700 }), use("test-echo", { feedback: 0.9 })];
    const renderer = await build({ vocal: arraySource(take), beat, modules: echo });
    const output = createBlock(1, 20_000);
    for (let from = 0; from < 20_000; from += 500) {
      // Long after the vocal has ended, so all that is left is the echo.
      if (from === 14_000) renderer.updateMix(placed(-400));
      renderer.render([output[0].subarray(from, from + 500)], 500);
      expect(loudest(output[0].subarray(from, from + 500))).toBeGreaterThan(0.2);
    }
  });

  it("are given what is known about the voice", async () => {
    const voice = { pitch: Float32Array.of(220), pulses: Int32Array.of(-240, 0, 240) };
    const seen: unknown[] = [];
    const spy = (stage: "voice" | "sound"): ModuleDefinition => ({
      ...testGain,
      type: stage,
      stage,
      create: (context) => {
        seen.push(stage, context.voice);
        return testGain.create(context);
      },
    });
    await build({
      vocal,
      voice,
      modules: [use("voice"), use("sound")],
      registry: createRegistry([spy("voice"), spy("sound")]),
    });
    expect(seen).toEqual(["voice", voice, "sound", NO_VOICE]);
  });
});

describe("level and limiter", () => {
  const vocal = noise(9_000, 0.1, 1);
  const beat = [noise(12_000, 0.1, 2), noise(12_000, 0.1, 3)];
  const sources = { vocal: arraySource(vocal), beat: arraySource(...beat) };
  const levels = { vocalDb: 6, beatDb: -6 };

  it.each([
    ["quiet take", "vocal", -38, -16],
    ["loud beat", "beat", -6, -18],
  ] as const)("play a %s at its standard loudness", async (_, mode, decibels, loudness) => {
    const tone = atLevel(sine(997, 72_000, 1), decibels);
    const [vocal, beat] = [[tone], [tone, tone]];
    const renderer = await build({
      vocal: arraySource(...vocal),
      beat: arraySource(...beat),
      mode,
      levels: chooseLevels({ loudness: loudnessOf(vocal) }, { loudness: loudnessOf(beat) }),
    });
    expect(loudnessOf(renderAll(renderer))).toBeCloseTo(loudness, 1);
  });

  it.each([
    ["mix", 1, 1],
    ["vocal", 1, 0],
    ["beat", 0, 1],
  ] as const)("keep a %s in time", async (mode, hasVocal, hasBeat) => {
    const mix = { ...unity, vocalOffsetFrames: 700 };
    const modules = [use("test-delay", { frames: 333 })];
    const renderer = await build({ ...sources, mix, modules, mode, levels });
    const louder = atLevel(join(silence(700), vocal, silence(3_000)), 6);
    const quieter = atLevel(beat[0], -6);
    const expected = quieter.map((value, i) => hasVocal * louder[i] + hasBeat * value);
    for (const from of [0, 5_001]) {
      const [output] = renderAll(renderer, 4_096, from);
      expect(furthestApart(output, expected.subarray(from))).toBeLessThan(1e-6);
    }
  });

  it("never go over -1 dB true peak, however loud the material and the slider", async () => {
    const renderer = await build({
      vocal: arraySource(noise(12_000, 2, 1)),
      beat: arraySource(noise(12_000, 2, 2), noise(12_000, 2, 3)),
      mix: { ...unity, beatGainDb: 6 },
      levels: { vocalDb: 0, beatDb: 0 },
    });
    for (const from of [0, 5_001]) {
      for (const channel of renderAll(renderer, 4_096, from)) {
        expect(truePeakDb(channel)).toBeLessThan(-1);
        expect(loudest(channel)).toBeGreaterThan(0.5);
      }
    }
  });

  it("give voice effects the levelled vocal", async () => {
    let heard = 0;
    const listener: ModuleDefinition = {
      ...voiceDelay,
      type: "listener",
      latencyFrames: () => 0,
      create: () => ({
        setParams: () => undefined,
        reset: () => undefined,
        process: ([input]) => {
          heard = Math.max(heard, loudest(input));
        },
      }),
    };
    const options = { modules: [use("listener")], registry: createRegistry([listener]), levels };
    renderAll(await build({ vocal: arraySource(vocal), ...options }));
    expect(heard).toBeCloseTo(loudest(atLevel(vocal, 6)), 6);
  });

  it("give the same audio whatever the block size", async () => {
    const loud = { ...sources, levels: { vocalDb: 24, beatDb: 24 } };
    const expected = renderAll(await build(loud));
    expect(loudest(expected[0])).toBeLessThan(0.9);
    expect(loudest(expected[0])).toBeGreaterThan(0.6);
    expect(renderAll(await build(loud), 333)).toEqual(expected);
    expect(renderAll(await build(loud), 1)).toEqual(expected);
  });
});

const atLevel = (signal: Float32Array, decibels: number) =>
  signal.map((value) => value * 10 ** (decibels / 20));

const furthestApart = (a: Float32Array, b: Float32Array) =>
  a.reduce((max, value, i) => Math.max(max, Math.abs(value - b[i])), 0);

function loudnessOf(signal: Float32Array[]): number {
  const meter = new LoudnessMeter();
  meter.add(signal, signal[0].length);
  return meter.finish() ?? NaN;
}
