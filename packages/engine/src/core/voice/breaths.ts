import type { FrameSource } from "../audio";
import { quantile } from "../level/room";
import { SILENT_LEVEL_DB, VOICE_HOP_FRAMES, type VoiceAnalysis } from "./analysis";
import { BandPowers, thirdOctaves } from "./band-powers";

type Study = Pick<VoiceAnalysis, "pitch" | "level">;

/** From one hop up to another. */
interface Stretch {
  readonly from: number;
  readonly to: number;
}

/** Quieter than this is digital silence. */
const EMPTY_DB = SILENT_LEVEL_DB + 10;
const ROOM_SHARE = 0.1;
const LOUD_SHARE = 0.95;
/** A breath is louder than the room by this much, and quieter than the loud notes by that much. */
const ABOVE_ROOM_DB = 6;
const BELOW_LOUD_DB = 28;
/** With fewer notes than this, the voice itself may have been missed. */
const MIN_SUNG_SHARE = 0.1;
const MIN_UNSUNG_HOPS = 20;

/** Noise moves a lot from hop to hop, so everything is averaged over this many to either side. */
const REACH_HOPS = 4;
const MAX_HOLE_HOPS = 4;
/** In a breath, the study may find a pitch for this long. */
const MAX_FALSE_PITCH_HOPS = 40;
const MIN_BREATH_HOPS = 30;
const MIN_WITHOUT_PITCH_HOPS = 18;
/** This many hops of notes lie between two gaps. */
const MIN_NOTE_HOPS = 20;

/** How far to either side of a breath's end the next sound is looked for. */
const NEXT_SOUND_FROM = 3;
const NEXT_SOUND_TO = 9;
const DIP_FROM = 15;
/** The next sound is louder than the breath by this much, and so is the breath than the dip before. */
const CLEAR_STEP_DB = 8;

/** Longer places are looked at in parts, so that none takes long. */
const MAX_PLACE_HOPS = 2_000;

const SPECTRUM_FRAMES = 1_024;
const SPECTRA_PER_STEP = 200;
const BAND_HZ = thirdOctaves(63, 26);
const bandsWithin = (from: number, to: number) =>
  BAND_HZ.flatMap((hz, band) => (hz > from && hz < to ? [band] : []));
const LOW = bandsWithin(120, 550);
const MIDDLE = bandsWithin(700, 4_100);
const HIGH = bandsWithin(4_900, 13_000);
const TONE = bandsWithin(600, 9_000);
/** The s and its relatives are bright. */
const MIN_MIDDLE_OVER_HIGH_DB = 2;
/** The hum of a voice is dark. */
const MAX_LOW_OVER_MIDDLE_DB = 1;
/** The mouth keeps still in a breath, and never does in a whisper. */
const MAX_TONE_MOVEMENT_DB = 2.2;

/**
 * Finds the breaths between the phrases: pairs of hops, from where each begins up to where it is over.
 * When in doubt, it is not a breath. Yields progress from 0 to 1.
 */
export function* findBreaths(
  source: FrameSource,
  study: Study,
): Generator<number, Uint32Array, void> {
  const take = lookAt(study);
  if (!take) return new Uint32Array(0);
  // In a long take, that alone takes a while.
  yield 0;

  const spectra = new Spectra(source);
  const found: Stretch[] = [];
  const places = findPlaces(take);
  const total = places.reduce((sum, { from, to }) => sum + to - from, 0);
  let doneHops = 0;
  for (const place of places) {
    const powers = new Float32Array((place.to - place.from) * BAND_HZ.length);
    for (let hop = place.from; hop < place.to; hop++) {
      powers.set(spectra.at(hop), (hop - place.from) * BAND_HZ.length);
      if (++doneHops % SPECTRA_PER_STEP === 0) yield doneHops / total;
    }
    found.push(...breathsIn(place, powers, take));
  }
  return Uint32Array.from(onlyOnesInTheirGap(found, take).flatMap(({ from, to }) => [from, to]));
}

interface Take extends Study {
  /** The level, averaged over a few hops. */
  readonly loudness: Float32Array;
  readonly loudDb: number;
  /** What a breath is at least and at most. */
  readonly softestDb: number;
  readonly loudestDb: number;
  /** Whether a hop belongs to a note that is held for too long to be a mistake. */
  readonly isNote: Uint8Array;
}

/** Gathers what the rest needs to know, or returns null if the take does not tell. */
function lookAt({ pitch, level }: Study): Take | null {
  const unsung = level.filter((_, hop) => pitch[hop] === 0);
  const rests = unsung.filter((db) => db > EMPTY_DB);
  const isSung = level.length - unsung.length >= MIN_SUNG_SHARE * level.length;
  if (!isSung || unsung.length < MIN_UNSUNG_HOPS || rests.length === 0) return null;

  const loudDb = quantile(level, LOUD_SHARE);
  const isNote = new Uint8Array(pitch.length);
  for (const { from, to } of stretchesOf(pitch.length, (hop) => pitch[hop] > 0)) {
    if (to - from > MAX_FALSE_PITCH_HOPS) isNote.fill(1, from, to);
  }
  return {
    pitch,
    level,
    loudness: average(level.map(toPower)).map(toDb),
    loudDb,
    softestDb: quantile(rests, ROOM_SHARE) + ABOVE_ROOM_DB,
    loudestDb: loudDb - BELOW_LOUD_DB,
    isNote,
  };
}

/** Where a breath could be, going by the level. Only there it is worth looking closer. */
function findPlaces({ loudness, softestDb, loudestDb, isNote }: Take): readonly Stretch[] {
  const isPossible = (hop: number) =>
    isNote[hop] === 0 && loudness[hop] > softestDb && loudness[hop] < loudestDb;
  const isHole = (hop: number) => isNote[hop] === 0 && loudness[hop] < loudestDb;
  const places = longOnes(closeHoles(stretchesOf(loudness.length, isPossible), isHole));
  return places.flatMap(({ from, to }) =>
    Array.from({ length: Math.ceil((to - from) / MAX_PLACE_HOPS) }, (_, i) => ({
      from: from + i * MAX_PLACE_HOPS,
      to: Math.min(to, from + (i + 1) * MAX_PLACE_HOPS),
    })),
  );
}

/** The breaths in one place, with the powers of all bands at each of its hops. */
function breathsIn(place: Stretch, powers: Float32Array, take: Take): readonly Stretch[] {
  const { pitch, loudness, softestDb, loudestDb } = take;
  const hops = place.to - place.from;
  const bandAt = (band: number) =>
    average(Float32Array.from({ length: hops }, (_, i) => powers[i * BAND_HZ.length + band]));
  const bands = BAND_HZ.map((_, band) => bandAt(band));
  const sumOf = (members: readonly number[], i: number) =>
    toDb(members.reduce((sum, band) => sum + bands[band][i], 0));

  const isBreathy = (i: number) => {
    const hop = place.from + i;
    if (loudness[hop] <= softestDb || loudness[hop] >= loudestDb) return false;
    const middle = sumOf(MIDDLE, i);
    return (
      middle - sumOf(HIGH, i) > MIN_MIDDLE_OVER_HIGH_DB &&
      sumOf(LOW, i) - middle < MAX_LOW_OVER_MIDDLE_DB
    );
  };
  return longOnes(closeHoles(stretchesOf(hops, isBreathy), () => true)).flatMap((stretch) => {
    const breath = { from: place.from + stretch.from, to: place.from + stretch.to };
    const withoutPitch = pitch.subarray(breath.from, breath.to).filter((hz) => hz === 0).length;
    const isBreath =
      withoutPitch >= MIN_WITHOUT_PITCH_HOPS &&
      toneMovement(bands, stretch) < MAX_TONE_MOVEMENT_DB &&
      !runsIntoSound(breath, take);
    return isBreath ? [breath] : [];
  });
}

/** How much the tone changes in a stretch, in dB, whatever the level does. */
function toneMovement(bands: readonly Float32Array[], { from, to }: Stretch): number {
  const tone = TONE.map((band) =>
    bands[band].subarray(from + REACH_HOPS, to - REACH_HOPS).map(toDb),
  );
  const hops = tone[0].length;
  const middles = Float32Array.from(
    { length: hops },
    (_, hop) => tone.reduce((sum, band) => sum + band[hop], 0) / tone.length,
  );
  const movements = tone.map((band) => spread(band.map((db, hop) => db - middles[hop])));
  return movements.reduce((sum, movement) => sum + movement, 0) / movements.length;
}

/** Whether a louder sound begins right after a stretch, as after an h. People breathe, then sing. */
function runsIntoSound({ from, to }: Stretch, { loudness, loudDb }: Take): boolean {
  const usual = quantile(loudness.subarray(from, to), 0.5);
  const sound = Math.max(usual + CLEAR_STEP_DB, loudDb - BELOW_LOUD_DB);
  const start = to - NEXT_SOUND_FROM;
  const next = loudness.subarray(start, to + NEXT_SOUND_TO).findIndex((db) => db > sound);
  if (next < 0) return false;
  const dip = loudness.subarray(Math.max(0, to - DIP_FROM), start + next + 1);
  return usual - Math.min(...dip) < CLEAR_STEP_DB;
}

/** People breathe once between two notes. Whoever makes more such sounds is whispering. */
function onlyOnesInTheirGap(
  found: readonly Stretch[],
  { pitch, level, loudestDb }: Take,
): readonly Stretch[] {
  const isApart = (a: Stretch, b: Stretch) => {
    let notes = 0;
    for (let hop = a.to; hop < b.from; hop++) {
      if (pitch[hop] > 0 && level[hop] > loudestDb) notes++;
    }
    return notes >= MIN_NOTE_HOPS;
  };
  return found.filter(
    (one, i) =>
      (i === 0 || isApart(found[i - 1], one)) &&
      (i === found.length - 1 || isApart(one, found[i + 1])),
  );
}

/** The powers of all bands around a hop. */
class Spectra {
  private readonly bands = new BandPowers(BAND_HZ, SPECTRUM_FRAMES);
  private readonly samples = new Float32Array(SPECTRUM_FRAMES);

  constructor(private readonly source: FrameSource) {}

  /** Only valid until the next call. */
  at(hop: number): Float64Array {
    const middle = (hop + 0.5) * VOICE_HOP_FRAMES;
    this.source.read(middle - SPECTRUM_FRAMES / 2, [this.samples], SPECTRUM_FRAMES);
    this.bands.read(this.samples);
    return this.bands.powers;
  }
}

function stretchesOf(hops: number, isIn: (hop: number) => boolean): readonly Stretch[] {
  const stretches: Stretch[] = [];
  let from = -1;
  for (let hop = 0; hop <= hops; hop++) {
    const inside = hop < hops && isIn(hop);
    if (inside && from < 0) from = hop;
    if (inside || from < 0) continue;
    stretches.push({ from, to: hop });
    from = -1;
  }
  return stretches;
}

/** Joins stretches with hardly anything between them. */
function closeHoles(
  stretches: readonly Stretch[],
  isHole: (hop: number) => boolean,
): readonly Stretch[] {
  const joined: Stretch[] = [];
  for (const stretch of stretches) {
    const last = joined.at(-1);
    let end = last?.to ?? 0;
    while (end < stretch.from && isHole(end)) end++;
    if (last && end === stretch.from && stretch.from - last.to <= MAX_HOLE_HOPS) {
      joined[joined.length - 1] = { from: last.from, to: stretch.to };
    } else {
      joined.push(stretch);
    }
  }
  return joined;
}

const longOnes = (stretches: readonly Stretch[]) =>
  stretches.filter(({ from, to }) => to - from >= MIN_BREATH_HOPS);

/** Averages every value with its neighbours. Past the ends, the last ones go on. */
function average(values: Float32Array): Float32Array {
  const last = values.length - 1;
  return values.map((_, i) => {
    let sum = 0;
    for (let k = i - REACH_HOPS; k <= i + REACH_HOPS; k++) {
      sum += values[Math.min(last, Math.max(0, k))];
    }
    return sum / (2 * REACH_HOPS + 1);
  });
}

function spread(values: Float32Array): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

function toPower(db: number): number {
  return 10 ** (db / 10);
}

function toDb(power: number): number {
  return 10 * Math.log10(power + 1e-13);
}
