import type { AudioBlock } from "./audio";
import type { ParamSchema, ParamValues } from "./params";
import type { VoiceAnalysis } from "./voice/analysis";

export interface ProcessContext {
  readonly sampleRate: number;
  /** The most frames a single `process` call will ask for. */
  readonly maxFrames: number;
  readonly inputChannels: number;
  readonly outputChannels: number;
  /** What is known about the take. Only voice effects get it; for others it is empty. */
  readonly voice: VoiceAnalysis;
}

/** One running copy of an effect. */
export interface ModuleProcessor {
  /** Applies new values, gliding to them so the change does not click. */
  setParams(values: ParamValues): void;
  /**
   * Fills `output` from `input`. The two never share memory. The result must not depend on how the
   * audio is cut into blocks, and nothing here may allocate.
   */
  process(input: AudioBlock, output: AudioBlock, frames: number): void;
  /**
   * Forgets all earlier audio and jumps to the current values. The next input frame is `frame` of the
   * take, which can lie before its start or after its end.
   */
  reset(frame: number): void;
}

/** Describes an effect. Presets refer to it by `type`. */
export interface ModuleDefinition {
  readonly type: string;
  /** What people call it. */
  readonly name: string;
  /**
   * "voice" effects work on the untouched vocal and always come first, in the order they are
   * registered. "sound" effects can come in any order after them.
   */
  readonly stage: "voice" | "sound";
  readonly params: ParamSchema;
  /** "stereo" turns a mono input into two channels; "same" keeps the channel count. */
  output(values: ParamValues): "same" | "stereo";
  /** How many frames late the effect's output is. */
  latencyFrames(values: ParamValues, sampleRate: number): number;
  /** How long the effect rings on after its input stops, as reverb and delay do. */
  tailFrames(values: ParamValues, sampleRate: number): number;
  /**
   * The last part of the tail, in which the sound only fades. Effects in a row fade at the same
   * time, so only the longest of these counts.
   */
  fadeFrames?(values: ParamValues, sampleRate: number): number;
  create(context: ProcessContext): ModuleProcessor | Promise<ModuleProcessor>;
}

/** How many channels come out of an effect with these values. */
export function countOutputChannels(
  definition: ModuleDefinition,
  values: ParamValues,
  inputChannels: number,
): number {
  return definition.output(values) === "stereo" ? 2 : inputChannels;
}

export type ModuleRegistry = ReadonlyMap<string, ModuleDefinition>;

export function createRegistry(definitions: readonly ModuleDefinition[]): ModuleRegistry {
  const registry = new Map<string, ModuleDefinition>();
  for (const definition of definitions) {
    if (registry.has(definition.type)) {
      throw new Error(`Two effects are both called "${definition.type}".`);
    }
    registry.set(definition.type, definition);
  }
  return registry;
}
