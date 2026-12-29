import { copyBlock, createBlock, type AudioBlock } from "./audio";
import { DelayLine } from "./delay-line";
import {
  countOutputChannels,
  type ModuleDefinition,
  type ModuleProcessor,
  type ModuleRegistry,
  type ProcessContext,
} from "./module";
import { resolveParams, type ParamValues } from "./params";
import type { PresetModule } from "./preset";
import { SmoothedValue } from "./smoothing";
import type { VoiceAnalysis } from "./voice/analysis";

const BYPASS_FADE_SECONDS = 0.01;

export interface Chain {
  readonly outputChannels: number;
  /** How late the output is. Bypassing an effect does not change it. */
  readonly latencyFrames: number;
  /** How long the chain rings on after its input stops. */
  readonly tailFrames: number;
  /** `input` and `output` must not share memory. */
  process(input: AudioBlock, output: AudioBlock, frames: number): void;
  /** Whether new settings can be applied without building the chain anew. */
  accepts(modules: readonly PresetModule[]): boolean;
  /** Applies new settings. Returns false, changing nothing, if the chain must be rebuilt instead. */
  update(modules: readonly PresetModule[]): boolean;
  /** Starts afresh. The next input frame is `frame` of the take. */
  reset(frame: number): void;
}

export interface ChainOptions {
  readonly sampleRate: number;
  readonly maxFrames: number;
  readonly inputChannels: number;
  readonly voice: VoiceAnalysis;
}

export async function createChain(
  modules: readonly PresetModule[],
  registry: ModuleRegistry,
  { inputChannels, ...options }: ChainOptions,
): Promise<Chain> {
  const slots: ChainSlot[] = [];
  let channels = inputChannels;
  for (const module of modules) {
    const definition = registry.get(module.type);
    if (!definition) throw new Error(`There is no effect called "${module.type}".`);
    const values = resolveParams(definition.params, module.params);
    const outputChannels = countOutputChannels(definition, values, channels);
    const context = { ...options, inputChannels: channels, outputChannels };
    slots.push(new ChainSlot(definition, await definition.create(context), module, context));
    channels = outputChannels;
  }
  return new SlotChain(slots, channels, options.maxFrames);
}

class SlotChain implements Chain {
  /** Where each effect but the last writes. Two buffers taking turns are enough for any length. */
  private readonly between: readonly AudioBlock[];

  constructor(
    private readonly slots: readonly ChainSlot[],
    readonly outputChannels: number,
    maxFrames: number,
  ) {
    const buffers = [
      createBlock(outputChannels, maxFrames),
      createBlock(outputChannels, maxFrames),
    ];
    this.between = slots
      .slice(0, -1)
      .map((slot, index) => buffers[index % 2].slice(0, slot.outputChannels));
    this.reset(0);
  }

  get latencyFrames(): number {
    return this.slots.reduce((total, slot) => total + slot.latencyFrames, 0);
  }

  get tailFrames(): number {
    const lateFrames = this.slots.map(({ tailFrames, fadeFrames }) => tailFrames - fadeFrames);
    const longestFade = Math.max(0, ...this.slots.map(({ fadeFrames }) => fadeFrames));
    return lateFrames.reduce((total, frames) => total + frames, longestFade);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    if (this.slots.length === 0) {
      copyBlock(input, output, frames);
      return;
    }
    let source = input;
    this.slots.forEach((slot, index) => {
      const target = index === this.slots.length - 1 ? output : this.between[index];
      slot.process(source, target, frames);
      source = target;
    });
  }

  accepts(modules: readonly PresetModule[]): boolean {
    return (
      modules.length === this.slots.length &&
      modules.every((module, index) => this.slots[index].accepts(module))
    );
  }

  update(modules: readonly PresetModule[]): boolean {
    if (!this.accepts(modules)) return false;
    modules.forEach((module, index) => {
      this.slots[index].apply(module);
    });
    return true;
  }

  reset(frame: number): void {
    // What reaches an effect has been held up by all the effects before it.
    let position = frame;
    for (const slot of this.slots) {
      slot.reset(position);
      position -= slot.latencyFrames;
    }
  }
}

/** One effect in the chain, with a dry path beside it so it can be bypassed without a jump. */
class ChainSlot {
  readonly latencyFrames: number;
  private readonly dryPath: DelayLine;
  private readonly dry: AudioBlock;
  /** 0 is bypassed, 1 is fully on. */
  private readonly wet: SmoothedValue;
  /** Frames an effect needs after being switched back on before it has anything to play. */
  private warmupFrames = 0;
  /** The frame of the take that comes in next. */
  private position = 0;
  private values: ParamValues;
  private bypass: boolean;

  constructor(
    private readonly definition: ModuleDefinition,
    private readonly processor: ModuleProcessor,
    settings: PresetModule,
    private readonly context: ProcessContext,
  ) {
    this.values = resolveParams(definition.params, settings.params);
    this.bypass = settings.bypass;
    this.latencyFrames = definition.latencyFrames(this.values, context.sampleRate);
    this.dryPath = new DelayLine(context.inputChannels, this.latencyFrames);
    this.dry = createBlock(context.outputChannels, context.maxFrames);
    this.wet = new SmoothedValue(
      this.bypass ? 0 : 1,
      Math.round(BYPASS_FADE_SECONDS * context.sampleRate),
    );
    processor.setParams(this.values);
  }

  get outputChannels(): number {
    return this.context.outputChannels;
  }

  get tailFrames(): number {
    return this.bypass ? 0 : this.definition.tailFrames(this.values, this.context.sampleRate);
  }

  get fadeFrames(): number {
    if (this.bypass) return 0;
    return this.definition.fadeFrames?.(this.values, this.context.sampleRate) ?? 0;
  }

  accepts(settings: PresetModule): boolean {
    if (settings.type !== this.definition.type) return false;
    const values = resolveParams(this.definition.params, settings.params);
    const { sampleRate, inputChannels, outputChannels } = this.context;
    return (
      this.definition.latencyFrames(values, sampleRate) === this.latencyFrames &&
      countOutputChannels(this.definition, values, inputChannels) === outputChannels
    );
  }

  apply(settings: PresetModule): void {
    this.values = resolveParams(this.definition.params, settings.params);
    this.processor.setParams(this.values);
    if (this.bypass && !settings.bypass && this.isIdle) {
      this.processor.reset(this.position);
      this.warmupFrames = this.latencyFrames;
    }
    this.bypass = settings.bypass;
    this.wet.setTarget(this.bypass ? 0 : 1);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    this.position += frames;
    this.dryPath.process(input, this.dry, frames);
    if (this.isIdle) {
      copyBlock(this.dry, output, frames);
      return;
    }
    this.processor.process(input, output, frames);
    if (!this.wet.settled) this.crossfade(output, frames);
  }

  reset(frame: number): void {
    this.position = frame;
    this.dryPath.reset();
    this.wet.snap();
    this.warmupFrames = 0;
    this.processor.reset(frame);
  }

  private get isIdle(): boolean {
    return this.wet.settled && this.wet.value === 0;
  }

  private crossfade(output: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++) {
      const wet = this.warmupFrames > 0 ? this.wet.value : this.wet.next();
      if (this.warmupFrames > 0) this.warmupFrames--;
      for (let channel = 0; channel < this.dry.length; channel++) {
        const dry = this.dry[channel][i];
        output[channel][i] = dry + (output[channel][i] - dry) * wet;
      }
    }
  }
}
