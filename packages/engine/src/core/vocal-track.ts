import { createBlock, type AudioBlock, type FrameSource } from "./audio";
import type { Chain } from "./chain";

/**
 * How much earlier voice effects start than needed. By then the averages of the cleanup are right, and
 * a robot buzzes.
 */
const RUN_UP_FRAMES = 8_192;

/**
 * The vocal after its voice effects, laid out along the song. It can be moved while it plays, and the
 * effects still know which frame of the take they are working on.
 */
export class VocalTrack {
  private readonly input: AudioBlock;
  private readonly moved: AudioBlock;
  private nextStart: number;
  /** The frame of the take that the effects get next. */
  private takeFrame = 0;

  /** `start` is where in the song the take begins. Blocks are never longer than `maxFrames`. */
  constructor(
    private readonly source: FrameSource,
    private readonly effects: Chain,
    private start: number,
    private readonly maxFrames: number,
  ) {
    this.input = createBlock(source.channels, maxFrames);
    this.moved = createBlock(effects.outputChannels, maxFrames);
    this.nextStart = start;
  }

  /** The song frame after the last one of the take. */
  get end(): number {
    return this.nextStart + this.source.frames;
  }

  /** The frame of the take that belongs to a frame of the song. */
  takeFrameAt(position: number): number {
    return position - this.nextStart;
  }

  /** Moves the take with the next block, or at once if the track is cued first. */
  moveTo(start: number): void {
    this.nextStart = start;
  }

  /** Gets ready to continue from a frame of the song. */
  cue(position: number): void {
    this.start = this.nextStart;
    this.takeFrame = position - this.start - RUN_UP_FRAMES;
    this.effects.reset(this.takeFrame);
    const unheardFrames = RUN_UP_FRAMES + this.effects.latencyFrames;
    for (let done = 0; done < unheardFrames; done += this.maxFrames) {
      this.play(this.moved, Math.min(this.maxFrames, unheardFrames - done));
    }
  }

  /** Fills `output` with the next frames of the song. */
  read(output: AudioBlock, frames: number): void {
    const position = this.takeFrame - this.effects.latencyFrames + this.start;
    this.play(output, frames);
    if (this.nextStart === this.start) return;
    this.cue(position);
    this.play(this.moved, frames);
    crossfade(output, this.moved, frames);
  }

  private play(output: AudioBlock, frames: number): void {
    this.source.read(this.takeFrame, this.input, frames);
    this.effects.process(this.input, output, frames);
    this.takeFrame += frames;
  }
}

/** Fades from `target` to `next` over the block, leaving the result in `target`. */
function crossfade(target: AudioBlock, next: AudioBlock, frames: number): void {
  target.forEach((channel, index) => {
    for (let i = 0; i < frames; i++) {
      channel[i] += (next[index][i] - channel[i]) * ((i + 1) / frames);
    }
  });
}
