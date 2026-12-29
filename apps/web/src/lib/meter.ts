/** The quietest level that shows. */
const RANGE_DB = 48;
const FALL_DB_PER_SECOND = 24;
const HOLD_MS = 1_000;

/** Turns peaks into the movement of a meter: up at once, and down slowly enough to read. */
export class MeterFall {
  private level: Mark = { height: 0, ms: 0 };
  private top: Mark = { height: 0, ms: 0 };

  /** Takes in the loudest sample of the last moment. */
  hit(peak: number, ms: number): void {
    const height = Math.min(1, Math.max(0, 1 + (20 * Math.log10(peak)) / RANGE_DB));
    const { level, top } = this.at(ms);
    if (height >= level) this.level = { height, ms };
    if (height >= top) this.top = { height, ms };
  }

  /** The level and the loudest point of the last while, both from 0 to 1. */
  at(ms: number): { readonly level: number; readonly top: number } {
    const level = fallen(this.level, ms);
    return { level, top: Math.max(level, fallen(this.top, ms - HOLD_MS)) };
  }
}

interface Mark {
  readonly height: number;
  readonly ms: number;
}

function fallen({ height, ms }: Mark, now: number): number {
  const seconds = Math.max(0, now - ms) / 1_000;
  return Math.max(0, height - (seconds * FALL_DB_PER_SECOND) / RANGE_DB);
}
