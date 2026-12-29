import type { FrameSource } from "../audio";
import { quantile, trimSilence } from "../level/room";
import { SILENT_LEVEL_DB, VOICE_HOP_FRAMES, type VoiceAnalysis } from "./analysis";
import { BANDS, RealSpectrum, SPECTRUM_FRAMES, SPECTRUM_WINDOW } from "./real-spectrum";

/** A stretch is just long enough for one spectrum. */
const STRETCH_HOPS = Math.ceil(SPECTRUM_FRAMES / VOICE_HOP_FRAMES);
const HOPS_BETWEEN = 2;
/** Quieter than this is digital silence. */
const EMPTY_DB = SILENT_LEVEL_DB + 10;

/** The room is as quiet as this share of all stretches without a note. */
const ROOM_SHARE = 0.1;
/** Up to this much louder, a stretch still counts as the room. */
const ROOM_RANGE_DB = 6;
const LOUD_SHARE = 0.95;
/** A room that is closer than this to the voice may well be somebody whispering. */
const BELOW_VOICE_DB = 20;
/** The same for takes with hardly a note, where the voice itself may have been missed. */
const BELOW_SPEECH_DB = 30;
const SPEECH_SHARE = 0.1;

const MIN_STRETCHES = 25;
const MIN_ROOM_STRETCHES = 10;
const MAX_ROOM_STRETCHES = 400;
const STRETCHES_PER_STEP = 2;

interface Stretch {
  readonly hop: number;
  readonly level: number;
}

/**
 * What the room sounds like when nobody sings: the mean power in every band of a spectrum. Empty if
 * the take does not tell. Yields progress from 0 to 1.
 */
export function* learnRoomNoise(
  source: FrameSource,
  study: Pick<VoiceAnalysis, "pitch" | "level">,
): Generator<number, Float32Array, void> {
  const stretches = findRoom(study);
  if (stretches.length === 0) return new Float32Array(0);

  const spectrum = new RealSpectrum();
  const samples = new Float32Array(SPECTRUM_FRAMES);
  const windowed = new Float64Array(SPECTRUM_FRAMES);
  const total = new Float64Array(BANDS);
  const count = Math.min(MAX_ROOM_STRETCHES, stretches.length);
  for (let i = 0; i < count; i++) {
    const { hop } = stretches[Math.floor((i * stretches.length) / count)];
    source.read(hop * VOICE_HOP_FRAMES, [samples], SPECTRUM_FRAMES);
    samples.forEach((value, frame) => {
      windowed[frame] = value * SPECTRUM_WINDOW[frame];
    });
    spectrum.analyse(windowed);
    const { real, imaginary } = spectrum;
    for (let band = 0; band < BANDS; band++) total[band] += real[band] ** 2 + imaginary[band] ** 2;
    if ((i + 1) % STRETCHES_PER_STEP === 0) yield (i + 1) / count;
  }
  return Float32Array.from(total, (power) => power / count);
}

/**
 * All stretches in which only the room is heard; none if that cannot be told. If somebody cut the
 * pauses out, breaths and consonants are all that is left between the notes.
 */
function findRoom({ pitch, level }: Pick<VoiceAnalysis, "pitch" | "level">): readonly Stretch[] {
  if (hasCutPauses(pitch, level)) return [];
  const unsung = findUnsung(pitch, level);
  if (unsung.length < MIN_STRETCHES) return [];
  const room = quantile(
    Float32Array.from(unsung, (stretch) => stretch.level),
    ROOM_SHARE,
  );
  const sungShare = pitch.filter((hz) => hz > 0).length / pitch.length;
  const distance = sungShare < SPEECH_SHARE ? BELOW_SPEECH_DB : BELOW_VOICE_DB;
  if (room > quantile(level, LOUD_SHARE) - distance) return [];
  const quiet = unsung.filter((stretch) => stretch.level <= room + ROOM_RANGE_DB);
  return quiet.length < MIN_ROOM_STRETCHES ? [] : quiet;
}

/** Whether the quietest rests are digital silence. Before and after the take, that says nothing. */
function hasCutPauses(pitch: Float32Array, level: Float32Array): boolean {
  const unsung = level.filter((_, hop) => pitch[hop] === 0);
  const rests = trimSilence(unsung, EMPTY_DB);
  return rests.length > 0 && quantile(rests, ROOM_SHARE) <= EMPTY_DB;
}

/** Every stretch without a note, and without digital silence. */
function findUnsung(pitch: Float32Array, level: Float32Array): readonly Stretch[] {
  const stretches: Stretch[] = [];
  for (let hop = 0; hop + STRETCH_HOPS <= pitch.length; hop += HOPS_BETWEEN) {
    const levels = level.subarray(hop, hop + STRETCH_HOPS);
    const isSung = pitch.subarray(hop, hop + STRETCH_HOPS).some((hz) => hz > 0);
    if (isSung || levels.some((db) => db <= EMPTY_DB)) continue;
    const power = levels.reduce((sum, db) => sum + 10 ** (db / 10), 0) / STRETCH_HOPS;
    stretches.push({ hop, level: 10 * Math.log10(power) });
  }
  return stretches;
}
