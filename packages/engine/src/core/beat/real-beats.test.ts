import { describe, expect, it } from "vitest";
import { arraySource, drain, readRealBeat, realBeats, type RealBeat } from "../../testing";
import { SAMPLE_RATE } from "../constants";
import { hasSameNotes } from "../pitch/melody";
import { studyBeat, type BeatStudy } from "./study-beat";

type Heard = RealBeat & { readonly study: BeatStudy };

function listenTo(group: RealBeat["group"]): Heard[] {
  return realBeats
    .filter((beat) => beat.group === group)
    .map((beat) => ({
      ...beat,
      study: drain(studyBeat(arraySource(...readRealBeat(beat.name)))),
    }));
}

/** How often it is sure of the key, and how often its notes and its name are right then. */
function keyResults(beats: readonly Heard[]) {
  const pairs = beats.flatMap(({ key, study }) => (key ? [{ key, heard: study.key }] : []));
  const sure = pairs.flatMap(({ key, heard }) => (heard ? [{ key, heard }] : []));
  return {
    sure: shareOf(pairs, ({ heard }) => heard !== null),
    notes: shareOf(sure, ({ key, heard }) => hasSameNotes(key, heard)),
    name: shareOf(sure, ({ key, heard }) => key.root === heard.root && key.scale === heard.scale),
  };
}

/** The same for the tempo. Half and double count as right, as people do not agree on those either. */
function tempoResults(beats: readonly Heard[]) {
  const pairs = beats.flatMap(({ tempo, study }) => (tempo ? [{ tempo, heard: study.tempo }] : []));
  const sure = pairs.flatMap(({ tempo, heard }) => (heard ? [{ tempo, heard }] : []));
  return {
    sure: shareOf(pairs, ({ heard }) => heard !== null),
    right: shareOf(sure, ({ tempo, heard }) =>
      [0.5, 1, 2].some((times) => Math.abs(heard / (times * tempo) - 1) < 0.01),
    ),
  };
}

function shareOf<Item>(items: readonly Item[], isCounted: (item: Item) => boolean): number {
  return items.filter(isCounted).length / items.length;
}

describe.skipIf(realBeats.length === 0)("real beats", { timeout: 1_200_000 }, () => {
  it("is right where it is sure, for whole songs", () => {
    const songs = listenTo("song");
    const [key, tempo] = [keyResults(songs), tempoResults(songs)];
    console.info("songs", key, tempo);
    expect(key.sure).toBeGreaterThanOrEqual(0.55);
    expect(key.notes).toBeGreaterThanOrEqual(0.88);
    expect(key.name).toBeGreaterThanOrEqual(0.8);
    expect(tempo.sure).toBeGreaterThanOrEqual(0.9);
    expect(tempo.right).toBeGreaterThanOrEqual(0.94);
  });

  it("is right about loops most of the time", () => {
    const loops = listenTo("loop");
    const [key, tempo] = [keyResults(loops), tempoResults(loops)];
    console.info("loops", key, tempo);
    expect(key.notes).toBeGreaterThanOrEqual(0.72);
    expect(tempo.right).toBeGreaterThanOrEqual(0.85);
  });

  it("is hardly ever sure of a key in drums", () => {
    const sure = listenTo("drums").filter(({ study }) => study.key !== null);
    expect(sure.length).toBeLessThanOrEqual(2);
  });

  it("never tunes a voice to drums", () => {
    const tuned = listenTo("drums").filter(({ study }) => study.tuningCents !== 0);
    expect(tuned.map(({ name }) => name)).toEqual([]);
  });

  it("studies ten minutes in 20 seconds", () => {
    const sound = new Float32Array(600 * SAMPLE_RATE);
    let filled = 0;
    for (const { name } of realBeats.filter(({ group }) => group === "song")) {
      if (filled === sound.length) break;
      const next = readRealBeat(name)[0].subarray(0, sound.length - filled);
      sound.set(next, filled);
      filled += next.length;
    }
    const start = performance.now();
    drain(studyBeat(arraySource(sound)));
    const seconds = (performance.now() - start) / 1_000;
    console.info("ten minutes in", seconds);
    expect(seconds).toBeLessThan(20);
  });
});
