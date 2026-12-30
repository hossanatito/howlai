import { describe, expect, it } from "vitest";
import { loudnessOf } from "../testing/loudness-of";
import { loudest, noise, sine } from "../testing/signals";
import { arraySource } from "../testing/sources";
import { truePeakDb } from "../testing/true-peak";
import { testDelay, testEcho, testGain, testPosition, use } from "../testing/test-modules";
import { createBlock } from "./audio";
import { effects } from "./effects";
import { chooseLevels } from "./level/levels";
import { createRegistry, type ModuleDefinition } from "./module";
import { createRenderer, type MixSettings, type Renderer, type RendererOptions } from "./renderer";
import type { ToneCurve } from "./tone/tone-curve";
import { TONE_HZ } from "./tone/voice-tone";
import { NO_VOICE } from "./voice/analysis";

/** Passes the voice on, a little later. */
const voiceDelay: ModuleDefinition = { ...testDelay, type: "voice-delay", stage: "voice" };
const voiceGain: ModuleDefinition = { ...testGain, type: "voice-gain", stage: "voice" };
const registry = createRegistry([
  testGain,
  testDelay,
  testEcho,
  testPosition,
  voiceDelay,
  voiceGain,
]);
const unity: MixSettings = {
  vocalOffsetFrames: 0,
  beatGainDb: 0,
  beatMuted: false,
  duckDb: 0,
  vocalTrimDb: 0,
  vocalTone: null,
};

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
    vocalPeaks: null,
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

const LONG_ROOM = { mix: 100, brightness: 100 };
const endings: Record<string, RendererOptions["modules"]> = {
  "an echo a second late into a hall": [
    use("delay", { timeMs: 1_000, feedback: 0, mix: 100 }),
    use("reverb", { ...LONG_ROOM, seconds: 3 }),
  ],
  "echoes and a hall that fade alike": [
    use("delay", { timeMs: 300, feedback: 55, mix: 100, brightness: 100 }),
    use("reverb", { ...LONG_ROOM, seconds: 3 }),
  ],
  "the longest echoes into the longest hall": [
    use("delay", { timeMs: 1_000, feedback: 70, mix: 100, brightness: 100 }),
    use("reverb", { ...LONG_ROOM, seconds: 8, size: 100 }),
  ],
};

describe("the end of a song", () => {
  it.each(Object.entries(endings))("does not cut off %s", async (_, modules) => {
    // It stops in the middle of a loud note.
    const vocal = arraySource(sine(220, 96_000, 0.5));
    const renderer = await build({ vocal, modules, registry: effects });
    const output = renderAll(renderer);
    const last = output.map((channel) => channel.subarray(-2_400));
    const leftDb = 20 * Math.log10(loudestOf(last) / loudestOf(output));
    expect(leftDb).toBeLessThan(-75);
  });
});

const loudestOf = (block: readonly Float32Array[]) => Math.max(...block.map(loudest));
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

  it("changes nothing when only some of the effects could be updated in place", async () => {
    const renderer = await build({ vocal: arraySource(tone), modules: [use("voice-gain")] });
    const louder = [use("voice-gain", { gainDb: 12 }), use("test-gain")];
    expect(renderer.updateModules(louder)).toBe(false);
    expect(renderAll(renderer)).toEqual([tone]);
  });
});

describe("hearing the original", () => {
  const SECOND = 48_000;
  const take = sine(200, 4 * SECOND, 0.2);
  const vocal = arraySource(take);
  /** Late and louder, so that both the place and the loudness have to be made up for. */
  const modules = [use("test-delay", { frames: 480 }), use("test-gain", { gainDb: 3 })];
  const largestStep = (signal: Float32Array) =>
    signal.reduce((max, v, i) => (i ? Math.max(max, Math.abs(v - signal[i - 1])) : 0), 0);

  /** Renders the song, doing something at some frames on the way. */
  async function play(
    options: Partial<RendererOptions>,
    changes: Readonly<Record<number, (renderer: Renderer) => void>>,
    blockFrames = 480,
  ) {
    const renderer = await build({ vocal, modules, canCompare: true, ...options });
    const output = createBlock(renderer.channels, take.length);
    for (let from = 0; from < take.length; from += blockFrames) {
      if (from in changes) changes[from](renderer);
      const block = output.map((channel) => channel.subarray(from, from + blockFrames));
      renderer.render(block, block[0].length);
    }
    return output;
  }
  const on = (renderer: Renderer) => {
    renderer.hearOriginal(true);
  };
  const off = (renderer: Renderer) => {
    renderer.hearOriginal(false);
  };
  /** What a stretch of the output has to be multiplied by to be this stretch of the take. */
  function gainOver(output: Float32Array, from: number, frames: number, moved = 0): number {
    const sound = output.subarray(from, from + frames);
    const original = take.subarray(from - moved, from - moved + frames);
    const gain = loudest(sound) / loudest(original);
    const louder = original.map((value) => value * gain);
    // The gain may still be on its way. Being a single frame off would make a difference of 0.005.
    expect(furthestApart(sound, louder)).toBeLessThan(1e-3);
    return gain;
  }

  it("plays the untouched vocal in place of the effects, at the same spot", async () => {
    const [output] = await play({}, { [SECOND]: on });
    const gain = gainOver(output, 3 * SECOND, 4_800);
    // It is on its way to being as loud as the effects.
    expect(gain).toBeGreaterThan(1.05);
    expect(gain).toBeLessThan(1.42);
  });

  it("fades both ways without a click", async () => {
    const [output] = await play({}, { [SECOND]: on, [2 * SECOND]: off });
    const [untouched] = await play({}, {});
    expect(largestStep(output)).toBeLessThan(largestStep(untouched) * 1.2);
  });

  it("brings back exactly what would have been heard without comparing", async () => {
    const [output] = await play({}, { [SECOND]: on, [2 * SECOND]: off });
    const [expected] = await play({ canCompare: false }, {});
    expect(output.subarray(0, SECOND)).toEqual(expected.subarray(0, SECOND));
    expect(output.subarray(SECOND + 480, 2 * SECOND)).not.toEqual(
      expected.subarray(SECOND + 480, 2 * SECOND),
    );
    expect(output.subarray(2 * SECOND + 480)).toEqual(expected.subarray(2 * SECOND + 480));
  });

  it("starts with it, if asked before", async () => {
    const renderer = await build({ vocal, modules, canCompare: true });
    renderer.hearOriginal(true);
    renderer.seek(SECOND);
    const output = createBlock(1, 480);
    renderer.render(output, 480);
    expect(output[0]).toEqual(take.slice(SECOND, SECOND + 480));
  });

  it("keeps the beat, its ducking and the ceiling", async () => {
    const beat = arraySource(noise(take.length, 0.9, 1), noise(take.length, 0.9, 2));
    const vocalPeaks = new Float32Array(Math.ceil(take.length / 1_024)).fill(0.2);
    const levels = { vocalDb: 6, beatDb: 0 };
    const mix = { ...unity, duckDb: 6 };
    const compared = await play({ beat, vocalPeaks, levels, mix }, { 0: on });
    // Without effects, this is what is left once both have the same loudness.
    const plain = { beat, vocalPeaks, levels, mix, modules: [], canCompare: false };
    const expected = await play(plain, {});
    const inSame = modules.map((module) => ({ ...module, params: { gainDb: 0, frames: 480 } }));
    const same = await play({ beat, vocalPeaks, levels, mix, modules: inSame }, { 0: on });
    for (const channel of compared) expect(truePeakDb(channel)).toBeLessThan(-0.9);
    same.forEach((channel, c) => {
      const from = SECOND;
      expect(furthestApart(channel.subarray(from), expected[c].subarray(from))).toBeLessThan(2e-3);
    });
  });

  it("follows a nudge", async () => {
    const beat = arraySource(silence(take.length));
    const nudge = (renderer: Renderer) => {
      renderer.updateMix({ ...unity, vocalOffsetFrames: 960 });
    };
    const [output] = await play({ beat }, { 0: on, [2 * SECOND]: nudge });
    gainOver(output, 3 * SECOND, 4_800, 960);
    expect(largestStep(output)).toBeLessThan(0.012);
  });

  it("changes nothing for an export", async () => {
    const exported = await play({ canCompare: false }, { 0: on });
    expect(exported).toEqual(await play({ canCompare: false }, {}));
  });

  it("gives the same audio whatever the block size", async () => {
    const changes = { 48_000: on, 144_000: off };
    const expected = await play({}, changes);
    expect(await play({}, changes, 320)).toEqual(expected);
    expect(await play({}, changes, 6_000)).toEqual(expected);
  });

  it("plays the vocal as it is when there are no effects", async () => {
    const [output] = await play({ modules: [] }, { [SECOND]: on });
    expect(furthestApart(output, take)).toBeLessThan(1e-6);
  });
});

describe("rendering in pieces", () => {
  const options = {
    vocal: arraySource(noise(20_000, 0.4, 1)),
    beat: arraySource(noise(24_000, 0.4, 2), noise(24_000, 0.4, 3)),
    mix: {
      vocalOffsetFrames: -777,
      beatGainDb: -3,
      beatMuted: false,
      duckDb: 0,
      vocalTrimDb: 0,
      vocalTone: null,
    },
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
    const voice = {
      pitch: Float32Array.of(220),
      pulses: Float64Array.of(-240, 0, 240),
      level: Float32Array.of(-20),
      noise: Float32Array.of(0.5),
      breaths: Uint32Array.of(0, 1),
    };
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

describe("the trim of a preset", () => {
  const vocal = arraySource(sine(220, 9_600, 0.1));
  const modules = [use("test-echo", { feedback: 0.3 })];
  const twice = { ...unity, vocalTrimDb: 20 * Math.log10(2) };

  it("is applied after its effects, and leaves the beat alone", async () => {
    const beat = arraySource(noise(24_000, 0.1));
    const [plain] = renderAll(await build({ vocal, modules }));
    const [trimmed] = renderAll(await build({ vocal, modules, mix: twice }));
    plain.forEach((value, i) => {
      expect(trimmed[i]).toBeCloseTo(2 * value, 6);
    });
    const both = { vocal, beat, modules };
    const [mixed] = renderAll(await build({ ...both, mix: twice }));
    const [beatAlone] = renderAll(await build({ ...both, mix: twice, mode: "beat" }));
    beatAlone.forEach((value, i) => {
      expect(mixed[i] - value).toBeCloseTo(trimmed[i], 6);
    });
  });

  it("changes smoothly", async () => {
    const steady = arraySource(new Float32Array(9_600).fill(0.1));
    const renderer = await build({ vocal: steady });
    const output = createBlock(1, 9_600);
    renderer.render([output[0].subarray(0, 4_800)], 4_800);
    renderer.updateMix(twice);
    renderer.render([output[0].subarray(4_800)], 4_800);
    const steps = output[0].map((value, i) => (i > 0 ? Math.abs(value - output[0][i - 1]) : 0));
    expect(output[0][4_799]).toBeCloseTo(0.1, 6);
    expect(output[0][9_599]).toBeCloseTo(0.2, 6);
    expect(loudest(steps)).toBeLessThan(0.001);
  });
});

describe("the tone of the vocal", () => {
  /** A hill of `db` around 1 kHz, and a little quieter as a whole. */
  const hill = (db: number): ToneCurve => ({
    db: TONE_HZ.map((hz) => db * Math.exp(-0.5 * (2 * Math.log2(hz / 1_000)) ** 2)),
    gainDb: -2,
  });
  const withTone = (vocalTone: ToneCurve | null): MixSettings => ({ ...unity, vocalTone });
  const SECOND = 48_000;
  const tone = sine(1_000, 2 * SECOND, 0.1);
  const vocal = arraySource(tone);
  const loudnessInDb = (signal: Float32Array) =>
    10 * Math.log10(signal.reduce((sum, value) => sum + value ** 2, 0) / signal.length);

  it("comes after the effects", async () => {
    const modules = [use("test-gain", { gainDb: 6 })];
    const [plain] = renderAll(await build({ vocal, modules }));
    const [toned] = renderAll(await build({ vocal, modules, mix: withTone(hill(6)) }));
    const middle = (signal: Float32Array) => signal.subarray(SECOND / 2, SECOND);
    expect(loudnessInDb(middle(toned)) - loudnessInDb(middle(plain))).toBeCloseTo(6 - 2, 0);
  });

  it("is heard in the vocal alone, and leaves the beat alone", async () => {
    const beat = arraySource(noise(3 * SECOND, 0.2));
    const mix = withTone(hill(6));
    const [song] = renderAll(await build({ vocal, beat, mix }));
    const [voice] = renderAll(await build({ vocal, beat, mix, mode: "vocal" }));
    const [music] = renderAll(await build({ beat }));
    const rest = song.map((value, i) => value - (voice[i] ?? 0));
    expect(loudest(rest.map((value, i) => value - music[i]))).toBeLessThan(1e-6);
    expect(loudest(voice)).toBeGreaterThan(0.14);
  });

  it("glides to another one while it plays, and to none", async () => {
    const renderer = await build({ vocal, mix: withTone(hill(6)) });
    const output = createBlock(1, SECOND);
    const part = (from: number, to: number) => {
      renderer.render([output[0].subarray(from, to)], to - from);
    };
    part(0, 10_000);
    renderer.updateMix(withTone(hill(-6)));
    part(10_000, 20_000);
    renderer.updateMix(withTone(null));
    part(20_000, SECOND);
    const steps = output[0].map((value, i) => (i > 0 ? value - output[0][i - 1] : 0));
    const steepest = 0.1 * 10 ** (4 / 20) * 2 * Math.PI * (1_000 / 48_000);
    expect(loudest(steps.subarray(2_000))).toBeLessThan(1.1 * steepest);
    expect(output[0].subarray(30_000)).toEqual(tone.subarray(30_000, SECOND));
  });

  it("goes on undisturbed when something else in the mix changes", async () => {
    const mix = withTone(hill(6));
    const [once] = renderAll(await build({ vocal, mix }));
    const renderer = await build({ vocal, mix });
    const output = createBlock(1, once.length);
    for (let from = 0; from < once.length; from += 500) {
      renderer.updateMix({ ...mix, vocalTone: hill(6) });
      renderer.render([output[0].subarray(from, from + 500)], Math.min(500, once.length - from));
    }
    expect(output[0]).toEqual(once);
  });

  it("is the same after a jump in the song", async () => {
    const low = arraySource(sine(110, 2 * SECOND, 0.5));
    const db = TONE_HZ.map((hz) => (hz < 130 ? 9 : 0));
    const renderer = await build({ vocal: low, mix: withTone({ db, gainDb: 0 }) });
    const [whole] = renderAll(renderer);
    const [half] = renderAll(renderer, 4_096, SECOND);
    expect(loudest(half.map((value, i) => value - whole[SECOND + i]))).toBeLessThan(1e-3);
  });

  it("rings on to its end", async () => {
    const low = arraySource(sine(110, SECOND + 200, 0.5));
    const db = TONE_HZ.map((hz) => (hz < 130 ? 9 : 0));
    const renderer = await build({ vocal: low, mix: withTone({ db, gainDb: 0 }) });
    const [output] = renderAll(renderer);
    expect(output.length).toBeGreaterThan(SECOND + 200);
    expect(loudest(output.subarray(-100))).toBeLessThan(loudest(output) * 1e-4);
    renderer.updateMix(unity);
    expect(renderer.totalFrames).toBe(SECOND + 200);
  });

  it("leaves the original as it is, and as loud as the effects", async () => {
    const hiss = noise(20 * SECOND, 0.3);
    const mix = withTone(hill(9));
    const renderer = await build({ vocal: arraySource(hiss), mix, canCompare: true });
    const [toned] = renderAll(renderer);
    renderer.hearOriginal(true);
    const [original] = renderAll(renderer);
    const loudnessAtEnd = (signal: Float32Array) =>
      loudnessOf([signal.subarray(16 * SECOND, 20 * SECOND)]);
    expect(Math.abs(loudnessAtEnd(original) - loudnessAtEnd(toned))).toBeLessThan(0.5);
    const [heard, sung] = [original, hiss].map((signal) =>
      signal.subarray(16 * SECOND, 17 * SECOND),
    );
    const gain = loudest(heard) / loudest(sung);
    expect(loudest(heard.map((value, i) => value - gain * sung[i]))).toBeLessThan(0.01);
  });

  it("changes no sample when there is none", async () => {
    const [output] = renderAll(await build({ vocal }));
    expect(output).toEqual(tone);
  });
});

describe("ducking", () => {
  const SECOND = 48_000;
  /** Shows the gain of the beat in what comes out. */
  const steady = new Float32Array(5 * SECOND).fill(0.5);
  const beat = arraySource(steady, steady);
  /** The waveform says that there is a word from 0.5 to 1.5 seconds. The take itself is silent. */
  const vocal = arraySource(silence(2 * SECOND));
  const vocalPeaks = Float32Array.from({ length: Math.ceil((2 * SECOND) / 1_024) }, (_, peak) => {
    const seconds = (peak * 1_024) / SECOND;
    return seconds >= 0.5 && seconds < 1.5 ? 0.5 : 0;
  });
  const sources = { vocal, beat, vocalPeaks };
  const ducked = { ...unity, duckDb: 6 };
  const inDb = (value: number) => 20 * Math.log10(value / 0.5);

  it("turns the beat down while there is a voice, and not after", async () => {
    const mix = { ...ducked, vocalOffsetFrames: SECOND };
    const [left, right] = renderAll(await build({ ...sources, mix }));
    expect(right).toEqual(left);
    expect(left[0]).toBe(0.5);
    expect(left[1.4 * SECOND]).toBe(0.5);
    expect(inDb(left[1.7 * SECOND])).toBeCloseTo(-6, 1);
    expect(inDb(left[2.5 * SECOND])).toBeCloseTo(-6, 1);
    expect(inDb(left[4.5 * SECOND])).toBeCloseTo(0, 1);
  });

  it("listens to the voice at the level it is played at", async () => {
    const quiet = vocalPeaks.map((peak) => peak / 20);
    const levels = { vocalDb: 20, beatDb: 0 };
    const at = async (options: Partial<RendererOptions>) =>
      renderAll(await build({ ...sources, vocalPeaks: quiet, mix: ducked, ...options }))[0][SECOND];
    expect(await at({ levels: null })).toBe(0.5);
    expect(inDb(await at({ levels }))).toBeCloseTo(-6, 1);
  });

  it.each([
    ["at 0 dB", { mix: unity }],
    ["without a vocal", { mix: ducked, vocal: null }],
    ["while recording", { mix: ducked, mode: "beat" }],
    ["when the waveform is not known", { mix: ducked, vocalPeaks: null }],
  ] as const)("leaves the beat alone %s", async (_, options) => {
    expect(renderAll(await build({ ...sources, ...options }))[0]).toEqual(steady);
  });

  it("gives the same audio in pieces and from the middle", async () => {
    const [whole] = renderAll(await build({ ...sources, mix: ducked }));
    expect(renderAll(await build({ ...sources, mix: ducked }), 333)[0]).toEqual(whole);
    for (const from of [23_001, 60_000]) {
      const [part] = renderAll(await build({ ...sources, mix: ducked }), 4_096, from);
      expect(part).toEqual(whole.slice(from));
    }
  });

  it.each([
    ["the slider moves", { duckDb: 0 }],
    ["the vocal is nudged", { duckDb: 12, vocalOffsetFrames: 24_000 }],
  ])("does not click when %s", async (_, change) => {
    const mix = { ...unity, duckDb: 12 };
    const renderer = await build({ ...sources, mix });
    const output = createBlock(2, 2 * SECOND);
    const part = (from: number, to: number) => output.map((channel) => channel.subarray(from, to));
    renderer.render(part(0, 36_000), 36_000);
    renderer.updateMix({ ...mix, ...change });
    renderer.render(part(36_000, 96_000), 60_000);
    const steps = output[0].map((value, i) => (i > 0 ? Math.abs(value - output[0][i - 1]) : 0));
    expect(inDb(output[0][35_999])).toBeLessThan(-11);
    expect(loudest(steps)).toBeLessThan(0.01);
    expect(output[0][36_600]).toBeCloseTo(0.5, 3);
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
