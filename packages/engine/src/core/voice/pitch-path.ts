import { STUDY_STEP_FRAMES, VOICE_HOP_FRAMES } from "./analysis";
import { PITCHES_PER_HOP, type HeardPitches } from "./pitch-listener";

const JUMP_PRICE_PER_OCTAVE = 1;
/** For starting or stopping to sing. */
const CHANGE_PRICE = 0.14;
const SILENCE_SCORE = 0.5;
/** Anything this far below the loudest parts is probably not singing. */
const QUIET_DB = 40;
/** Shorter notes than this are not notes. */
const MIN_NOTE_HOPS = 8;
const HOPS_PER_STEP = STUDY_STEP_FRAMES / VOICE_HOP_FRAMES;

/** Stands in for a pitch in octaves. */
const NOT_SUNG = 0;
/** One choice for "not sung", then the heard pitches. */
const CHOICES = 1 + PITCHES_PER_HOP;

/**
 * Finds the most plausible path through the heard pitches: ones that fit well, with few jumps and few
 * interruptions. Returns Hz for every hop, and 0 where nothing is sung.
 */
export function* findPitch(heard: HeardPitches): Generator<number, Float32Array, void> {
  const { hops, frequencies, scores, levels } = heard;
  const loud = levels.slice().sort()[Math.floor(hops * 0.95)];
  const cameFrom = new Uint8Array(hops * CHOICES);

  /** The best score of any path that ends in each choice, one hop ago and now. */
  let previous = new Float64Array(CHOICES);
  let current = new Float64Array(CHOICES);
  let previousOctaves = new Float64Array(CHOICES);
  let octaves = new Float64Array(CHOICES);
  for (let hop = 0; hop < hops; hop++) {
    const heardHere = hop * PITCHES_PER_HOP;
    octaves.fill(NOT_SUNG);
    current.fill(-Infinity);
    for (let choice = 0; choice < CHOICES; choice++) {
      const isPitch = choice > 0;
      const frequency = isPitch ? frequencies[heardHere + choice - 1] : 0;
      if (isPitch && frequency === 0) break;
      if (isPitch) octaves[choice] = Math.log2(frequency);
      const from = bestStep(previous, previousOctaves, octaves[choice]);
      cameFrom[hop * CHOICES + choice] = from;
      current[choice] =
        previous[from] -
        priceOfStep(previousOctaves[from], octaves[choice]) +
        (isPitch
          ? scores[heardHere + choice - 1]
          : SILENCE_SCORE + Math.max(0, (loud - QUIET_DB - levels[hop]) / 10));
    }
    [previous, current] = [current, previous];
    [previousOctaves, octaves] = [octaves, previousOctaves];
    if ((hop + 1) % HOPS_PER_STEP === 0) yield (hop + 1) / hops;
  }

  const pitch = new Float32Array(hops);
  let choice = previous.indexOf(Math.max(...previous));
  for (let hop = hops - 1; hop >= 0; hop--) {
    if (choice > 0) pitch[hop] = frequencies[hop * PITCHES_PER_HOP + choice - 1];
    choice = cameFrom[hop * CHOICES + choice];
  }
  dropShortNotes(pitch);
  yield 1;
  return pitch;
}

/** The choice it is best to come from to reach a pitch, given in octaves. */
function bestStep(scores: Float64Array, octaves: Float64Array, to: number): number {
  let best = 0;
  let bestScore = -Infinity;
  for (let from = 0; from < CHOICES; from++) {
    const score = scores[from] - priceOfStep(octaves[from], to);
    if (score > bestScore) {
      bestScore = score;
      best = from;
    }
  }
  return best;
}

function priceOfStep(from: number, to: number): number {
  if (from === NOT_SUNG || to === NOT_SUNG) return from === to ? 0 : CHANGE_PRICE;
  return JUMP_PRICE_PER_OCTAVE * Math.abs(to - from);
}

function dropShortNotes(pitch: Float32Array): void {
  for (const [start, end] of sungRuns(pitch)) {
    if (end - start < MIN_NOTE_HOPS) pitch.fill(0, start, end);
  }
}

/** The first hop of every sung stretch, and the hop after its last. */
export function* sungRuns(pitch: Float32Array): Generator<readonly [number, number], void, void> {
  for (let start = 0; start < pitch.length; start++) {
    if (pitch[start] === 0) continue;
    let end = start;
    while (end < pitch.length && pitch[end] > 0) end++;
    yield [start, end];
    start = end;
  }
}
