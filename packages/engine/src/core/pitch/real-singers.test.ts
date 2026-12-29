import { beforeAll, describe, expect, it } from "vitest";
import { arraySource, drain, isSong, readRealVocal, realVocals } from "../../testing";
import { VOICE_HOP_FRAMES } from "../voice/analysis";
import { studyVoice } from "../voice/study";
import { ownPitch } from "./own-pitch";
import { studySinging, type PitchReference, type Singing, type SungNote } from "./singing";
import { findSungKey } from "./sung-key";

/** A note counts as clean when the voice is this close to it, in cents. */
const CLEAN_CENTS = 10;
const HALF_SECOND = 24_000;
/** More from one singer would only tell the same again. */
const NOTES_PER_CLIP = 4;

interface Take {
  readonly name: string;
  readonly pitch: Float32Array;
  readonly reference: PitchReference;
  readonly singing: Singing;
}

const startOf = ({ startFrame }: SungNote) => startFrame / VOICE_HOP_FRAMES;
const endOf = ({ endFrame }: SungNote) => endFrame / VOICE_HOP_FRAMES;

function studyClip(name: string): Take {
  const { pitch } = drain(studyVoice(arraySource(readRealVocal(name))));
  const sung = drain(findSungKey(pitch));
  const reference = { key: sung?.key ?? null, cents: sung?.cents ?? 0, isOwn: true };
  return { name, pitch, reference, singing: drain(studySinging(pitch, reference)) };
}

/** Long notes that were sung well. */
function cleanNotes({ singing: { line, notes } }: Take): SungNote[] {
  return notes
    .filter((note) => {
      const sung = line.slice(startOf(note), endOf(note));
      const above = sung.reduce((sum, value) => sum + value - note.note, 0) / sung.length;
      const isLong = note.endFrame - note.startFrame >= HALF_SECOND;
      return !note.miss && isLong && Math.abs(100 * above) <= CLEAN_CENTS;
    })
    .slice(0, NOTES_PER_CLIP);
}

/** The share of clean notes that are found once they are moved by 40 cents. */
function shareFound(takes: readonly Take[], isPitchKnown: boolean): number {
  let [found, all] = [0, 0];
  for (const take of takes) {
    const { pitch, reference } = take;
    // As if a beat were in tune with the singer.
    const own = isPitchKnown ? drain(ownPitch(pitch, reference.cents / 100)) : null;
    const sung = own ? pitch.map((hz, hop) => hz * 2 ** (-own[hop] / 12)) : pitch;
    const known = own ? { ...reference, cents: 0, isOwn: false } : reference;
    for (const note of cleanNotes(take)) {
      for (const cents of [40, -40]) {
        const isMoved = (hop: number) => hop >= startOf(note) && hop < endOf(note);
        const moved = sung.map((hz, hop) => (isMoved(hop) ? hz * 2 ** (cents / 1_200) : hz));
        const { notes } = drain(studySinging(moved, known));
        const isFound = notes.some(
          ({ startFrame, endFrame, miss }) =>
            startFrame < note.endFrame &&
            endFrame > note.startFrame &&
            Math.sign(miss?.cents ?? 0) === Math.sign(cents),
        );
        if (isFound) found++;
        all++;
      }
    }
  }
  return found / all;
}

describe.skipIf(realVocals.length === 0)("notes of real singers", { timeout: 600_000 }, () => {
  let takes: Take[] = [];
  beforeAll(() => {
    takes = realVocals.map(studyClip);
  }, 600_000);

  it("are seldom marked, as these singers are trained", () => {
    const count = (isCounted: (take: Take) => boolean) => {
      const notes = takes.filter(isCounted).flatMap(({ singing }) => singing.notes);
      const [missed, long] = [
        notes.filter(({ miss }) => miss),
        notes.filter(({ startFrame, endFrame }) => endFrame - startFrame >= HALF_SECOND * 0.6),
      ];
      return { missed: missed.length, notes: long.length, share: missed.length / long.length };
    };
    const isLively = ({ name }: Take) => /vibrato|forte/.test(name);
    console.info(
      "plain",
      count((take) => !isLively(take)),
      "lively",
      count(isLively),
    );
    expect(count(() => true).share).toBeLessThan(0.15);
  });

  it("are found when they are moved by 40 cents", () => {
    const withKey = takes.filter(({ reference }) => reference.key);
    const [known, own] = [shareFound(withKey, true), shareFound(withKey, false)];
    console.info("found with a known pitch", known, "with the singer's own", own);
    expect(known).toBeGreaterThanOrEqual(0.85);
    expect(own).toBeGreaterThanOrEqual(0.65);
  });

  it("are held in every song and scale", () => {
    const without = takes.filter(({ name, singing }) => {
      const isMelody = isSong(name) || name.includes("scales");
      return isMelody && !singing.hasHeldNotes;
    });
    expect(without.map(({ name }) => name)).toEqual([]);
  });
});
