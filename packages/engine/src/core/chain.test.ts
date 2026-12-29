import { describe, expect, it } from "vitest";
import { impulse, noise, sine } from "../testing/signals";
import { testDelay, testEcho, testGain, testPosition, use } from "../testing/test-modules";
import type { AudioBlock } from "./audio";
import { createChain, type Chain } from "./chain";
import { createRegistry, type ModuleDefinition } from "./module";
import type { PresetModule } from "./preset";
import { delayEffect } from "./sound/delay-effect";
import { reverbEffect } from "./sound/reverb-effect";
import { NO_VOICE } from "./voice/analysis";

const clip: ModuleDefinition = {
  type: "clip",
  name: "Clip",
  stage: "sound",
  params: {},
  output: () => "same",
  latencyFrames: () => 0,
  tailFrames: () => 0,
  create: () => ({
    setParams: () => undefined,
    reset: () => undefined,
    process: (input, output, frames) => {
      for (let i = 0; i < frames; i++) output[0][i] = Math.min(0.5, Math.max(-0.5, input[0][i]));
    },
  }),
};

const spread: ModuleDefinition = {
  type: "spread",
  name: "Spread",
  stage: "sound",
  params: { wide: { kind: "switch", label: "Wide", default: true } },
  output: ({ wide }) => (wide === true ? "stereo" : "same"),
  latencyFrames: () => 0,
  tailFrames: () => 0,
  create: () => ({
    setParams: () => undefined,
    reset: () => undefined,
    process: (input, output, frames) => {
      output.forEach((channel, side) => {
        for (let i = 0; i < frames; i++) channel[i] = side === 0 ? input[0][i] : -input[0][i];
      });
    },
  }),
};

const registry = createRegistry([
  ...[testGain, testDelay, testEcho, testPosition, clip, spread],
  ...[delayEffect, reverbEffect],
]);
const MAX_FRAMES = 512;

const build = (...modules: PresetModule[]) =>
  createChain(modules, registry, {
    sampleRate: 48_000,
    maxFrames: MAX_FRAMES,
    inputChannels: 1,
    voice: NO_VOICE,
  });

/** Runs a mono signal through the chain; `before` runs ahead of each block. */
function run(chain: Chain, input: Float32Array, before?: (frame: number) => void): Float32Array[] {
  const result = Array.from({ length: chain.outputChannels }, () => new Float32Array(input.length));
  for (let start = 0; start < input.length; start += MAX_FRAMES) {
    before?.(start);
    const block: AudioBlock = [input.subarray(start, start + MAX_FRAMES)];
    chain.process(
      block,
      result.map((channel) => channel.subarray(start, start + MAX_FRAMES)),
      block[0].length,
    );
  }
  return result;
}

const countingFrom = (first: number, frames: number) =>
  Float32Array.from({ length: frames }, (_, i) => first + i);

const largestStep = (signal: Float32Array) =>
  signal.reduce((max, value, i) => (i ? Math.max(max, Math.abs(value - signal[i - 1])) : 0), 0);

describe("createChain", () => {
  it("passes audio through untouched when it is empty", async () => {
    const input = noise(2_000);
    const chain = await build();
    expect(run(chain, input)).toEqual([input]);
    expect([chain.latencyFrames, chain.tailFrames, chain.outputChannels]).toEqual([0, 0, 1]);
  });

  it("runs effects in the order they are listed", async () => {
    const input = new Float32Array(100).fill(0.4);
    const gain = use("test-gain", { gainDb: 6.0206 });
    const [gainFirst] = run(await build(gain, use("clip")), input);
    const [clipFirst] = run(await build(use("clip"), gain), input);
    expect(gainFirst[99]).toBeCloseTo(0.5, 5);
    expect(clipFirst[99]).toBeCloseTo(0.8, 5);
  });

  it("adds up the delay of every effect, including bypassed ones", async () => {
    const chain = await build(
      use("test-delay", { frames: 100 }),
      use("test-delay", { frames: 30 }, true),
    );
    expect(chain.latencyFrames).toBe(130);
    expect(run(chain, impulse(1_000))[0].indexOf(1)).toBe(130);
  });

  it("counts tails only for effects that are on", async () => {
    const on = await build(use("test-echo", { feedback: 0.5 }));
    const off = await build(use("test-echo", { feedback: 0.5 }, true));
    expect(on.tailFrames).toBeGreaterThan(0);
    expect(off.tailFrames).toBe(0);
  });

  it("adds up what comes late, and counts the longest fade once", async () => {
    const delay = use("delay", { timeMs: 300, feedback: 50 });
    const reverb = use("reverb", { seconds: 2, preDelayMs: 20 });
    const lateFrames = 14_400 + 480 + 960;
    const [echoesFade, roomFades] = [14 * 14_400, 1.5 * 2 * 48_000];
    expect((await build(delay)).tailFrames).toBe(14_400 + 480 + echoesFade);
    expect((await build(reverb)).tailFrames).toBe(960 + roomFades);
    expect((await build(delay, reverb)).tailFrames).toBe(lateFrames + echoesFade);
    expect((await build(reverb, delay)).tailFrames).toBe(lateFrames + echoesFade);
    const withoutEchoes = await build({ ...delay, bypass: true }, reverb);
    expect(withoutEchoes.tailFrames).toBe(960 + roomFades);
  });

  it("widens to two channels from the first stereo effect on, even when that effect is bypassed", async () => {
    const input = noise(600);
    const [left, right] = run(await build(use("spread"), use("test-gain")), input);
    expect(left).toEqual(input);
    expect(right).toEqual(input.map((value) => -value));
    expect(run(await build(use("spread", {}, true)), input)).toEqual([input, input]);
  });

  it("tells every effect where it is in the take", async () => {
    const chain = await build(
      use("test-delay", { frames: 256 }),
      use("test-position", { frames: 100 }),
    );
    expect(run(chain, new Float32Array(2_000))[0]).toEqual(countingFrom(-356, 2_000));
    chain.reset(5_000);
    expect(run(chain, new Float32Array(2_000))[0]).toEqual(countingFrom(4_644, 2_000));
  });

  it("fails clearly when an effect is not registered", async () => {
    await expect(build(use("flanger"))).rejects.toThrow(/flanger/);
  });
});

describe("chain updates", () => {
  it("asks to be rebuilt when an effect goes from mono to stereo", async () => {
    const chain = await build(use("spread", { wide: false }));
    expect(chain.outputChannels).toBe(1);
    expect(chain.update([use("spread", { wide: true })])).toBe(false);
    expect(chain.outputChannels).toBe(1);
    const stereo = await build(use("spread", { wide: true }));
    expect(stereo.outputChannels).toBe(2);
    expect(stereo.update([use("spread", { wide: true })])).toBe(true);
  });

  it("applies new values and refuses changes that need a rebuild", async () => {
    const chain = await build(use("test-gain"), use("test-delay", { frames: 10 }));
    expect(chain.update([use("test-gain", { gainDb: 3 }), use("test-delay", { frames: 10 })])).toBe(
      true,
    );
    expect(chain.update([use("test-gain"), use("test-delay", { frames: 11 })])).toBe(false);
    expect(chain.update([use("test-delay", { frames: 10 }), use("test-gain")])).toBe(false);
    expect(chain.update([use("test-gain")])).toBe(false);
  });

  it("reports the tail of the current settings", async () => {
    const chain = await build(use("test-echo", { feedback: 0.5 }));
    const before = chain.tailFrames;
    chain.update([use("test-echo", { feedback: 0.8 })]);
    expect(chain.tailFrames).toBeGreaterThan(before);
  });

  it("fades between on and bypassed without a click or a gap", async () => {
    const input = sine(440, 24_000, 0.5);
    const quieter = use("test-gain", { gainDb: -6 });
    const chain = await build(quieter, use("test-delay", { frames: 480 }));
    const [output] = run(chain, input, (frame) => {
      const bypass = frame >= 6_144 && frame < 14_336;
      chain.update([{ ...quieter, bypass }, use("test-delay", { frames: 480 }, bypass)]);
    });
    expect(largestStep(output)).toBeLessThan(largestStep(input) * 1.1);
    const peak = (from: number) => Math.max(...output.subarray(from, from + 480));
    expect(peak(5_000)).toBeCloseTo(0.25, 2);
    expect(peak(10_000)).toBeCloseTo(0.5, 2);
    expect(peak(20_000)).toBeCloseTo(0.25, 2);
    for (let frame = 1_000; frame < 23_000; frame += 480) expect(peak(frame)).toBeGreaterThan(0.24);
  });

  it("puts an effect that is switched back on in the right place", async () => {
    const position = use("test-position", { frames: 100 });
    const delay = use("test-delay", { frames: 256 });
    const chain = await build(delay, { ...position, bypass: true });
    chain.reset(1_000);
    const [output] = run(chain, new Float32Array(6_000), (frame) => {
      chain.update([delay, { ...position, bypass: frame < 3_072 }]);
    });
    expect(output.subarray(0, 3_072).every((value) => value === 0)).toBe(true);
    expect(output.slice(5_000)).toEqual(countingFrom(5_644, 1_000));
  });

  it("forgets earlier audio on reset", async () => {
    const chain = await build(
      use("test-echo", { feedback: 0.7 }),
      use("test-delay", { frames: 64 }, true),
    );
    const input = noise(6_000);
    const first = run(chain, input);
    chain.reset(0);
    expect(run(chain, input)).toEqual(first);
  });
});
