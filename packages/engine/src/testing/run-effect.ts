import { createBlock, type AudioBlock } from "../core/audio";
import { countOutputChannels, type ModuleDefinition } from "../core/module";
import { resolveParams, type ParamValues } from "../core/params";
import { NO_VOICE } from "../core/voice/analysis";

const BLOCK_FRAMES = 512;

/** Plays audio through one effect whose settings never change. */
export async function runEffect(
  definition: ModuleDefinition,
  params: ParamValues,
  input: AudioBlock,
): Promise<AudioBlock> {
  const values = resolveParams(definition.params, params);
  const outputChannels = countOutputChannels(definition, values, input.length);
  const processor = await definition.create({
    sampleRate: 48_000,
    maxFrames: BLOCK_FRAMES,
    inputChannels: input.length,
    outputChannels,
    voice: NO_VOICE,
  });
  processor.setParams(values);
  processor.reset(0);
  const total = input[0].length;
  const output = createBlock(outputChannels, total);
  for (let from = 0; from < total; from += BLOCK_FRAMES) {
    const to = Math.min(total, from + BLOCK_FRAMES);
    processor.process(
      input.map((channel) => channel.subarray(from, to)),
      output.map((channel) => channel.subarray(from, to)),
      to - from,
    );
  }
  return output;
}
