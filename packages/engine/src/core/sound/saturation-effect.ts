import type { AudioBlock } from "../audio";
import { toGain } from "../decibels";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import type { ParamValues } from "../params";
import { createSincFilter } from "../sinc-filter";
import { SmoothedValue } from "../smoothing";
import { FadingFilters } from "./fading-filters";
import { designFilter } from "./filter";

/** A level that stays what it was, however hard the sound is driven. */
const KEPT_LEVEL = toGain(-14);

/**
 * For the points on and between two frames. With fewer points, the highest harmonics would be folded
 * back into the sound.
 */
const REACH = 8;
const [ON_FRAME, QUARTER, HALF, THREE_QUARTERS] = [0, 0.25, 0.5, 0.75].map((fraction) =>
  createSincFilter({ fraction, reach: REACH, cutoff: 0.85, beta: 6 }),
);
const LATENCY_FRAMES = 2 * REACH;
const HISTORY = 32;

const TAIL_FRAMES = 480;
const GLIDE_FRAMES = 480;

/** Adds warmth and edge, as tape and tubes do when they are driven hard. */
export const saturationEffect: ModuleDefinition = {
  type: "saturation",
  stage: "sound",
  params: {
    drive: { kind: "number", label: "Drive", min: 0, max: 24, default: 6, unit: "dB" },
    toneHz: {
      kind: "number",
      label: "Tone",
      min: 2_000,
      max: 16_000,
      default: 12_000,
      unit: "Hz",
    },
    mix: { kind: "number", label: "Mix", min: 0, max: 100, default: 30, unit: "%" },
  },
  output: () => "same",
  latencyFrames: () => LATENCY_FRAMES,
  tailFrames: () => TAIL_FRAMES,
  create: ({ inputChannels }) => new Saturation(inputChannels),
};

class Saturation implements ModuleProcessor {
  private readonly channels: readonly DrivenChannel[];
  private readonly tone: FadingFilters;
  private toneHz = 0;
  private readonly drive = new SmoothedValue(1, GLIDE_FRAMES);
  private readonly mix = new SmoothedValue(0, GLIDE_FRAMES);

  constructor(channels: number) {
    this.channels = Array.from({ length: channels }, () => new DrivenChannel());
    this.tone = new FadingFilters(channels);
  }

  setParams(values: ParamValues): void {
    this.drive.setTarget(toGain(Number(values.drive)));
    this.mix.setTarget(Number(values.mix) / 100);
    if (values.toneHz === this.toneHz) return;
    this.toneHz = Number(values.toneHz);
    this.tone.change([designFilter({ shape: "highCut", hz: this.toneHz })]);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++) {
      this.tone.advance();
      const drive = this.drive.next();
      const mix = this.mix.next();
      for (let c = 0; c < input.length; c++) {
        const channel = this.channels[c];
        const driven = this.tone.next(c, channel.next(input[c][i], drive));
        const untouched = channel.untouched;
        output[c][i] = untouched + (driven - untouched) * mix;
      }
    }
  }

  reset(): void {
    for (const channel of this.channels) channel.reset();
    this.tone.reset();
    this.drive.snap();
    this.mix.snap();
  }
}

/**
 * Drives one channel at four points per frame: it works out the points between the frames, bends them
 * all, and filters them back to one per frame.
 */
class DrivenChannel {
  private readonly input = new Float64Array(2 * HISTORY);
  /** What each of the points became. */
  private readonly points = Array.from({ length: 4 }, () => new Float64Array(2 * HISTORY));
  /** The latest samples are kept twice, so any stretch of them is in one piece. This is the second. */
  private newest = HISTORY;
  private drive = 0;
  private level = 0;

  /** The input at the frame that the last driven one belongs to. */
  get untouched(): number {
    return this.input[this.newest - LATENCY_FRAMES];
  }

  next(sample: number, drive: number): number {
    if (drive !== this.drive) {
      this.drive = drive;
      this.level = KEPT_LEVEL / Math.tanh(drive * KEPT_LEVEL);
    }
    this.newest = this.newest + 1 === 2 * HISTORY ? HISTORY : this.newest + 1;
    this.add(this.input, sample);
    this.driveFrame(drive);
    return this.filterFrame() * this.level;
  }

  reset(): void {
    this.input.fill(0);
    for (const point of this.points) point.fill(0);
  }

  private add(history: Float64Array, sample: number): void {
    history[this.newest] = sample;
    history[this.newest - HISTORY] = sample;
  }

  private driveFrame(drive: number): void {
    const first = this.newest - 2 * REACH + 1;
    let [onFrame, quarter, half, threeQuarters] = [0, 0, 0, 0];
    for (let tap = 0; tap < 2 * REACH; tap++) {
      const around = this.input[first + tap];
      onFrame += ON_FRAME[tap] * around;
      quarter += QUARTER[tap] * around;
      half += HALF[tap] * around;
      threeQuarters += THREE_QUARTERS[tap] * around;
    }
    this.add(this.points[0], Math.tanh(drive * onFrame));
    this.add(this.points[1], Math.tanh(drive * quarter));
    this.add(this.points[2], Math.tanh(drive * half));
    this.add(this.points[3], Math.tanh(drive * threeQuarters));
  }

  /** Seen from a point a quarter after a frame, the next frame is three quarters away. */
  private filterFrame(): number {
    const first = this.newest - 2 * REACH + 1;
    const [onFrame, quarter, half, threeQuarters] = this.points;
    let sum = 0;
    for (let tap = 0; tap < 2 * REACH; tap++) {
      sum +=
        ON_FRAME[tap] * onFrame[first + tap] +
        THREE_QUARTERS[tap] * quarter[first + tap - 1] +
        HALF[tap] * half[first + tap - 1] +
        QUARTER[tap] * threeQuarters[first + tap - 1];
    }
    return sum / 4;
  }
}
