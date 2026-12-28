import { createBlock, type AudioBlock, type FrameSource } from "./audio";
import { createChain, type Chain } from "./chain";
import { SAMPLE_RATE } from "./constants";
import type { ModuleRegistry } from "./module";
import type { PresetModule } from "./preset";
import { SmoothedValue } from "./smoothing";
import { VocalTrack } from "./vocal-track";
import { NO_VOICE, type VoiceAnalysis } from "./voice/analysis";

const MAX_BLOCK_FRAMES = 512;
const LEVEL_RAMP_FRAMES = SAMPLE_RATE / 100;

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
  /** What is known about the vocal. Voice effects need it. */
  readonly voice: VoiceAnalysis;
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
  const { registry, voice } = options;
  const { voiceModules, soundModules } = splitByStage(options.modules, registry);
  const limits = { sampleRate: SAMPLE_RATE, maxFrames: MAX_BLOCK_FRAMES };
  const voiceEffects = await createChain(voiceModules, registry, {
    ...limits,
    inputChannels: options.vocal?.channels ?? 1,
    voice,
  });
  const soundEffects = await createChain(soundModules, registry, {
    ...limits,
    inputChannels: voiceEffects.outputChannels,
    voice: NO_VOICE,
  });
  return new TrackRenderer(options, voiceEffects, soundEffects);
}

function splitByStage(modules: readonly PresetModule[], registry: ModuleRegistry) {
  const isVoiceEffect = ({ type }: PresetModule) => registry.get(type)?.stage === "voice";
  return {
    voiceModules: modules.filter(isVoiceEffect),
    soundModules: modules.filter((module) => !isVoiceEffect(module)),
  };
}

class TrackRenderer implements Renderer {
  readonly channels: number;
  private readonly registry: ModuleRegistry;
  private readonly vocal: VocalTrack | null;
  private readonly beat: FrameSource | null;
  /** Whether the vocal has to keep time with a beat, heard or not. */
  private readonly hasBeat: boolean;
  private readonly vocalIn: AudioBlock;
  private readonly vocalOut: AudioBlock;
  private readonly beatOut: AudioBlock;
  private readonly beatLevel: SmoothedValue;
  private position = 0;

  constructor(
    options: RendererOptions,
    private readonly voiceEffects: Chain,
    private readonly soundEffects: Chain,
  ) {
    const vocal = options.mode === "beat" ? null : options.vocal;
    this.registry = options.registry;
    this.beat = options.mode === "vocal" ? null : options.beat;
    this.hasBeat = options.beat !== null;
    this.channels = Math.max(vocal ? soundEffects.outputChannels : 1, this.beat?.channels ?? 1);

    const start = this.hasBeat ? options.mix.vocalOffsetFrames : 0;
    this.vocal = vocal && new VocalTrack(vocal, voiceEffects, start, MAX_BLOCK_FRAMES);
    this.vocalIn = createBlock(voiceEffects.outputChannels, MAX_BLOCK_FRAMES);
    this.vocalOut = createBlock(soundEffects.outputChannels, MAX_BLOCK_FRAMES);
    this.beatOut = createBlock(this.beat?.channels ?? 1, MAX_BLOCK_FRAMES);
    this.beatLevel = new SmoothedValue(beatGain(options.mix), LEVEL_RAMP_FRAMES);
    this.seek(0);
  }

  get totalFrames(): number {
    const tailFrames = this.voiceEffects.tailFrames + this.soundEffects.tailFrames;
    const vocalFrames = this.vocal ? Math.max(0, this.vocal.end) + tailFrames : 0;
    return Math.max(vocalFrames, this.beat?.frames ?? 0);
  }

  seek(frame: number): void {
    this.position = frame;
    this.beatLevel.snap();
    if (this.vocal) this.cueVocal(this.vocal);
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
    if (this.hasBeat) this.vocal?.moveTo(mix.vocalOffsetFrames);
  }

  updateModules(modules: readonly PresetModule[]): boolean {
    const { voiceModules, soundModules } = splitByStage(modules, this.registry);
    return this.voiceEffects.update(voiceModules) && this.soundEffects.update(soundModules);
  }

  /** Runs the sound effects ahead by their delay, so that what comes out next is for `position`. */
  private cueVocal(vocal: VocalTrack): void {
    vocal.cue(this.position);
    this.soundEffects.reset(vocal.takeFrameAt(this.position));
    const { latencyFrames } = this.soundEffects;
    for (let done = 0; done < latencyFrames; done += MAX_BLOCK_FRAMES) {
      this.playVocal(vocal, Math.min(MAX_BLOCK_FRAMES, latencyFrames - done));
    }
  }

  private playVocal(vocal: VocalTrack, frames: number): void {
    vocal.read(this.vocalIn, frames);
    this.soundEffects.process(this.vocalIn, this.vocalOut, frames);
  }

  private addVocal(vocal: VocalTrack, output: AudioBlock, frames: number): void {
    this.playVocal(vocal, frames);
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
