import { describe, expect, it } from "vitest";
import { chooseLevels, MAX_BOOST_DB } from "../core/level/levels";
import { PeakBuilder } from "../core/peaks";
import { harmonyNotes } from "../core/pitch/harmony";
import { chooseNotes, KEY_NAMES, SCALES, toNote, type SongKey } from "../core/pitch/melody";
import { robotNote } from "../core/pitch/robot";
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
/** 0.2 s, about as short as a loss can be and still be heard. */
const HEARD_HOPS = 40;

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
    expect(shareBelow(10, errors), "share of held notes in tune").toBeGreaterThan(0.95);
  });
});

describe.skipIf(realVocals.length === 0)("harmonies to real songs", () => {
  it.each(realVocals.filter(isSong))("%s", { timeout: 60_000 }, async (name) => {
    const vocal = arraySource(readRealVocal(name));
    const voice = drain(studyVoice(vocal));
    const key = likelyKey(chooseNotes(voice.pitch, null));
    // Any slower, and the harmony keeps the slides and the vibrato of the singer, as it should.
    const atOnce = { root: KEY_NAMES[key.root], scale: key.scale, speedMs: 0 };
    for (const interval of ["third above", "sixth below"] as const) {
      const harmony = use("pitch", { ...atOnce, harmony1: interval, harmony1Side: -100 });
      const [left, right] = await renderSong({ vocal, voice, modules: [harmony] });
      // The singer is in the middle, so only the harmony is left.
      const alone = left.map((sample, i) => sample - right[i]);
      const sung = drain(studyVoice(arraySource(alone))).pitch;
      const errors = heldErrors(sung, harmonyNotes(chooseNotes(voice.pitch, key), interval, key));
      expect(errors.length).toBeGreaterThan(100);
      expect(shareBelow(50, errors), `share of the ${interval} on its note`).toBeGreaterThan(0.95);
    }
  });
});

describe.skipIf(realVocals.length === 0)("turning real singers into robots", () => {
  it.each(realVocals)("%s", { timeout: 60_000 }, async (name) => {
    const vocal = arraySource(readRealVocal(name));
    const voice = drain(studyVoice(vocal));
    const audio = await renderSong({ vocal, voice, modules: [use("pitch", { robot: true })] });
    const spoken = drain(studyVoice(arraySource(...audio))).pitch;
    const note = robotNote(voice.pitch, "key", null);
    const errors = heldErrors(
      spoken,
      Uint8Array.from(voice.pitch, (hz) => (hz > 0 ? note : 0)),
    );
    expect(errors.length).toBeGreaterThan(100);
    expect(shareBelow(10, errors), "share of the time on its note").toBeGreaterThan(0.95);
  });
});

describe.skipIf(realVocals.length === 0)("cleaning up real singing", () => {
  it.each(realVocals)("%s", { timeout: 60_000 }, async (name) => {
    const take = readRealVocal(name);
    const vocal = arraySource(take);
    const voice = drain(studyVoice(vocal));
    // As much as there is.
    const modules = [use("cleanup", { amount: 18 })];
    const [clean] = await renderSong({ vocal, voice, modules });
    const held = new Set(heldHops(voice.pitch, chooseNotes(voice.pitch, null)));
    const losses = [...held]
      .filter((hop) =>
        Array.from({ length: HEARD_HOPS }, (_, i) => hop + i).every((at) => held.has(at)),
      )
      .map(
        (hop) =>
          10 * Math.log10(energyAt(take, hop, HEARD_HOPS) / energyAt(clean, hop, HEARD_HOPS)),
      );
    expect(losses.length).toBeGreaterThan(20);
    expect(Math.max(...losses)).toBeLessThan(0.5);
  });
});

describe.skipIf(realVocals.length === 0)("gating real singing", () => {
  it.each(realVocals)("%s", { timeout: 60_000 }, async (name) => {
    const take = readRealVocal(name);
    const vocal = arraySource(take);
    const voice = drain(studyVoice(vocal));
    // As deep as any preset goes.
    const [gated] = await renderSong({ vocal, voice, modules: [use("gate", { depthDb: 18 })] });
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

function shareBelow(limit: number, errors: readonly number[]): number {
  return errors.filter((cents) => cents < limit).length / errors.length;
}

function energyAt(sound: Float32Array, hop: number, hops = 1): number {
  return sound
    .subarray(hop * VOICE_HOP_FRAMES, (hop + hops) * VOICE_HOP_FRAMES)
    .reduce((sum, sample) => sum + sample ** 2, 0);
}

/** The key that has room for most of what is sung, and that the singer comes home to most. */
function likelyKey(notes: Uint8Array): SongKey {
  const sung = new Float64Array(12);
  for (const note of notes) if (note > 0) sung[note % 12]++;
  const keys = (["major", "minor"] as const).flatMap((scale) =>
    KEY_NAMES.map((_, root) => ({ root, scale })),
  );
  const fit = ({ root, scale }: SongKey) =>
    SCALES[scale].reduce((sum, semitones) => sum + sung[(root + semitones) % 12], 0.3 * sung[root]);
  return keys.reduce((best, key) => (fit(key) > fit(best) ? key : best));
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
