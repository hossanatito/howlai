import type { AudioBlock } from "../audio";
import { FilterRun, type FilterCoefficients } from "./filter";

const FADE_FRAMES = 960;
const MAX_STEP_FRAMES = 512;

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
  private readonly samples = new Float64Array(MAX_STEP_FRAMES);
  private readonly newSamples = new Float64Array(MAX_STEP_FRAMES);

  constructor(private readonly channels: number) {
    this.current = new FilterBank([], channels);
  }

  change(filters: readonly FilterCoefficients[]): void {
    const bank = new FilterBank(filters, this.channels);
    if (this.incoming) this.waiting = bank;
    else this.incoming = bank;
  }

  /** Filters a block in place. */
  process(block: AudioBlock, frames: number): void {
    let from = 0;
    while (from < frames) {
      this.finishFade();
      const fadeFrames = this.incoming ? FADE_FRAMES - this.fadedFrames : frames;
      const to = Math.min(frames, from + Math.min(MAX_STEP_FRAMES, fadeFrames));
      for (let c = 0; c < block.length; c++) this.filterStep(c, block[c].subarray(from, to));
      if (this.incoming) this.fadedFrames += to - from;
      from = to;
    }
  }

  /** For effects that go from sample to sample. Has to be called at the start of every frame. */
  advance(): void {
    this.finishFade();
    if (this.incoming) this.fadedFrames++;
  }

  next(channel: number, sample: number): number {
    const value = this.current.next(channel, sample);
    if (!this.incoming) return value;
    const share = this.fadedFrames / FADE_FRAMES;
    return value + (this.incoming.next(channel, sample) - value) * share;
  }

  private finishFade(): void {
    if (!this.incoming || this.fadedFrames < FADE_FRAMES) return;
    this.current = this.incoming;
    this.incoming = this.waiting;
    this.waiting = null;
    this.fadedFrames = 0;
  }

  private filterStep(channel: number, output: Float32Array): void {
    const { samples, newSamples } = this;
    const frames = output.length;
    samples.set(output);
    if (this.incoming) {
      newSamples.set(output);
      this.incoming.process(channel, newSamples, frames);
    }
    this.current.process(channel, samples, frames);
    if (this.incoming) {
      for (let i = 0; i < frames; i++) {
        const share = (this.fadedFrames + i + 1) / FADE_FRAMES;
        samples[i] += (newSamples[i] - samples[i]) * share;
      }
    }
    for (let i = 0; i < frames; i++) output[i] = samples[i];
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

  process(channel: number, samples: Float64Array, frames: number): void {
    for (const run of this.runs[channel]) run.process(samples, frames);
  }

  reset(): void {
    for (const run of this.runs.flat()) run.reset();
  }
}
