import { amplify, createBlock, type AudioBlock, type FrameSource } from "./audio";
import { createChain, type Chain } from "./chain";
import { Comparison } from "./comparison";
import { SAMPLE_RATE } from "./constants";
import { toGain } from "./decibels";
import { DuckCurve } from "./level/ducking";
import type { TrackLevels } from "./level/levels";
import { Limiter, LIMITER_LATENCY_FRAMES } from "./level/limiter";
import type { ModuleRegistry } from "./module";
import type { PresetModule } from "./preset";
import { SmoothedValue } from "./smoothing";
import { FadingFilters } from "./sound/fading-filters";
import { ringingFrames } from "./sound/filter";
import type { ToneCurve } from "./tone/tone-curve";
import { curveFilters } from "./tone/tone-filters";
import { VocalTrack } from "./vocal-track";
import { atLevel, NO_VOICE, type VoiceAnalysis } from "./voice/analysis";

const MAX_BLOCK_FRAMES = 512;
const LEVEL_RAMP_FRAMES = SAMPLE_RATE / 100;
/**
 * How much earlier sound effects start than needed. A compressor that had not heard the voice yet
 * would begin far too loud, and a room would be empty.
 */
const RUN_UP_FRAMES = SAMPLE_RATE / 5;

export interface MixSettings {
  /** Where the vocal starts, counted from the start of the beat. Negative cuts into the vocal. */
  readonly vocalOffsetFrames: number;
  readonly beatGainDb: number;
  readonly beatMuted: boolean;
  /** How far the beat goes down while there is a voice, from 0. */
  readonly duckDb: number;
  /** The trim of the preset. It comes after all effects. */
  readonly vocalTrimDb: number;
  /** Makes the vocal sound like another voice. It comes after all effects, and before the trim. */
  readonly vocalTone: ToneCurve | null;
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
  /**
   * How far each track is from its standard loudness. With levels, a limiter keeps the result from
   * getting too loud. Without them, the audio stays as it is.
   */
  readonly levels: TrackLevels | null;
  /** The waveform of the vocal as it was recorded. Without it, the beat never goes down for it. */
  readonly vocalPeaks: Float32Array | null;
  /** Whether the original can be heard in place of the effects. It takes a little work all the time. */
  readonly canCompare?: boolean;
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
  /** Applies new effect settings. Returns false, changing nothing, if it must be rebuilt instead. */
  updateModules(modules: readonly PresetModule[]): boolean;
  /**
   * Plays the vocal without its effects, as loud as with them, or goes back to the effects. Does nothing
   * without `canCompare`.
   */
  hearOriginal(isOn: boolean): void;
}

export async function createRenderer(options: RendererOptions): Promise<Renderer> {
  const { levels, registry } = options;
  const voice = levels ? atLevel(options.voice, toGain(levels.vocalDb)) : options.voice;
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
  return new TrackRenderer(atStandardLevel(options), voiceEffects, soundEffects);
}

function atStandardLevel(options: RendererOptions): RendererOptions {
  const { vocal, beat, levels } = options;
  if (!levels) return options;
  return {
    ...options,
    vocal: vocal && amplify(vocal, toGain(levels.vocalDb)),
    beat: beat && amplify(beat, toGain(levels.beatDb)),
  };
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
  private readonly toneFilters: FadingFilters;
  private vocalTone: ToneCurve | null = null;
  /** For how long the tone rings on. */
  private toneTailFrames = 0;
  private readonly vocalLevel: SmoothedValue;
  private readonly beatLevel: SmoothedValue;
  /** Only in a mix: a singer who is recording hears the beat as it is. */
  private readonly duckCurve: DuckCurve | null;
  private readonly duckDepth: SmoothedValue;
  /** Where in the song the curve begins. It follows the vocal when that is moved. */
  private readonly duckStart: SmoothedValue;
  private readonly limiter: Limiter | null;
  private readonly comparison: Comparison | null;
  private modules: readonly PresetModule[];
  /** The next frame to mix. With a limiter, that is ahead of what comes out. */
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
    this.toneFilters = new FadingFilters(soundEffects.outputChannels);
    this.vocalLevel = new SmoothedValue(toGain(options.mix.vocalTrimDb), LEVEL_RAMP_FRAMES);
    this.beatLevel = new SmoothedValue(beatGain(options.mix), LEVEL_RAMP_FRAMES);
    this.duckCurve =
      vocal && this.beat && options.vocalPeaks
        ? new DuckCurve(options.vocalPeaks, options.levels?.vocalDb ?? 0)
        : null;
    this.duckDepth = new SmoothedValue(duckDepth(options.mix), LEVEL_RAMP_FRAMES);
    this.duckStart = new SmoothedValue(start, LEVEL_RAMP_FRAMES);
    this.limiter = options.levels && new Limiter(this.channels);
    this.comparison = vocal && options.canCompare ? new Comparison(vocal, MAX_BLOCK_FRAMES) : null;
    this.modules = options.modules;
    this.changeTone(options.mix.vocalTone);
    this.seek(0);
  }

  get totalFrames(): number {
    const tailFrames =
      this.voiceEffects.tailFrames + this.soundEffects.tailFrames + this.toneTailFrames;
    const vocalFrames = this.vocal ? Math.max(0, this.vocal.end) + tailFrames : 0;
    return Math.max(vocalFrames, this.beat?.frames ?? 0);
  }

  seek(frame: number): void {
    this.position = frame;
    const { vocalLevel, beatLevel, duckDepth, duckStart } = this;
    for (const value of [vocalLevel, beatLevel, duckDepth, duckStart]) value.snap();
    if (this.vocal) this.cueVocal(this.vocal);
    this.comparison?.reset();
    if (this.limiter) this.cueLimiter(this.limiter);
  }

  render(output: AudioBlock, frames: number): void {
    for (let done = 0; done < frames; done += MAX_BLOCK_FRAMES) {
      const count = Math.min(MAX_BLOCK_FRAMES, frames - done);
      const block = output.map((channel) => channel.subarray(done, done + count));
      for (const channel of block) channel.fill(0);
      if (this.vocal) this.addVocal(this.vocal, block, count);
      if (this.beat) this.addBeat(this.beat, block, count);
      this.limiter?.process(block, count);
      this.position += count;
    }
  }

  updateMix(mix: MixSettings): void {
    this.changeTone(mix.vocalTone);
    this.vocalLevel.setTarget(toGain(mix.vocalTrimDb));
    this.beatLevel.setTarget(beatGain(mix));
    this.duckDepth.setTarget(duckDepth(mix));
    if (!this.hasBeat) return;
    this.vocal?.moveTo(mix.vocalOffsetFrames);
    this.duckStart.setTarget(mix.vocalOffsetFrames);
  }

  updateModules(modules: readonly PresetModule[]): boolean {
    const { voiceModules, soundModules } = splitByStage(modules, this.registry);
    const isUpdated =
      this.soundEffects.accepts(soundModules) &&
      this.voiceEffects.update(voiceModules) &&
      this.soundEffects.update(soundModules);
    if (isUpdated && !isSameData(modules, this.modules)) {
      this.modules = modules;
      this.comparison?.settingsChanged();
    }
    return isUpdated;
  }

  hearOriginal(isOn: boolean): void {
    this.comparison?.hearOriginal(isOn);
  }

  private changeTone(tone: ToneCurve | null): void {
    if (isSameData(tone, this.vocalTone)) return;
    this.vocalTone = tone;
    const filters = curveFilters(tone);
    this.toneFilters.change(filters);
    this.toneTailFrames = Math.max(0, ...filters.map(ringingFrames));
    this.comparison?.settingsChanged();
  }

  /** Gets the sound effects and the tone under way, so that what comes out next is for `position`. */
  private cueVocal(vocal: VocalTrack): void {
    // Before the take there is nothing to hear.
    const heardFrames = Math.max(0, vocal.takeFrameAt(this.position));
    const runUpFrames = Math.min(RUN_UP_FRAMES, heardFrames);
    const start = this.position - runUpFrames;
    vocal.cue(start);
    this.soundEffects.reset(vocal.takeFrameAt(start));
    this.toneFilters.reset();
    const unheardFrames = runUpFrames + this.soundEffects.latencyFrames;
    for (let done = 0; done < unheardFrames; done += MAX_BLOCK_FRAMES) {
      this.playVocal(vocal, Math.min(MAX_BLOCK_FRAMES, unheardFrames - done));
    }
  }

  /** Mixes ahead by the limiter's delay, so that what comes out next is for the frame sought. */
  private cueLimiter(limiter: Limiter): void {
    limiter.reset();
    this.render(createBlock(this.channels, LIMITER_LATENCY_FRAMES), LIMITER_LATENCY_FRAMES);
  }

  private playVocal(vocal: VocalTrack, frames: number): void {
    vocal.read(this.vocalIn, frames);
    this.soundEffects.process(this.vocalIn, this.vocalOut, frames);
    this.toneFilters.process(this.vocalOut, frames);
  }

  private addVocal(vocal: VocalTrack, output: AudioBlock, frames: number): void {
    const { vocalOut } = this;
    this.playVocal(vocal, frames);
    for (let i = 0; i < frames; i++) {
      const level = this.vocalLevel.next();
      for (const channel of vocalOut) channel[i] *= level;
    }
    this.comparison?.mix(vocalOut, vocal.takeFrameAt(this.position), frames);
    for (let c = 0; c < output.length; c++) {
      const channel = vocalOut[Math.min(c, vocalOut.length - 1)];
      for (let i = 0; i < frames; i++) output[c][i] += channel[i];
    }
  }

  private addBeat(beat: FrameSource, output: AudioBlock, frames: number): void {
    beat.read(this.position, this.beatOut, frames);
    for (let i = 0; i < frames; i++) {
      const level = this.beatLevel.next() * this.nextDuckGain(this.position + i);
      for (let c = 0; c < output.length; c++) {
        output[c][i] += this.beatOut[Math.min(c, this.beatOut.length - 1)][i] * level;
      }
    }
  }

  private nextDuckGain(position: number): number {
    if (!this.duckCurve) return 1;
    const start = this.duckStart.next();
    return 1 - this.duckDepth.next() * this.duckCurve.at(position - start);
  }
}

/** Whether two pieces of plain data are the same. */
function isSameData(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function beatGain({ beatGainDb, beatMuted }: MixSettings): number {
  return beatMuted ? 0 : toGain(beatGainDb);
}

/** The share of the beat that goes away when it is all the way down. */
function duckDepth({ duckDb }: MixSettings): number {
  return 1 - toGain(-duckDb);
}
