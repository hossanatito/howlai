import { FilterRun, type FilterCoefficients } from "./filter";

const FADE_FRAMES = 960;

/**
 * Filters one after the other, on every channel, which can be exchanged while they run. Changing the
 * numbers of a running filter jolts it, so the new ones run beside the old ones and fade in.
 */
export class FadingFilters {
  private current: FilterBank;
  private incoming: FilterBank | null = null;
  /** Set while another one is still fading in. */
  private waiting: FilterBank | null = null;
  private fadedFrames = 0;

  constructor(private readonly channels: number) {
    this.current = new FilterBank([], channels);
  }

  change(filters: readonly FilterCoefficients[]): void {
    const bank = new FilterBank(filters, this.channels);
    if (this.incoming) this.waiting = bank;
    else this.incoming = bank;
  }

  /** Has to be called at the start of every frame. */
  advance(): void {
    if (!this.incoming) return;
    if (this.fadedFrames === FADE_FRAMES) {
      this.current = this.incoming;
      this.incoming = this.waiting;
      this.waiting = null;
      this.fadedFrames = 0;
    }
    if (this.incoming) this.fadedFrames++;
  }

  next(channel: number, sample: number): number {
    const value = this.current.next(channel, sample);
    if (!this.incoming) return value;
    const share = this.fadedFrames / FADE_FRAMES;
    return value + (this.incoming.next(channel, sample) - value) * share;
  }

  /** Jumps to the latest filters and forgets earlier audio. */
  reset(): void {
    this.current = this.waiting ?? this.incoming ?? this.current;
    this.current.reset();
    this.incoming = null;
    this.waiting = null;
    this.fadedFrames = 0;
  }
}

class FilterBank {
  private readonly runs: readonly (readonly FilterRun[])[];

  constructor(filters: readonly FilterCoefficients[], channels: number) {
    this.runs = Array.from({ length: channels }, () =>
      filters.map((filter) => new FilterRun(filter)),
    );
  }

  next(channel: number, sample: number): number {
    let value = sample;
    for (const run of this.runs[channel]) value = run.next(value);
    return value;
  }

  reset(): void {
    for (const run of this.runs.flat()) run.reset();
  }
}
