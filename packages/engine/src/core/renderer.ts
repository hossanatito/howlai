import { createBlock, type AudioBlock } from "./audio";
import { createChain, type Chain } from "./chain";
import { SAMPLE_RATE } from "./constants";
import type { ModuleRegistry } from "./module";
import type { PresetModule } from "./preset";
import { SmoothedValue } from "./smoothing";

const MAX_BLOCK_FRAMES = 512;
const LEVEL_RAMP_FRAMES = SAMPLE_RATE / 100;

/** Stored audio that can be read from any position. */
export interface FrameSource {
  readonly channels: number;
  readonly frames: number;
  /** Fills `output`, using silence for anything before the start or after the end. */
  read(position: number, output: AudioBlock, frames: number): void;
}

export interface MixSettings {
  /** Where the vocal starts, counted from the start of the beat. Negative cuts into the vocal. */
  readonly vocalOffsetFrames: number;
  readonly beatGainDb: number;
  readonly beatMuted: boolean;
}

/** "vocal" is the processed vocal alone, still in time with the beat. "beat" is for recording to. */
export type RenderMode = "mix" | "vocal" | "beat";

export interface RendererOptions {
  readonly vocal: FrameSource | null;
  readonly beat: FrameSource | null;
  readonly mix: MixSettings;
  readonly modules: readonly PresetModule[];
  readonly registry: ModuleRegistry;
  readonly mode: RenderMode;
}

/**
 * Produces the finished audio, piece by piece. Playback and export both use it, so an export sounds
 * exactly like the preview. Frame 0 is the start of the beat, or of the vocal if there is no beat.
 */
export interface Renderer {
  readonly channels: number;
  readonly totalFrames: number;
  /** Moves to `frame`. Effects start afresh from there. */
  seek(frame: number): void;
  /** Fills `output` with the next `frames` frames; silence once everything has finished. */
  render(output: AudioBlock, frames: number): void;
  updateMix(mix: MixSettings): void;
  /** Applies new effect settings. Returns false if the renderer must be rebuilt instead. */
  updateModules(modules: readonly PresetModule[]): boolean;
}

export async function createRenderer(options: RendererOptions): Promise<Renderer> {
  const chain = await createChain(options.modules, options.registry, {
    sampleRate: SAMPLE_RATE,
    maxFrames: MAX_BLOCK_FRAMES,
    inputChannels: options.vocal?.channels ?? 1,
  });
  return new TrackRenderer(options, chain);
}

class TrackRenderer implements Renderer {
  readonly channels: number;
  private readonly vocal: FrameSource | null;
  private readonly beat: FrameSource | null;
  /** Whether the vocal has to keep time with a beat, heard or not. */
  private readonly hasBeat: boolean;
  private readonly vocalIn: AudioBlock;
  private readonly vocalOut: AudioBlock;
  private readonly fadeIn: AudioBlock;
  private readonly beatOut: AudioBlock;
  private readonly beatLevel: SmoothedValue;
  private vocalStart: number;
  private nextVocalStart: number;
  private position = 0;

  constructor(
    options: RendererOptions,
    private readonly chain: Chain,
  ) {
    this.vocal = options.mode === "beat" ? null : options.vocal;
    this.beat = options.mode === "vocal" ? null : options.beat;
    this.hasBeat = options.beat !== null;
    this.channels = Math.max(this.vocal ? chain.outputChannels : 1, this.beat?.channels ?? 1);

    const vocalChannels = this.vocal?.channels ?? 1;
    this.vocalIn = createBlock(vocalChannels, MAX_BLOCK_FRAMES);
    this.fadeIn = createBlock(vocalChannels, MAX_BLOCK_FRAMES);
    this.vocalOut = createBlock(chain.outputChannels, MAX_BLOCK_FRAMES);
    this.beatOut = createBlock(this.beat?.channels ?? 1, MAX_BLOCK_FRAMES);
    this.beatLevel = new SmoothedValue(beatGain(options.mix), LEVEL_RAMP_FRAMES);
    this.vocalStart = this.hasBeat ? options.mix.vocalOffsetFrames : 0;
    this.nextVocalStart = this.vocalStart;
    this.seek(0);
  }

  get totalFrames(): number {
    const vocalFrames = this.vocal
      ? Math.max(0, this.nextVocalStart + this.vocal.frames) + this.chain.tailFrames
      : 0;
    return Math.max(vocalFrames, this.beat?.frames ?? 0);
  }

  seek(frame: number): void {
    this.position = frame;
    this.vocalStart = this.nextVocalStart;
    this.beatLevel.snap();
    this.chain.reset();
    if (this.vocal) this.primeChain(this.vocal);
  }

  render(output: AudioBlock, frames: number): void {
    for (let done = 0; done < frames; done += MAX_BLOCK_FRAMES) {
      const count = Math.min(MAX_BLOCK_FRAMES, frames - done);
      const block = output.map((channel) => channel.subarray(done, done + count));
      for (const channel of block) channel.fill(0);
      if (this.vocal) this.addVocal(this.vocal, block, count);
      if (this.beat) this.addBeat(this.beat, block, count);
      this.position += count;
    }
  }

  updateMix(mix: MixSettings): void {
    this.beatLevel.setTarget(beatGain(mix));
    if (this.hasBeat) this.nextVocalStart = mix.vocalOffsetFrames;
  }

  updateModules(modules: readonly PresetModule[]): boolean {
    return this.chain.update(modules);
  }

  /** Runs the chain ahead by its own delay, so that what comes out next belongs to `position`. */
  private primeChain(vocal: FrameSource): void {
    const { latencyFrames } = this.chain;
    for (let done = 0; done < latencyFrames; done += MAX_BLOCK_FRAMES) {
      const count = Math.min(MAX_BLOCK_FRAMES, latencyFrames - done);
      vocal.read(this.position + done - this.vocalStart, this.vocalIn, count);
      this.chain.process(this.vocalIn, this.vocalOut, count);
    }
  }

  private addVocal(vocal: FrameSource, output: AudioBlock, frames: number): void {
    const position = this.position + this.chain.latencyFrames;
    vocal.read(position - this.vocalStart, this.vocalIn, frames);
    if (this.nextVocalStart !== this.vocalStart) {
      vocal.read(position - this.nextVocalStart, this.fadeIn, frames);
      crossfade(this.vocalIn, this.fadeIn, frames);
      this.vocalStart = this.nextVocalStart;
    }
    this.chain.process(this.vocalIn, this.vocalOut, frames);
    output.forEach((channel, index) => {
      const source = this.vocalOut[Math.min(index, this.vocalOut.length - 1)];
      for (let i = 0; i < frames; i++) channel[i] += source[i];
    });
  }

  private addBeat(beat: FrameSource, output: AudioBlock, frames: number): void {
    beat.read(this.position, this.beatOut, frames);
    for (let i = 0; i < frames; i++) {
      const level = this.beatLevel.next();
      for (let c = 0; c < output.length; c++) {
        output[c][i] += this.beatOut[Math.min(c, this.beatOut.length - 1)][i] * level;
      }
    }
  }
}

function beatGain({ beatGainDb, beatMuted }: MixSettings): number {
  return beatMuted ? 0 : 10 ** (beatGainDb / 20);
}

/** Fades from `target` to `next` over the block, leaving the result in `target`. */
function crossfade(target: AudioBlock, next: AudioBlock, frames: number): void {
  target.forEach((channel, index) => {
    for (let i = 0; i < frames; i++) {
      channel[i] += (next[index][i] - channel[i]) * ((i + 1) / frames);
    }
  });
}
