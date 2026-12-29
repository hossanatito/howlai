import { SAMPLE_RATE } from "../core/constants";
import { VOICE_HOP_FRAMES } from "../core/voice/analysis";
import { loudest, noise } from "./signals";

const HIGHEST_HARMONIC_HZ = 12_000;
/** Centre and width in Hz of what makes an "ah" sound like one. */
const RESONANCES = [
  [700, 90],
  [1_220, 110],
  [2_600, 160],
  [3_400, 220],
] as const;

export interface SingerOptions {
  /** Loudness of the breath, where the voice itself peaks at 0.5. */
  readonly breath?: number;
  /** Semitones by which the resonances are moved, as if the singer were larger or smaller. */
  readonly tone?: number;
}

/**
 * A synthetic singer whose pitch is known exactly. `pitch` holds one frequency in Hz for every hop
 * of 5 ms; 0 is a rest.
 */
export function sing(
  pitch: Float32Array,
  { breath = 0, tone = 0 }: SingerOptions = {},
): Float32Array {
  const voice = new Float32Array(pitch.length * VOICE_HOP_FRAMES);
  const cycles = countCycles(pitch);
  const lowest = pitch.reduce((low, hz) => (hz > 0 ? Math.min(low, hz) : low), Infinity);
  for (let harmonic = 1; harmonic * lowest < HIGHEST_HARMONIC_HZ; harmonic++) {
    addHarmonic(voice, pitch, cycles, harmonic, 2 ** (tone / 12));
  }
  const level = 0.5 / Math.max(loudest(voice), Number.EPSILON);
  const air = noise(voice.length, breath);
  return voice.map((value, i) => value * level + air[i]);
}

/** How many periods the voice has been through at every frame. */
function countCycles(pitch: Float32Array): Float64Array {
  const cycles = new Float64Array(pitch.length * VOICE_HOP_FRAMES);
  let total = 0;
  for (let i = 0; i < cycles.length; i++) {
    cycles[i] = total;
    const hop = Math.floor(i / VOICE_HOP_FRAMES);
    const [from, to] = pitchAround(pitch, hop);
    total += (from + (to - from) * (i / VOICE_HOP_FRAMES - hop)) / SAMPLE_RATE;
  }
  return cycles;
}

/** The pitch at a hop and at the next. Next to a rest, the note keeps its pitch as it fades. */
function pitchAround(pitch: Float32Array, hop: number): readonly [number, number] {
  const from = pitch[hop];
  const to = pitch[hop + 1] ?? 0;
  return [from || to, to || from];
}

function addHarmonic(
  voice: Float32Array,
  pitch: Float32Array,
  cycles: Float64Array,
  harmonic: number,
  size: number,
): void {
  for (let hop = 0; hop < pitch.length; hop++) {
    const [from, to] = pitchAround(pitch, hop);
    if (from === 0) continue;
    const start = resonate(harmonic * from, size);
    const end = resonate(harmonic * to, size);
    const startGain = pitch[hop] > 0 ? start.gain : 0;
    const endGain = (pitch[hop + 1] ?? 0) > 0 ? end.gain : 0;
    if (startGain === 0 && endGain === 0) continue;
    for (let i = 0; i < VOICE_HOP_FRAMES; i++) {
      const way = i / VOICE_HOP_FRAMES;
      const frame = hop * VOICE_HOP_FRAMES + i;
      const phase = start.phase + (end.phase - start.phase) * way;
      const gain = startGain + (endGain - startGain) * way;
      voice[frame] += gain * Math.cos(2 * Math.PI * harmonic * cycles[frame] + phase);
    }
  }
}

/** What the mouth does to one frequency: louder near a resonance, quieter towards the top. */
function resonate(frequency: number, size: number): { gain: number; phase: number } {
  if (frequency >= HIGHEST_HARMONIC_HZ) return { gain: 0, phase: 0 };
  const angle = (2 * Math.PI * frequency) / SAMPLE_RATE;
  let gain = 50 / frequency;
  let phase = 0;
  for (const [centre, width] of RESONANCES) {
    const radius = Math.exp((-Math.PI * width * size) / SAMPLE_RATE);
    const a = 2 * radius * Math.cos((2 * Math.PI * centre * size) / SAMPLE_RATE);
    const b = -radius * radius;
    const real = 1 - a * Math.cos(angle) - b * Math.cos(2 * angle);
    const imaginary = a * Math.sin(angle) + b * Math.sin(2 * angle);
    gain /= Math.hypot(real, imaginary);
    phase -= Math.atan2(imaginary, real);
  }
  return { gain, phase };
}
