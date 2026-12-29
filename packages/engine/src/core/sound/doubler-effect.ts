import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import type { ParamValues } from "../params";
import { SmoothedValue, SmoothedValues } from "../smoothing";
import { WanderingLine } from "./wandering-line";

const GLIDE_FRAMES = 480;
/** A new drift moves the copies, which bends their pitch. Slowly, that is not noticed. */
const DRIFT_GLIDE_FRAMES = 9_600;

interface Copy {
  readonly lateFrames: number;
  /** How often it goes back and forth, in Hz. The two never meet, so no pattern is heard. */
  readonly slowHz: number;
  readonly fastHz: number;
  readonly start: number;
}

/** 17 ms and 26 ms: too close to be heard as echoes, too far apart to sound like a pipe. */
const LEFT: Copy = { lateFrames: 816, slowHz: 0.31, fastHz: 0.83, start: 0 };
const RIGHT: Copy = { lateFrames: 1_248, slowHz: 0.23, fastHz: 0.71, start: 2 };
/** How far a copy wanders at full drift, in frames. */
const SLOW_REACH = 130;
const FAST_REACH = 45;
/** The latest that a copy can be, and the frames around it that are read with it. */
const TAIL_FRAMES = 1_430;

/** Two looser copies beside the voice, as if it had been sung three times. */
export const doublerEffect: ModuleDefinition = {
  type: "doubler",
  stage: "sound",
  params: {
    width: { kind: "number", label: "Width", min: 0, max: 100, default: 100, unit: "%" },
    drift: { kind: "number", label: "Drift", min: 0, max: 100, default: 50, unit: "%" },
    level: { kind: "number", label: "Level", min: 0, max: 100, default: 50, unit: "%" },
  },
  output: () => "stereo",
  latencyFrames: () => 0,
  tailFrames: () => TAIL_FRAMES,
  create: () => new Doubler(),
};

class Doubler implements ModuleProcessor {
  private readonly drift = new SmoothedValue(0, DRIFT_GLIDE_FRAMES);
  private readonly left = this.follow(LEFT);
  private readonly right = this.follow(RIGHT);
  /** How loud a copy is on its own side, and on the other. */
  private readonly gains = new SmoothedValues(2, GLIDE_FRAMES);

  setParams({ width, drift, level }: ParamValues): void {
    this.drift.setTarget(Number(drift) / 100);
    const across = (1 - Number(width) / 100) / 2;
    const loudness = Number(level) / 100;
    this.gains.setTargets([loudness * Math.sqrt(1 - across), loudness * Math.sqrt(across)]);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    for (let i = 0; i < frames; i++) {
      const leftVoice = input[0][i];
      const rightVoice = input[input.length - 1][i];
      this.drift.next();
      const leftCopy = this.left.next(leftVoice);
      const rightCopy = this.right.next(rightVoice);
      const [own, other] = this.gains.next();
      output[0][i] = leftVoice + own * leftCopy + other * rightCopy;
      output[1][i] = rightVoice + other * leftCopy + own * rightCopy;
    }
  }

  reset(frame: number): void {
    this.drift.snap();
    this.gains.snap();
    this.left.reset(frame);
    this.right.reset(frame);
  }

  private follow({ lateFrames, slowHz, fastHz, start }: Copy): WanderingLine {
    return new WanderingLine((frame) => {
      const turn = (2 * Math.PI * frame) / SAMPLE_RATE;
      const slow = SLOW_REACH * Math.sin(slowHz * turn + start);
      const fast = FAST_REACH * Math.sin(fastHz * turn + 2 * start);
      return lateFrames + this.drift.value * (slow + fast);
    });
  }
}
