import { describe, expect, it } from "vitest";
import { createBlock, type AudioBlock } from "../core/audio";
import { countOutputChannels, type ModuleDefinition, type ModuleProcessor } from "../core/module";
import { isIdle, nearestStep, resolveParams, type ParamSpec } from "../core/params";
import { NO_VOICE, VOICE_HOP_FRAMES, type VoiceAnalysis } from "../core/voice/analysis";
import { BANDS } from "../core/voice/real-spectrum";
import { INAUDIBLE, impulse, loudest, noise, sine } from "./signals";

const SAMPLE_RATE = 48_000;
const MAX_FRAMES = 512;
/** How much rougher than a steady tone a change of values may sound. */
const ROUGHEST_CHANGE = 2;
/** How much longer silence may take than sound. */
const SLOWEST_SILENCE = 4;
/** Enough for a busy machine. */
const SILENCE_TIMEOUT_MS = 30_000;

/** A voice that holds 200 Hz for 2 seconds and breathes on the way, in a room that hisses at -50 dB. */
const STEADY_VOICE: VoiceAnalysis = {
  pitch: new Float32Array(400).fill(200),
  pulses: Float64Array.from({ length: 403 }, (_, i) => (i - 1) * VOICE_HOP_FRAMES),
  level: new Float32Array(400).fill(-20),
  noise: new Float32Array(BANDS).fill(0.01),
  breaths: Uint32Array.of(8, 40, 60, 300),
};

interface ContractOptions {
  /** How far from where it should be a single sample may come out loudest, if it gets smeared. */
  readonly peakWithinFrames?: number;
}

/**
 * The rules every effect must keep, whatever it sounds like. `cases` are parameter sets to check
 * besides the defaults; include the extremes.
 */
export function describeModuleContract(
  definition: ModuleDefinition,
  cases: readonly Readonly<Record<string, unknown>>[] = [],
  { peakWithinFrames = 0 }: ContractOptions = {},
): void {
  const voices = [
    { voiceName: "an unknown", voice: NO_VOICE },
    ...(definition.stage === "voice" ? [{ voiceName: "a steady", voice: STEADY_VOICE }] : []),
  ];
  const everyCase = voices.flatMap((voice) =>
    [{}, ...cases].flatMap((raw) => [1, 2].map((channels) => ({ ...voice, raw, channels }))),
  );

  describe(`${definition.type}'s controls`, () => {
    const controls = Object.entries(definition.params);

    it("have names to show", () => {
      expect(definition.name).toMatch(/^[A-Z]/);
      const labels = controls.map(([, { group, label }]) => `${group ?? ""} ${label}`);
      for (const [, { label }] of controls) expect(label).toMatch(/^[A-Z]/);
      expect(new Set(labels).size).toBe(labels.length);
    });

    it.each(controls)("only depend on others that there are (%s)", (_, { idleWhen = {} }) => {
      expect(resolveParams(definition.params, idleWhen)).toMatchObject(idleWhen);
    });

    it.each(controls)("reach the default and both ends in steps (%s)", (_, spec) => {
      if (spec.kind !== "number") return;
      const landmarks = [spec.min, spec.default, spec.max];
      expect(landmarks.map((value) => nearestStep(spec, value))).toEqual(landmarks);
    });

    it.each(controls)("never fade for longer than the tail (%s)", (name, spec) => {
      for (const value of endsOf(spec)) {
        const values = resolveParams(definition.params, { [name]: value });
        const fade = definition.fadeFrames?.(values, SAMPLE_RATE) ?? 0;
        expect(fade).toBeGreaterThanOrEqual(0);
        expect(fade).toBeLessThanOrEqual(definition.tailFrames(values, SAMPLE_RATE));
      }
    });
  });

  describe.each(everyCase)(
    `${definition.type} with $raw on $channels channel(s) of $voiceName voice`,
    (testCase) => {
      const { raw, channels, voice } = testCase;
      const values = resolveParams(definition.params, raw);
      const latency = definition.latencyFrames(values, SAMPLE_RATE);
      const tail = definition.tailFrames(values, SAMPLE_RATE);
      const outputChannels = countOutputChannels(definition, values, channels);

      // An effect that changes a voice has no single peak to look for.
      it.runIf(voice === NO_VOICE)("is as late as it says", async () => {
        for (const output of run(await start(), impulse(latency + 4_800))) {
          const peak = loudest(output);
          expect(peak).toBeGreaterThan(0);
          const at = output.findIndex((value) => Math.abs(value) === peak);
          expect(Math.abs(at - latency)).toBeLessThanOrEqual(peakWithinFrames);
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

      it.each([NaN, Infinity])("gets over a broken sample (%d)", async (broken) => {
        // Long enough for an echo of the broken sample to come round.
        const input = noise(48_000 + latency);
        const whole = run(await start(), input);
        input[2_400] = broken;
        run(await start(), input).forEach((channel, index) => {
          const after = channel.subarray(4_800 + latency);
          expect(after.every(Number.isFinite)).toBe(true);
          const usual = loudest(whole[index].subarray(4_800 + latency));
          expect(loudest(after)).toBeGreaterThan(usual / 4);
        });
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

      const idle = Object.entries(definition.params).filter(([, spec]) => isIdle(spec, values));
      it.runIf(idle.length > 0)("does not change with controls that say so", async () => {
        const input = noise(4_800);
        const expected = run(await start(), input);
        for (const [name, spec] of idle) {
          for (const value of endsOf(spec)) {
            expect(run(await start({ ...values, [name]: value }), input), name).toEqual(expected);
          }
        }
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

      // An effect whose lateness or number of channels changes is started anew instead.
      const defaults = resolveParams(definition.params, {});
      const canChange =
        latency === definition.latencyFrames(defaults, SAMPLE_RATE) &&
        outputChannels === countOutputChannels(definition, defaults, channels);
      it.runIf(canChange)("does not click when its values change", async () => {
        const [quarter, second] = [SAMPLE_RATE / 4, SAMPLE_RATE];
        const processor = await start(defaults);
        // It fades in, or the echo of a sudden start would count as a click.
        const input = sine(200, 1.5 * second, 0.25).map(
          (v, i) => v * Math.min(1, i / quarter) ** 2,
        );
        const change = (from: number) => {
          if (from >= second) processor.setParams(defaults);
          else if (from >= 2 * quarter) processor.setParams(values);
        };
        for (const channel of run(processor, input, 480, change)) {
          const roughest = (from: number) => roughness(channel.subarray(from, from + quarter));
          const steady = Math.max(...[1, 3, 5].map((part) => roughest(part * quarter)));
          for (const changed of [2 * quarter, second]) {
            expect(roughest(changed - 2)).toBeLessThanOrEqual(steady * ROUGHEST_CHANGE);
          }
        }
      });

      // Some processors are far slower with the tiny numbers that are left when sound fades away.
      it.runIf(channels === 1 && voice === NO_VOICE)(
        "is as quick on silence as on sound",
        async () => {
          const processor = await start();
          const sound = [noise(MAX_FRAMES)];
          const silence = [new Float32Array(MAX_FRAMES)];
          const output = createBlock(outputChannels, MAX_FRAMES);
          const play = (input: AudioBlock, seconds: number) => {
            const begin = performance.now();
            for (let frames = 0; frames < seconds * SAMPLE_RATE; frames += MAX_FRAMES) {
              processor.process(input, output, MAX_FRAMES);
            }
            return performance.now() - begin;
          };
          play(sound, 2);
          let ratio = Infinity;
          // Another program can hold up any single attempt.
          for (let attempt = 0; attempt < 3 && ratio > SLOWEST_SILENCE; attempt++) {
            const onSound = play(sound, 5);
            play(silence, 25);
            ratio = Math.min(ratio, play(silence, 5) / onSound);
          }
          expect(ratio).toBeLessThanOrEqual(SLOWEST_SILENCE);
        },
        SILENCE_TIMEOUT_MS,
      );

      async function start(params = values): Promise<ModuleProcessor> {
        const processor = await definition.create({
          sampleRate: SAMPLE_RATE,
          maxFrames: MAX_FRAMES,
          inputChannels: channels,
          outputChannels,
          voice,
        });
        processor.setParams(params);
        processor.reset(0);
        return processor;
      }

      function run(
        processor: ModuleProcessor,
        signal: Float32Array,
        blockFrames = MAX_FRAMES,
        beforeBlock?: (from: number) => void,
      ) {
        // The channels differ, so that an effect that mixes them up is noticed.
        const input = [signal, signal.map((value) => value * -0.5)].slice(0, channels);
        const output = createBlock(outputChannels, signal.length);
        for (let from = 0; from < signal.length; from += blockFrames) {
          beforeBlock?.(from);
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

function endsOf(spec: ParamSpec) {
  if (spec.kind === "number") return [spec.min, spec.max];
  return spec.kind === "switch" ? [false, true] : [spec.options[0], spec.options.at(-1) ?? ""];
}

/** The sharpest bend in a signal. A click is one, however quiet it is. */
function roughness(signal: Float32Array): number {
  let sharpest = 0;
  for (let i = 2; i < signal.length; i++) {
    sharpest = Math.max(sharpest, Math.abs(signal[i] - 2 * signal[i - 1] + signal[i - 2]));
  }
  return sharpest;
}
