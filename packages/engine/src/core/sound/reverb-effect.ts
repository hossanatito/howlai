import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import type { ModuleDefinition, ModuleProcessor } from "../module";
import type { ParamValues } from "../params";
import { SmoothedValue } from "../smoothing";
import { Room, type RoomFade, type RoomShape } from "./room";

/** The reverb of a loud voice is loud, so it takes a while to fade without a click. */
const GLIDE_FRAMES = 2_400;
const FRAMES_PER_MS = SAMPLE_RATE / 1_000;

/** Puts the voice in a room. */
export const reverbEffect: ModuleDefinition = {
  type: "reverb",
  stage: "sound",
  params: {
    size: { kind: "number", label: "Size", min: 0, max: 100, default: 50, unit: "%" },
    seconds: { kind: "number", label: "Length", min: 0.3, max: 6, default: 1.5, unit: "s" },
    preDelayMs: { kind: "number", label: "Pre-delay", min: 0, max: 100, default: 20, unit: "ms" },
    brightness: { kind: "number", label: "Brightness", min: 0, max: 100, default: 50, unit: "%" },
    mix: { kind: "number", label: "Mix", min: 0, max: 100, default: 20, unit: "%" },
  },
  output: () => "stereo",
  latencyFrames: () => 0,
  tailFrames: (values) =>
    Math.ceil(1.5 * Number(values.seconds) * SAMPLE_RATE) + shapeOf(values).preDelayFrames,
  create: () => new Reverb(),
};

class Reverb implements ModuleProcessor {
  private readonly room = new Room();
  private shape: RoomShape | null = null;
  private fade: RoomFade = { seconds: 1, brightness: 0 };
  /** Set while the old room fades out, as sound cannot move from one room to another. */
  private nextShape: RoomShape | null = null;
  /** How much of the voice gets into the room, and how much of the room is heard. */
  private readonly entrance = new SmoothedValue(1, GLIDE_FRAMES);
  private readonly exit = new SmoothedValue(1, GLIDE_FRAMES);
  private readonly mix = new SmoothedValue(0, GLIDE_FRAMES);

  setParams(values: ParamValues): void {
    this.mix.setTarget(Number(values.mix) / 100);
    this.fade = { seconds: Number(values.seconds), brightness: Number(values.brightness) / 100 };
    const shape = shapeOf(values);
    if (!this.nextShape && this.shape && isSame(shape, this.shape)) {
      this.room.setFade(this.fade);
      return;
    }
    this.nextShape = shape;
    this.exit.setTarget(0);
  }

  process(input: AudioBlock, output: AudioBlock, frames: number): void {
    const right = input[input.length - 1];
    for (let i = 0; i < frames; i++) {
      if (this.nextShape && this.exit.settled) this.enter(this.nextShape);
      const entrance = this.entrance.next();
      this.room.next(entrance * input[0][i], entrance * right[i]);
      const level = this.mix.next() * this.exit.next();
      output[0][i] = input[0][i] + level * this.room.left;
      output[1][i] = right[i] + level * this.room.right;
    }
  }

  reset(): void {
    if (this.nextShape) this.enter(this.nextShape);
    this.room.reset();
    this.entrance.snap();
    this.mix.snap();
  }

  /** The room is silent at first, so only the voice has to fade in. */
  private enter(shape: RoomShape): void {
    this.shape = shape;
    this.nextShape = null;
    this.room.build(shape, this.fade);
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

function shapeOf(values: ParamValues): RoomShape {
  return {
    size: Number(values.size) / 100,
    preDelayFrames: Math.round(Number(values.preDelayMs) * FRAMES_PER_MS),
  };
}
