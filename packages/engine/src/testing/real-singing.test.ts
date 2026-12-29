import { describe, expect, it } from "vitest";
import { chooseLevels, MAX_BOOST_DB } from "../core/level/levels";
import { PeakBuilder } from "../core/peaks";
import { chooseNotes, toNote } from "../core/pitch/melody";
import { VOICE_HOP_FRAMES } from "../core/voice/analysis";
import { studyVoice } from "../core/voice/study";
import { drain } from "./drain";
import { loudnessOf } from "./loudness-of";
import { isSong, readRealVocal, realVocals } from "./real-vocals";
import { renderSong } from "./render-song";
import { noise } from "./signals";
import { arraySource } from "./sources";
import { use } from "./test-modules";
import { truePeakDb } from "./true-peak";

/** A note counts as held when it lasts this long to either side. */
const HELD_HOPS = 4;

const hardTune = [use("pitch", { speedMs: 0 })];

describe.skipIf(realVocals.length === 0)("tuning real singing", () => {
  it.each(realVocals)("%s", { timeout: 60_000 }, async (name) => {
    const vocal = arraySource(readRealVocal(name));
    const voice = drain(studyVoice(vocal));
    expect(countJumps(voice.pitch), "octave errors").toBe(0);

    const audio = await renderSong({ vocal, voice, modules: hardTune });
    const tuned = drain(studyVoice(arraySource(...audio))).pitch;
    const errors = heldErrors(tuned, chooseNotes(voice.pitch, null));
    expect(errors.length).toBeGreaterThan(100);
    const inTune = errors.filter((cents) => cents < 10).length / errors.length;
    expect(inTune, "share of held notes in tune").toBeGreaterThan(0.95);
  });
});

describe.skipIf(realVocals.length === 0)("gating real singing", () => {
  it.each(realVocals)("%s", { timeout: 60_000 }, async (name) => {
    const take = readRealVocal(name);
    const vocal = arraySource(take);
    const voice = drain(studyVoice(vocal));
    // As deep as any preset goes.
    const [gated] = await renderSong({ vocal, voice, modules: [use("gate", { depthDb: 18 })] });
    const energyAt = (sound: Float32Array, hop: number) =>
      sound
        .subarray(hop * VOICE_HOP_FRAMES, (hop + 1) * VOICE_HOP_FRAMES)
        .reduce((sum, sample) => sum + sample ** 2, 0);
    const losses = heldHops(voice.pitch, chooseNotes(voice.pitch, null)).map(
      (hop) => 10 * Math.log10(energyAt(take, hop) / energyAt(gated, hop)),
    );
    expect(losses.length).toBeGreaterThan(100);
    expect(Math.max(...losses)).toBeLessThan(0.5);
  });
});

describe.skipIf(realVocals.length === 0)("levelling real singing", () => {
  it.each(realVocals)("%s", { timeout: 60_000 }, async (name) => {
    const take = readRealVocal(name);
    const vocal = arraySource(take);
    const voice = drain(studyVoice(vocal));
    const beat = [noise(take.length, 0.5, 1), noise(take.length, 0.5, 2)];
    const levels = chooseLevels({ loudness: loudnessOf([take]) }, { loudness: loudnessOf(beat) });

    const original = await renderSong({ vocal, levels });
    const tuned = await renderSong({ vocal, levels, voice, modules: hardTune });
    const both = { vocal, vocalPeaks: peaksOf(take), beat: arraySource(...beat), levels };
    const mix = await renderSong(both);
    const ducked = await renderSong({ ...both, mix: { duckDb: 3 } });
    expect(Math.abs(loudnessOf(tuned) - loudnessOf(original))).toBeLessThan(1);
    for (const channel of [...original, ...tuned, mix[0], ducked[0]]) {
      expect(truePeakDb(channel)).toBeLessThan(-1);
    }
    // Some clips are so quiet that even the most boost there is does not get them there.
    if (levels.vocalDb === MAX_BOOST_DB) return;
    // High notes that stick out get limited, which leaves such a take a little quieter.
    expect(loudnessOf(original)).toBeGreaterThan(-17);
    expect(loudnessOf(original)).toBeLessThan(-15.9);
    // In long pauses there is only the beat, at -18. Under a whisper it is softer still.
    for (const song of [mix, ducked]) {
      expect(loudnessOf(song)).toBeGreaterThan(isSong(name) ? -16 : -18);
      expect(loudnessOf(song)).toBeLessThan(-12);
    }
  });
});

/** Neighbouring hops more than 700 cents apart. Nobody sings that. */
function countJumps(pitch: Float32Array): number {
  return pitch.reduce((jumps, hz, hop) => {
    const last = pitch[hop - 1] ?? 0;
    return hz > 0 && last > 0 && Math.abs(toNote(hz) - toNote(last)) > 7 ? jumps + 1 : jumps;
  }, 0);
}

/** How far held notes are from where they belong, in cents. */
function heldErrors(pitch: Float32Array, notes: Uint8Array): number[] {
  return heldHops(pitch, notes).map((hop) => 100 * Math.abs(toNote(pitch[hop]) - notes[hop]));
}

/** The hops in the middle of a note, well away from where it begins and ends. */
function heldHops(pitch: Float32Array, notes: Uint8Array): number[] {
  return [...notes.keys()].filter((hop) => {
    const nearby = Array.from({ length: 2 * HELD_HOPS + 1 }, (_, i) => hop + i - HELD_HOPS);
    return notes[hop] > 0 && nearby.every((at) => notes[at] === notes[hop] && pitch[at] > 0);
  });
}

function peaksOf(take: Float32Array): Float32Array {
  const builder = new PeakBuilder();
  builder.add([take], take.length);
  return builder.finish();
}
