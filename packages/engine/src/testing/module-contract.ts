import { describe, expect, it } from "vitest";
import { createBlock } from "../core/audio";
import type { ModuleDefinition, ModuleProcessor } from "../core/module";
import { resolveParams } from "../core/params";
import { NO_VOICE, VOICE_HOP_FRAMES, type VoiceAnalysis } from "../core/voice/analysis";
import { impulse, loudest, noise } from "./signals";

const SAMPLE_RATE = 48_000;
const MAX_FRAMES = 512;
const INAUDIBLE = 1e-4;

/** A voice that holds 200 Hz for 2 seconds. */
const STEADY_VOICE: VoiceAnalysis = {
  pitch: new Float32Array(400).fill(200),
  pulses: Int32Array.from({ length: 403 }, (_, i) => (i - 1) * VOICE_HOP_FRAMES),
  level: new Float32Array(400).fill(-20),
};

/**
 * The rules every effect must keep, whatever it sounds like. `cases` are parameter sets to check
 * besides the defaults; include the extremes.
 */
export function describeModuleContract(
  definition: ModuleDefinition,
  cases: readonly Readonly<Record<string, unknown>>[] = [],
): void {
  const voices = [
    { voiceName: "an unknown", voice: NO_VOICE },
    ...(definition.stage === "voice" ? [{ voiceName: "a steady", voice: STEADY_VOICE }] : []),
  ];
  const everyCase = voices.flatMap((voice) =>
    [{}, ...cases].flatMap((raw) => [1, 2].map((channels) => ({ ...voice, raw, channels }))),
  );

  describe.each(everyCase)(
    `${definition.type} with $raw on $channels channel(s) of $voiceName voice`,
    (testCase) => {
      const { raw, channels, voice } = testCase;
      const values = resolveParams(definition.params, raw);
      const latency = definition.latencyFrames(values, SAMPLE_RATE);
      const tail = definition.tailFrames(values, SAMPLE_RATE);

      // An effect that changes a voice has no single peak to look for.
      it.runIf(voice === NO_VOICE)("is as late as it says", async () => {
        for (const output of run(await start(), impulse(latency + 4_800))) {
          const peak = loudest(output);
          expect(peak).toBeGreaterThan(0);
          expect(output.findIndex((value) => Math.abs(value) === peak)).toBe(latency);
        }
      });

      it.each([
        ["silence", new Float32Array(4_800)],
        ["full scale", new Float32Array(4_800).fill(1)],
        ["noise", noise(4_800, 1)],
      ])("stays finite on %s", async (_, input) => {
        for (const channel of run(await start(), input)) {
          expect(channel.every(Number.isFinite)).toBe(true);
        }
      });

      it("does not depend on the block size", async () => {
        const input = noise(4_800);
        const expected = run(await start(), input, MAX_FRAMES);
        expect(run(await start(), input, 128)).toEqual(expected);
        expect(run(await start(), input, 1)).toEqual(expected);
      });

      it("forgets earlier audio on reset", async () => {
        // Runs on for long enough that anything left over from before would come out.
        const input = noise(9_600 + latency);
        const processor = await start();
        run(processor, noise(4_800, 1, 2));
        processor.reset(0);
        expect(run(processor, input)).toEqual(run(await start(), input));
      });

      it("is not disturbed when the same values are applied again", async () => {
        const input = noise(4_800);
        const expected = run(await start(), input);
        const processor = await start();
        const reapply = () => {
          processor.setParams(values);
        };
        expect(run(processor, input, MAX_FRAMES, reapply)).toEqual(expected);
      });

      it("is silent once its tail is over", async () => {
        const soundFrames = 9_600;
        const input = new Float32Array(soundFrames + latency + tail + 4_800);
        input.set(noise(soundFrames));
        const output = run(await start(), input);
        for (const channel of output) {
          expect(loudest(channel.subarray(soundFrames + latency + tail))).toBeLessThan(INAUDIBLE);
        }
      });

      async function start(): Promise<ModuleProcessor> {
        const processor = await definition.create({
          sampleRate: SAMPLE_RATE,
          maxFrames: MAX_FRAMES,
          inputChannels: channels,
          outputChannels: outputChannels(),
          voice,
        });
        processor.setParams(values);
        processor.reset(0);
        return processor;
      }

      function outputChannels() {
        return definition.output === "stereo" ? 2 : channels;
      }

      function run(
        processor: ModuleProcessor,
        signal: Float32Array,
        blockFrames = MAX_FRAMES,
        beforeBlock?: () => void,
      ) {
        // The channels differ, so that an effect that mixes them up is noticed.
        const input = [signal, signal.map((value) => value * -0.5)].slice(0, channels);
        const output = createBlock(outputChannels(), signal.length);
        for (let from = 0; from < signal.length; from += blockFrames) {
          beforeBlock?.();
          const to = Math.min(signal.length, from + blockFrames);
          processor.process(
            input.map((channel) => channel.subarray(from, to)),
            output.map((channel) => channel.subarray(from, to)),
            to - from,
          );
        }
        return output;
      }
    },
  );
}
