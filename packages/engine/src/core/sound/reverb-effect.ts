import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import { percent, type ParamValues } from "../params";
import { SmoothedValue } from "../smoothing";
import { planFade, planRoom, Room, type RoomPlan, type RoomShape } from "./room";

/** The reverb of a loud voice is loud, so it takes a while to fade without a click. */
const GLIDE_FRAMES = 2_400;
const FRAMES_PER_MS = SAMPLE_RATE / 1_000;

/** Puts the voice in a room. */
export const reverbEffect: ModuleDefinition = {
  type: "reverb",
  name: "Reverb",
  stage: "sound",
  params: {
    size: percent("Size", 50),
    seconds: {
      kind: "number",
      label: "Length",
      min: 0.3,
      max: 6,
      default: 1.5,
      unit: "s",
      step: 0.1,
    },
    preDelayMs: {
      kind: "number",
      label: "Pre-delay",
      min: 0,
      max: 100,
      default: 20,
      unit: "ms",
      step: 1,
    },
    brightness: percent("Brightness", 50),
    mix: percent("Mix", 20),
  },
  output: () => "stereo",
  latencyFrames: () => 0,
  tailFrames: (values) => shapeOf(values).preDelayFrames + roomFadeFrames(values),
  fadeFrames: roomFadeFrames,
  create: () => new Reverb(),
};

class Reverb implements ModuleProcessor {
  private readonly room = new Room();
  private shape: RoomShape | null = null;
  private lines: readonly number[] = [];
  /** Set while the old room fades out, as sound cannot move from one room to another. */
  private next: RoomPlan | null = null;
  /** How much of the voice gets into the room, and how much of the room is heard. */
  private readonly entrance = new SmoothedValue(1, GLIDE_FRAMES);
  private readonly exit = new SmoothedValue(1, GLIDE_FRAMES);
  private readonly mix = new SmoothedValue(0, GLIDE_FRAMES);

  setParams(values: ParamValues): void {
    this.mix.setTarget(Number(values.mix) / 100);
    const fade = { seconds: Number(values.seconds), brightness: Number(values.brightness) / 100 };
    const shape = shapeOf(values);
    if (!this.next && this.shape && isSame(shape, this.shape)) {
      this.room.setFade(planFade(this.lines, fade));
      return;
    }
    this.shape = shape;
    this.next = planRoom(shape, fade);
    this.exit.setTarget(0);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    const right = input[input.length - 1];
    for (let i = 0; i < frames; i++) {
      if (this.next && this.exit.settled) this.enter(this.next);
      const entrance = this.entrance.next();
      this.room.next(entrance * input[0][i], entrance * right[i]);
      const level = this.mix.next() * this.exit.next();
      output[0][i] = input[0][i] + level * this.room.left;
      output[1][i] = right[i] + level * this.room.right;
    }
  }

  reset(): void {
    if (this.next) this.enter(this.next);
    this.room.reset();
    this.entrance.snap();
    this.mix.snap();
  }

  /** The room is silent at first, so only the voice has to fade in. */
  private enter(plan: RoomPlan): void {
    this.lines = plan.lines;
    this.next = null;
    this.room.enter(plan);
    this.exit.setTarget(1);
    this.exit.snap();
    this.entrance.setTarget(0);
    this.entrance.snap();
    this.entrance.setTarget(1);
  }
}

function isSame(a: RoomShape, b: RoomShape): boolean {
  return a.size === b.size && a.preDelayFrames === b.preDelayFrames;
}

/** How long it takes the sound of the room to go down by 90 dB. */
function roomFadeFrames({ seconds }: ParamValues): number {
  return Math.ceil(1.5 * Number(seconds) * SAMPLE_RATE);
}

function shapeOf(values: ParamValues): RoomShape {
  return {
    size: Number(values.size) / 100,
    preDelayFrames: Math.round(Number(values.preDelayMs) * FRAMES_PER_MS),
  };
}
