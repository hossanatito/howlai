const RING_FRAMES = 2_048;
const MASK = RING_FRAMES - 1;
/** The lateness is set this often, always at the same frames of the take, and moves on evenly. */
const STEP_FRAMES = 32;

/** Repeats a sound a little later. As its lateness is always moving, so is the pitch. */
export class WanderingLine {
  private readonly ring = new Float32Array(RING_FRAMES);
  /** The frame of the take that comes in next. */
  private position = 0;
  private late = 0;
  private change = 0;

  /** `latenessAt` tells how many frames late a frame of the take is: at least 2, and less than `RING_FRAMES` - 1. */
  constructor(private readonly latenessAt: (frame: number) => number) {}

  /** Takes in one frame, and gives out an earlier one. */
  next(sample: number): number {
    const { ring, position } = this;
    ring[position & MASK] = sample;
    const at = position - this.late;
    const before = Math.floor(at);
    const value = between(
      ring[(before - 1) & MASK],
      ring[before & MASK],
      ring[(before + 1) & MASK],
      ring[(before + 2) & MASK],
      at - before,
    );
    this.late += this.change;
    this.position = position + 1;
    if (this.position % STEP_FRAMES === 0) this.headForNextStep();
    return value;
  }

  /** Starts afresh. The next input frame is `frame` of the take. */
  reset(frame: number): void {
    this.ring.fill(0);
    this.position = frame;
    this.late = this.latenessAt(frame);
    // In the middle of a step, it is slightly off until the next one. By then, there is no sound yet.
    this.headForNextStep();
  }

  private headForNextStep(): void {
    this.change = (this.latenessAt(this.position + STEP_FRAMES) - this.late) / STEP_FRAMES;
  }
}

/** What lies between `b` and `c` on a smooth curve through all four. */
function between(a: number, b: number, c: number, d: number, fraction: number): number {
  const bend = 2 * a - 5 * b + 4 * c - d + fraction * (3 * (b - c) + d - a);
  return b + 0.5 * fraction * (c - a + fraction * bend);
}
