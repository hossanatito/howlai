import { SAMPLE_RATE } from "../constants";
import { settle, SmoothedValues } from "../smoothing";

/** What cannot change while there is sound in the room. */
export interface RoomShape {
  /** From 0 to 1. */
  readonly size: number;
  readonly preDelayFrames: number;
}

export interface RoomFade {
  /** How long the reverb takes to fade by 60 dB. */
  readonly seconds: number;
  /** From 0 to 1. The duller the room, the sooner the highs are gone. */
  readonly brightness: number;
}

/** A room that is worked out, so that sound can enter it without any more work. */
export interface RoomPlan {
  readonly preDelayFrames: number;
  readonly lines: readonly number[];
  /** For each side. */
  readonly diffusers: readonly (readonly number[])[];
  readonly fade: FadePlan;
}

/** What each line does to the sound. */
export interface FadePlan {
  readonly kept: readonly number[];
  readonly dullness: readonly number[];
  readonly level: readonly [number];
}

/** Lengths in frames for a room of middle size. No two have a common factor, so echoes never pile up. */
const LINES = [1_009, 1_193, 1_423, 1_657, 1_931, 2_269, 2_647, 3_079];
const DIFFUSERS = [
  [142, 107, 379, 277, 601, 853],
  [151, 113, 389, 271, 617, 839],
];
const DIFFUSION = 0.65;

/** The first lines swing in length by this many frames, so that the room does not ring on a note. */
const SWING_FRAMES = 6;
const SWINGS = [
  { hz: 0.37, start: 0 },
  { hz: 0.48, start: 1.7 },
  { hz: 0.59, start: 3.1 },
  { hz: 0.71, start: 4.9 },
];
const FRAMES_PER_SWING_STEP = 32;

/** Powers of two, so that positions wrap around with a mask. */
const LINE_MASK = 8_191;
const DIFFUSER_MASK = 2_047;

const LOW_CUT_SHARE = 1 - Math.exp((-2 * Math.PI * 150) / SAMPLE_RATE);
const HIGHS_HZ = 6_000;
const GLIDE_FRAMES = 480;
/** Keeps the energy the same when all lines are mixed. */
const MIX_GAIN = 1 / Math.sqrt(LINES.length);

export function planRoom({ size, preDelayFrames }: RoomShape, fade: RoomFade): RoomPlan {
  const scale = 0.5 * 4 ** size;
  const lines = LINES.map((length) => nextPrime(length * scale));
  const diffusers = DIFFUSERS.map((lengths) =>
    lengths.map((length) => nextPrime(length * (0.6 + 0.4 * scale))),
  );
  return { preDelayFrames, lines, diffusers, fade: planFade(lines, fade) };
}

/** The sound of a room can fade faster or slower while there is sound in it. */
export function planFade(lines: readonly number[], { seconds, brightness }: RoomFade): FadePlan {
  const secondsOfHighs = seconds * (0.2 + 0.7 * brightness);
  const keptAfter = (length: number, time: number) => 10 ** ((-3 * length) / (time * SAMPLE_RATE));
  const kept = lines.map((length) => keptAfter(length, seconds));
  const dullness = lines.map((length, line) =>
    dullnessFor(keptAfter(length, secondsOfHighs) / kept[line]),
  );
  const energy = kept.reduce((sum, gain) => sum + gain * gain, 0) / kept.length;
  return { kept, dullness, level: [Math.sqrt(1 - energy)] };
}

/**
 * A room that is full of echoes: sound goes round in eight delay lines of different length, and every
 * line feeds all the others.
 */
export class Room {
  /** What is heard on each side, after `next`. */
  left = 0;
  right = 0;

  private readonly sides = DIFFUSERS.map(() => new Entrance());
  private readonly lines = LINES.map(() => new Float32Array(LINE_MASK + 1));
  private readonly lengths = new Int32Array(LINES.length);
  /** What comes out of each line right now. */
  private readonly echoes = new Float64Array(LINES.length);
  private readonly dulled = new Float64Array(LINES.length);
  /** How far back each line is read, and how much of the way from there to the next frame. */
  private readonly reach = new Int32Array(LINES.length);
  private readonly between = new Float64Array(LINES.length);
  private frame = 0;

  /** What is left of the sound after one way through each line, and how much its highs are dulled. */
  private readonly kept = new SmoothedValues(LINES.length, GLIDE_FRAMES);
  private readonly dullness = new SmoothedValues(LINES.length, GLIDE_FRAMES);
  /** The longer a sound goes on, the louder it adds up. This makes up for it. */
  private readonly level = new SmoothedValues(1, GLIDE_FRAMES);

  /** Starts anew in another room, without a sound in it. */
  enter(plan: RoomPlan): void {
    this.lengths.set(plan.lines);
    this.reach.set(plan.lines);
    this.sides.forEach((side, i) => {
      side.enter(plan.diffusers[i], plan.preDelayFrames);
    });
    this.setFade(plan.fade);
    this.reset();
  }

  setFade({ kept, dullness, level }: FadePlan): void {
    this.kept.setTargets(kept);
    this.dullness.setTargets(dullness);
    this.level.setTargets(level);
  }

  reset(): void {
    for (const side of this.sides) side.reset();
    for (const line of this.lines) line.fill(0);
    for (const values of [this.kept, this.dullness, this.level]) values.snap();
    this.dulled.fill(0);
    this.frame = 0;
  }

  next(left: number, right: number): void {
    const { echoes, lines } = this;
    const at = this.frame & LINE_MASK;
    if (this.frame % FRAMES_PER_SWING_STEP === 0) this.swingLines();
    this.frame++;
    const early = this.sides[0].next(left);
    const late = this.sides[1].next(right);

    this.readLines(at);
    const level = this.level.next()[0];
    this.left = level * (early / 2 + echoes[0] - echoes[2] + echoes[4] - echoes[6]);
    this.right = level * (late / 2 + echoes[1] - echoes[3] + echoes[5] - echoes[7]);

    mixAll(echoes);
    for (let line = 0; line < lines.length; line++) {
      const side = line % 2 === 0 ? early : late;
      const isInverted = (line & 2) !== 0;
      lines[line][at] = settle(echoes[line] * MIX_GAIN + (isInverted ? -side : side));
    }
  }

  private readLines(at: number): void {
    const { lines, reach, between, dulled, echoes } = this;
    const kept = this.kept.next();
    const dullness = this.dullness.next();
    for (let line = 0; line < lines.length; line++) {
      const samples = lines[line];
      const from = samples[(at - reach[line]) & LINE_MASK];
      const to = samples[(at - reach[line] + 1) & LINE_MASK];
      const echo = from + (to - from) * between[line];
      dulled[line] = settle(echo + (dulled[line] - echo) * dullness[line]);
      echoes[line] = dulled[line] * kept[line];
    }
  }

  private swingLines(): void {
    SWINGS.forEach(({ hz, start }, line) => {
      const angle = start + (2 * Math.PI * hz * this.frame) / SAMPLE_RATE;
      const delay = this.lengths[line] + SWING_FRAMES * (1 + Math.sin(angle));
      this.reach[line] = Math.ceil(delay);
      this.between[line] = this.reach[line] - delay;
    });
  }
}

/** The way of one side into the room: it waits, loses its lows and is smeared. */
class Entrance {
  private readonly waiting = new Float32Array(LINE_MASK + 1);
  private readonly diffusers = DIFFUSERS[0].map(() => new Diffuser());
  private preDelayFrames = 0;
  private lows = 0;
  private position = 0;

  enter(lengths: readonly number[], preDelayFrames: number): void {
    this.preDelayFrames = preDelayFrames;
    this.diffusers.forEach((diffuser, i) => {
      diffuser.length = lengths[i];
    });
  }

  next(sample: number): number {
    this.waiting[this.position] = sample;
    const early = this.waiting[(this.position - this.preDelayFrames) & LINE_MASK];
    this.position = (this.position + 1) & LINE_MASK;
    this.lows = settle(this.lows + LOW_CUT_SHARE * (early - this.lows));
    let value = early - this.lows;
    for (const diffuser of this.diffusers) value = diffuser.next(value);
    return value;
  }

  reset(): void {
    this.waiting.fill(0);
    this.lows = 0;
    for (const diffuser of this.diffusers) diffuser.reset();
  }
}

/** Turns one click into many, without changing how loud any frequency is. */
class Diffuser {
  length = 1;
  private readonly samples = new Float32Array(DIFFUSER_MASK + 1);
  private position = 0;

  next(sample: number): number {
    const delayed = this.samples[(this.position - this.length) & DIFFUSER_MASK];
    const kept = settle(sample - DIFFUSION * delayed);
    this.samples[this.position] = kept;
    this.position = (this.position + 1) & DIFFUSER_MASK;
    return delayed + DIFFUSION * kept;
  }

  reset(): void {
    this.samples.fill(0);
  }
}

/** Lets every line feed all the others. This is a Hadamard matrix, worked out in three steps. */
function mixAll(values: Float64Array): void {
  for (let step = 1; step < values.length; step *= 2) {
    for (let i = 0; i < values.length; i++) {
      if ((i & step) !== 0) continue;
      const a = values[i];
      const b = values[i | step];
      values[i] = a + b;
      values[i | step] = a - b;
    }
  }
}

/** How strong a one-pole filter has to be to let through this share of the highs. */
function dullnessFor(share: number): number {
  const power = Math.min(0.9999, share * share);
  const middle = (1 - power * Math.cos((2 * Math.PI * HIGHS_HZ) / SAMPLE_RATE)) / (1 - power);
  return middle - Math.sqrt(middle * middle - 1);
}

function nextPrime(length: number): number {
  let candidate = Math.round(length);
  while (!isPrime(candidate)) candidate++;
  return candidate;
}

function isPrime(value: number): boolean {
  for (let factor = 2; factor * factor <= value; factor++) {
    if (value % factor === 0) return false;
  }
  return true;
}
