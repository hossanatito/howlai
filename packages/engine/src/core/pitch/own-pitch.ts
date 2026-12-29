import { SAMPLE_RATE } from "../constants";
import { VOICE_HOP_FRAMES } from "../voice/analysis";
import { sungRuns } from "../voice/pitch-path";
import { toNote } from "./melody";
import { smoothed, steadyHops } from "./slow-movement";

const HOPS_PER_SECOND = SAMPLE_RATE / VOICE_HOP_FRAMES;
/** A semitone in parts of 5 cents. */
const PARTS = 20;
/** Only a voice that moves less than this in 100 ms, in semitones, tells where its notes are. */
const STEADY = 0.2;
/** The seconds to either side that count, the closest the most. */
const REACH_SECONDS = 10;
const MIN_HOPS = 0.5 * HOPS_PER_SECOND;
/** What it takes to move by a semitone, against how far the voice is from its notes on average. */
const MOVE_PRICE = 0.2;

/**
 * How far a singer without a beat is from concert pitch at every hop, in semitones, beginning near
 * `start`. Few people stay where they began, so this goes along with them. Yields progress from 0 to
 * 1.
 */
export function* ownPitch(
  pitch: Float32Array,
  start: number,
): Generator<number, Float32Array, void> {
  const seconds = yield* heldPlaces(pitch);
  const offsets: number[] = [];
  let offset = start;
  for (let second = 0; second < seconds.length; second++) {
    offset = offsetNear(offset, placesAround(seconds, second));
    offsets.push(offset);
  }
  return Float32Array.from(pitch, (_, hop) => between(offsets, hop / HOPS_PER_SECOND - 0.5));
}

/** For every second, how many hops were held in each part of a semitone, from a note up. */
function* heldPlaces(pitch: Float32Array): Generator<number, Float64Array[], void> {
  const seconds = Array.from(
    { length: Math.ceil(pitch.length / HOPS_PER_SECOND) },
    () => new Float64Array(PARTS),
  );
  for (const [start, end] of sungRuns(pitch)) {
    const slow = smoothed(Float64Array.from(pitch.subarray(start, end), toNote));
    for (const hop of steadyHops(slow, [0, slow.length], STEADY)) {
      const place = slow[hop] - Math.floor(slow[hop]);
      seconds[Math.floor((start + hop) / HOPS_PER_SECOND)][Math.floor(place * PARTS)]++;
    }
    yield end / pitch.length;
  }
  return seconds;
}

function placesAround(seconds: readonly Float64Array[], middle: number): Float64Array {
  const places = new Float64Array(PARTS);
  const last = Math.min(seconds.length - 1, middle + REACH_SECONDS);
  for (let second = Math.max(0, middle - REACH_SECONDS); second <= last; second++) {
    const weight = 1 - Math.abs(second - middle) / (REACH_SECONDS + 1);
    for (let part = 0; part < PARTS; part++) places[part] += weight * seconds[second][part];
  }
  return places;
}

/** The offset that brings the voice closest to its notes, without going far from the last one. */
function offsetNear(last: number, places: Float64Array): number {
  const hops = places.reduce((sum, count) => sum + count, 0);
  if (hops < MIN_HOPS) return last;
  let best = last;
  let lowest = Infinity;
  for (let candidate = 0; candidate < PARTS; candidate++) {
    const offset = last + shortestWay(candidate / PARTS - last);
    const missed = places.reduce(
      (sum, count, part) => sum + count * Math.abs(shortestWay((part + 0.5) / PARTS - offset)),
      0,
    );
    const price = missed / hops + MOVE_PRICE * Math.abs(offset - last);
    if (price < lowest) [best, lowest] = [offset, price];
  }
  return best;
}

/** The way to the nearest semitone at this distance, from −0.5 to 0.5. */
function shortestWay(semitones: number): number {
  return semitones - Math.round(semitones);
}

/** Reads a list at a place between its values. Before its start and after its end, nothing changes. */
function between(values: readonly number[], place: number): number {
  const inside = Math.min(values.length - 1, Math.max(0, place));
  const before = Math.floor(inside);
  const after = Math.min(values.length - 1, before + 1);
  return values[before] + (values[after] - values[before]) * (inside - before);
}
