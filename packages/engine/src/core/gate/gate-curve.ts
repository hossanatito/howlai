import { toGain } from "../decibels";
import { quantile, trimSilence } from "../level/room";
import { SILENT_LEVEL_DB, type VoiceAnalysis } from "../voice/analysis";

export interface GateSettings {
  /** How much louder than the room a sound without a note has to be, to be let through. */
  readonly sensitivityDb: number;
  /** How far everything else goes down. */
  readonly depthDb: number;
}

/** The gate opens this many hops before a sound and closes this many after it. */
const HOPS_BEFORE = 6;
const HOPS_AFTER = 30;
/** How much of the way it closes with every hop. */
const CLOSING = 0.05;

/** The room is what a take is above for all but this share of the time in which no note is sung. */
const ROOM_SHARE = 0.1;
const LOUD_SHARE = 0.95;
/** With less than this to learn from, nobody knows what the room sounds like. */
const MIN_REST_HOPS = 100;
/** Quieter than this is digital silence. */
const EMPTY_DB = SILENT_LEVEL_DB + 10;
/** Words are never closer than this to the loudest parts, or the gate would take them for the room. */
const WORDS_BELOW_LOUD_DB = 20;

/**
 * The gain of a gate for every hop of a take. It is worked out up front, so the gate can open before a
 * word begins. The take is only compared with itself, so its own level does not matter.
 */
export function gateCurve(voice: VoiceAnalysis, settings: GateSettings): Float32Array {
  const { pitch, level } = voice;
  const line = quietestWord(voice, settings.sensitivityDb);
  const gains = new Float32Array(level.length);
  let openness = 0;
  let lastSound = -Infinity;
  for (let hop = -HOPS_BEFORE; hop < level.length; hop++) {
    const ahead = hop + HOPS_BEFORE;
    if (pitch[ahead] > 0 || level[ahead] > line) lastSound = ahead;
    const isOpen = hop - lastSound <= HOPS_AFTER;
    openness = isOpen ? Math.min(1, openness + 1 / HOPS_BEFORE) : openness * (1 - CLOSING);
    if (hop >= 0) gains[hop] = toGain(-settings.depthDb * (1 - openness));
  }
  return gains;
}

/**
 * The level above which a sound counts, even if no note was found in it. Digital silence before and
 * after a take says nothing about the room. Between the words it does: somebody cut the pauses out, so
 * whatever is left is there on purpose.
 */
function quietestWord({ pitch, level }: VoiceAnalysis, sensitivityDb: number): number {
  const unsung = level.filter((_, hop) => pitch[hop] === 0);
  const rests = trimSilence(unsung, EMPTY_DB);
  if (rests.length < MIN_REST_HOPS) return -Infinity;
  const room = quantile(rests, ROOM_SHARE);
  return Math.min(room + sensitivityDb, quantile(level, LOUD_SHARE) - WORDS_BELOW_LOUD_DB);
}
