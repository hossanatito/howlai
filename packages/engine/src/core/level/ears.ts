import type { AudioBlock } from "../audio";
import { filterPower, type FilterCoefficients } from "../sound/filter";

/** A head in the way makes high frequencies louder. The numbers are the standard's, for 48 kHz. */
const HEAD: FilterCoefficients = {
  b0: 1.53512485958697,
  b1: -2.69169618940638,
  b2: 1.19839281085285,
  a1: -1.69065929318241,
  a2: 0.73248077421585,
};
/** Ears are weak at low ones. */
const EAR: FilterCoefficients = {
  b0: 1,
  b1: -2,
  b2: 1,
  a1: -1.99004745483398,
  a2: 0.99007225036621,
};

/** Far below anything that could be heard. */
const NOTHING = 1e-30;

/**
 * Hears how strong audio is, the way ITU-R BS.1770-4 defines it: from two speakers, so mono audio
 * counts twice.
 */
export class Ears {
  private readonly filters = [new EarFilter(), new EarFilter()];
  private speakersPerChannel = 1;

  /** Listens to the frames from `from` up to `to`. */
  add(block: AudioBlock, from: number, to: number): void {
    this.speakersPerChannel = 2 / block.length;
    for (let c = 0; c < block.length; c++) this.filters[c].add(block[c], from, to);
  }

  /** The energy of what was heard since the last call. */
  takeEnergy(): number {
    let energy = 0;
    for (const filter of this.filters) energy += filter.takeEnergy();
    return this.speakersPerChannel * energy;
  }
}

/** The loudness, in LUFS, of audio with this much energy per frame. */
export function toLufs(power: number): number {
  return -0.691 + 10 * Math.log10(power);
}

/** The energy per frame of audio with this loudness. */
export function fromLufs(lufs: number): number {
  return 10 ** ((lufs + 0.691) / 10);
}

/** How much a frequency adds to the loudness, by the power it has. */
export function earWeight(hz: number): number {
  return filterPower(HEAD, hz) * filterPower(EAR, hz);
}

/** Weighs frequencies by how loud they seem. */
class EarFilter {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private z1 = 0;
  private z2 = 0;
  private energy = 0;

  add(input: Float32Array, from: number, to: number): void {
    // Local copies make this several times faster.
    let { x1, x2, y1, y2, z1, z2, energy } = this;
    for (let i = from; i < to; i++) {
      const x = input[i];
      const y = HEAD.b0 * x + HEAD.b1 * x1 + HEAD.b2 * x2 - HEAD.a1 * y1 - HEAD.a2 * y2;
      const z = EAR.b0 * y + EAR.b1 * y1 + EAR.b2 * y2 - EAR.a1 * z1 - EAR.a2 * z2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      z2 = z1;
      z1 = z;
      energy += z * z;
    }
    this.x1 = x1;
    this.x2 = x2;
    this.y1 = y1;
    this.y2 = y2;
    this.z1 = z1;
    this.z2 = z2;
    this.energy = energy;
  }

  /** The energy that has come out of the filter since the last call. */
  takeEnergy(): number {
    const { energy } = this;
    this.energy = 0;
    // In silence these fade towards 0 forever, and some processors are slow with tiny numbers.
    this.y1 = settled(this.y1);
    this.y2 = settled(this.y2);
    this.z1 = settled(this.z1);
    this.z2 = settled(this.z2);
    return energy;
  }
}

function settled(value: number): number {
  return Math.abs(value) < NOTHING ? 0 : value;
}
