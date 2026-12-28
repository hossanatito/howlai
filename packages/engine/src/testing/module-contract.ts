import { describe, expect, it } from "vitest";
import { createBlock } from "../core/audio";
import type { ModuleDefinition, ModuleProcessor } from "../core/module";
import { resolveParams, type ParamValues } from "../core/params";
import { impulse, loudest, noise } from "./signals";

const SAMPLE_RATE = 48_000;
const MAX_FRAMES = 512;
const INAUDIBLE = 1e-4;

/**
 * The rules every effect must keep, whatever it sounds like. `cases` are parameter sets to check
 * besides the defaults; include the extremes.
 */
export function describeModuleContract(
  definition: ModuleDefinition,
  cases: readonly Readonly<Record<string, unknown>>[] = [],
): void {
  describe.each([{}, ...cases])(`${definition.type} with %j`, (raw) => {
    const values = resolveParams(definition.params, raw);
    const latency = definition.latencyFrames(values, SAMPLE_RATE);
    const tail = definition.tailFrames(values, SAMPLE_RATE);

    it("is as late as it says", async () => {
      const [output] = run(await start(definition, values), impulse(latency + 4_800));
      const peak = loudest(output);
      expect(output.findIndex((value) => Math.abs(value) === peak)).toBe(latency);
    });

    it.each([
      ["silence", new Float32Array(4_800)],
      ["full scale", new Float32Array(4_800).fill(1)],
      ["noise", noise(4_800, 1)],
    ])("stays finite on %s", async (_, input) => {
      for (const channel of run(await start(definition, values), input)) {
        expect(channel.every(Number.isFinite)).toBe(true);
      }
    });

    it("does not depend on the block size", async () => {
      const input = noise(4_800);
      const expected = run(await start(definition, values), input, MAX_FRAMES);
      expect(run(await start(definition, values), input, 128)).toEqual(expected);
      expect(run(await start(definition, values), input, 1)).toEqual(expected);
    });

    it("forgets earlier audio on reset", async () => {
      const processor = await start(definition, values);
      const input = noise(4_800);
      const expected = run(processor, input);
      processor.reset();
      expect(run(processor, input)).toEqual(expected);
    });

    it("is not disturbed when the same values are applied again", async () => {
      const input = noise(4_800);
      const expected = run(await start(definition, values), input);
      const processor = await start(definition, values);
      const reapply = () => {
        processor.setParams(values);
      };
      expect(run(processor, input, MAX_FRAMES, reapply)).toEqual(expected);
    });

    it("is silent once its tail is over", async () => {
      const soundFrames = 9_600;
      const input = new Float32Array(soundFrames + latency + tail + 4_800);
      input.set(noise(soundFrames));
      const output = run(await start(definition, values), input);
      for (const channel of output) {
        expect(loudest(channel.subarray(soundFrames + latency + tail))).toBeLessThan(INAUDIBLE);
      }
    });
  });

  const outputChannels = definition.output === "stereo" ? 2 : 1;

  async function start(module: ModuleDefinition, values: ParamValues): Promise<ModuleProcessor> {
    const processor = await module.create({
      sampleRate: SAMPLE_RATE,
      maxFrames: MAX_FRAMES,
      inputChannels: 1,
      outputChannels,
    });
    processor.setParams(values);
    processor.reset();
    return processor;
  }

  function run(
    processor: ModuleProcessor,
    input: Float32Array,
    blockFrames = MAX_FRAMES,
    beforeBlock?: () => void,
  ) {
    const output = createBlock(outputChannels, input.length);
    for (let from = 0; from < input.length; from += blockFrames) {
      beforeBlock?.();
      const to = Math.min(input.length, from + blockFrames);
      processor.process(
        [input.subarray(from, to)],
        output.map((channel) => channel.subarray(from, to)),
        to - from,
      );
    }
    return output;
  }
}
