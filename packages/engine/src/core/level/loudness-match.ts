import type { AudioBlock } from "../audio";
import { SAMPLE_RATE } from "../constants";
import { Ears, fromLufs } from "./ears";

const HOP_FRAMES = SAMPLE_RATE / 10;
/** At first, as if this much had been heard at the usual loudness and come back unchanged. */
const TRUSTED_HOPS = 50;
const USUAL_POWER = fromLufs(-16);
/** A hop counts if it is above this, and not much softer than the loudest one before it. */
const SOFTEST_POWER = fromLufs(-50);
const PAUSE_SHARE = 10 ** (-13 / 10);
/** How much the loudest hop counts after another hop: 0.5 dB less every second. */
const REMEMBERED = 10 ** (-0.05 / 10);
const MAX_GAIN = 10 ** (12 / 20);

/**
 * Finds how much louder effects make a voice. It is an average over all that was heard, as a shorter one
 * would go up and down with single words. The trims of the presets are right for most voices, so it
 * starts from the belief that nothing has to be made up for.
 */
export class LoudnessMatch {
  private beforeEars = new Ears();
  private afterEars = new Ears();
  private framesInHop = 0;
  private beforePower = USUAL_POWER;
  private afterPower = USUAL_POWER;
  private hops = TRUSTED_HOPS;
  private loudest = 0;

  /** What the untouched voice has to be multiplied by to be as loud as what came back. */
  get gain(): number {
    const gain = Math.sqrt(this.afterPower / this.beforePower);
    return Math.min(MAX_GAIN, Math.max(1 / MAX_GAIN, gain));
  }

  /** After this many more frames, the gain can change. */
  get framesLeftInHop(): number {
    return HOP_FRAMES - this.framesInHop;
  }

  /** Listens to `frames` frames of the voice as it went in and as it came back. */
  add(before: AudioBlock, after: AudioBlock, from: number, frames: number): void {
    const end = from + frames;
    while (from < end) {
      const to = Math.min(end, from + this.framesLeftInHop);
      this.beforeEars.add(before, from, to);
      this.afterEars.add(after, from, to);
      this.framesInHop += to - from;
      from = to;
      if (this.framesInHop === HOP_FRAMES) this.closeHop();
    }
  }

  /** What was learned so far counts for less, because the effects may be louder or softer now. */
  settingsChanged(): void {
    this.hops = TRUSTED_HOPS;
  }

  /** The next audio does not follow on from the last. */
  skip(): void {
    this.beforeEars = new Ears();
    this.afterEars = new Ears();
    this.framesInHop = 0;
  }

  private closeHop(): void {
    const before = this.beforeEars.takeEnergy() / HOP_FRAMES;
    const after = this.afterEars.takeEnergy() / HOP_FRAMES;
    this.framesInHop = 0;
    this.loudest = Math.max(before, this.loudest * REMEMBERED);
    if (before < SOFTEST_POWER || before < this.loudest * PAUSE_SHARE) return;
    this.hops++;
    this.beforePower += (before - this.beforePower) / this.hops;
    this.afterPower += (after - this.afterPower) / this.hops;
  }
}
