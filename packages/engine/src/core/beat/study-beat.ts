import { createBlock, type AudioBlock, type FrameSource } from "../audio";
import { SAMPLE_RATE } from "../constants";
import type { SongKey } from "../pitch/melody";
import { NoteListener, type HeldNotes } from "./held-notes";
import { findKey } from "./key-profile";
import { OnsetListener } from "./onsets";
import { findFirstBeat, findTempo } from "./tempo";

/** Short enough for other work to come in between, even on a slow phone. */
const STEP_FRAMES = SAMPLE_RATE / 4;
/** The rest is working out what was heard. */
const LISTENING_SHARE = 0.95;

const SURE_OF_TUNING = 0.05;
/** The ring of drums reaches 0.295, so without a key it takes more. */
const SURE_WITHOUT_KEY = 0.3;
/** Nobody hears less than this, and measuring is not much more exact. */
const MIN_CENTS = 10;

/** What there is to know about a beat. */
export interface BeatStudy {
  /** Null when it is not sure. */
  readonly key: SongKey | null;
  /** The best guess, sure or not. It tells which way a beat between two notes is off. */
  readonly likelyKey: SongKey;
  /** Beats a minute, or null when it is not sure that one tempo fits the whole song. */
  readonly tempo: number | null;
  /** How far the beat is from concert pitch. 0 when it is not sure, or when nobody would hear it. */
  readonly tuningCents: number;
  /** Where the first beat falls. 0 without a tempo. */
  readonly firstBeatFrame: number;
  /** How sure it is of each, from 0 to 1. */
  readonly sureness: {
    readonly key: number;
    readonly tempo: number;
    readonly tuning: number;
    readonly firstBeat: number;
  };
}

type BeatPitch = Pick<BeatStudy, "key"> & {
  readonly sureness: Pick<BeatStudy["sureness"], "tuning">;
};

/** Whether the pitch of a beat is clear enough to tune a voice to. */
export function isSureOfTuning({ key, sureness }: BeatPitch): boolean {
  return sureness.tuning > (key ? SURE_OF_TUNING : SURE_WITHOUT_KEY);
}

/** Listens to a whole beat. Yields progress from 0 to 1. */
export function* studyBeat(source: FrameSource): Generator<number, BeatStudy, void> {
  const onsets = new OnsetListener();
  const notes = new NoteListener();
  const block = createBlock(source.channels, STEP_FRAMES);
  for (let position = 0; position < source.frames; position += STEP_FRAMES) {
    const frames = Math.min(STEP_FRAMES, source.frames - position);
    source.read(position, block, frames);
    const sound = mixDown(block, frames);
    onsets.add(sound);
    notes.add(sound);
    yield (LISTENING_SHARE * (position + frames)) / source.frames;
  }
  const harmony = studyNotes(yield* finishing(notes.finish()));
  yield LISTENING_SHARE;
  const rhythm = yield* studyOnsets(onsets.finish());
  yield 1;
  return {
    ...harmony.facts,
    ...rhythm.facts,
    sureness: { ...harmony.sureness, ...rhythm.sureness },
  };
}

function studyNotes(notes: HeldNotes) {
  const found = findKey(notes);
  const key = found.isSure ? found.key : null;
  const sureness = { key: found.sureness, tuning: notes.tuningSureness };
  const cents = Math.round(notes.tuningCents);
  const isOff = isSureOfTuning({ key, sureness }) && Math.abs(cents) >= MIN_CENTS;
  return { facts: { key, likelyKey: found.key, tuningCents: isOff ? cents : 0 }, sureness };
}

function* studyOnsets(onsets: Float32Array) {
  const heard = yield* finishing(findTempo(onsets));
  const sureness = heard ? Math.min(1, heard.strength * heard.fit) : 0;
  if (!heard?.isSure) {
    return {
      facts: { tempo: null, firstBeatFrame: 0 },
      sureness: { tempo: sureness, firstBeat: 0 },
    };
  }
  const firstBeat = yield* finishing(findFirstBeat(onsets, heard.tempo));
  return {
    facts: { tempo: heard.tempo, firstBeatFrame: firstBeat.frame },
    sureness: { tempo: sureness, firstBeat: firstBeat.sureness },
  };
}

/** Takes the same breaks as `steps`, which are too short to be worth any progress. */
function* finishing<Result>(
  steps: Generator<unknown, Result, void>,
): Generator<number, Result, void> {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    yield LISTENING_SHARE;
  }
}

/** Both sides together, as they are heard from a distance. */
function mixDown(block: AudioBlock, frames: number): Float32Array {
  const mix = new Float32Array(frames);
  for (const channel of block) {
    for (let i = 0; i < frames; i++) mix[i] += channel[i] / block.length;
  }
  return mix;
}
