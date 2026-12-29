import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createBlock } from "../core/audio";
import { SAMPLE_RATE } from "../core/constants";
import { effects } from "../core/effects";
import { chooseLevels } from "../core/level/levels";
import { chooseNotes, toNote } from "../core/pitch/melody";
import { createRenderer, type RendererOptions } from "../core/renderer";
import { createResampler } from "../core/resampler";
import { NO_VOICE } from "../core/voice/analysis";
import { studyVoice } from "../core/voice/study";
import { drain } from "./drain";
import { loudnessOf } from "./loudness-of";
import { noise } from "./signals";
import { arraySource } from "./sources";
import { use } from "./test-modules";
import { truePeakDb } from "./true-peak";

/**
 * Recordings of real singers are large and not ours to keep here, so this only runs when
 * `VOCALS_DIR` names a folder of 16-bit WAV files. VocalSet has good ones: Wilkins, Seetharaman,
 * Wahl and Pardo, CC BY 4.0, doi 10.5281/zenodo.1442513.
 */
const folder = process.env.VOCALS_DIR ?? "";
const clips = folder ? readdirSync(folder).filter((name) => name.endsWith(".wav")) : [];

/** A note counts as held when it lasts this long to either side. */
const HELD_HOPS = 4;

const hardTune = [use("pitch", { speedMs: 0 })];

describe.skipIf(clips.length === 0)("tuning real singing", () => {
  it.each(clips)("%s", { timeout: 60_000 }, async (name) => {
    const vocal = arraySource(readVocal(path.join(folder, name)));
    const voice = drain(studyVoice(vocal));
    expect(countJumps(voice.pitch), "octave errors").toBe(0);

    const audio = await render({ vocal, voice, modules: hardTune });
    const tuned = drain(studyVoice(arraySource(...audio))).pitch;
    const errors = heldErrors(tuned, chooseNotes(voice.pitch, null));
    expect(errors.length).toBeGreaterThan(100);
    const inTune = errors.filter((cents) => cents < 10).length / errors.length;
    expect(inTune, "share of held notes in tune").toBeGreaterThan(0.95);
  });
});

describe.skipIf(clips.length === 0)("levelling real singing", () => {
  it.each(clips)("%s", { timeout: 60_000 }, async (name) => {
    const take = readVocal(path.join(folder, name));
    const vocal = arraySource(take);
    const voice = drain(studyVoice(vocal));
    const beat = [noise(take.length, 0.5, 1), noise(take.length, 0.5, 2)];
    const levels = chooseLevels({ loudness: loudnessOf([take]) }, { loudness: loudnessOf(beat) });

    const original = await render({ vocal, levels });
    const tuned = await render({ vocal, levels, voice, modules: hardTune });
    const mix = await render({ vocal, levels, beat: arraySource(...beat) });
    expect(Math.abs(loudnessOf(tuned) - loudnessOf(original))).toBeLessThan(1);
    for (const channel of [...original, ...tuned, mix[0]]) {
      expect(truePeakDb(channel)).toBeLessThan(-1);
    }
    // Some clips are so quiet that even the most boost there is does not get them there.
    if (levels.vocalDb === 24) return;
    // High notes that stick out get limited, which leaves such a take a little quieter.
    expect(loudnessOf(original)).toBeGreaterThan(-17);
    expect(loudnessOf(original)).toBeLessThan(-15.9);
    // In long pauses there is only the beat, at -18.
    expect(loudnessOf(mix)).toBeGreaterThan(-17);
    expect(loudnessOf(mix)).toBeLessThan(-12);
  });
});

/** Neighbouring hops more than 700 cents apart. Nobody sings that. */
function countJumps(pitch: Float32Array): number {
  return pitch.reduce((jumps, hz, hop) => {
    const last = pitch[hop - 1] ?? 0;
    return hz > 0 && last > 0 && Math.abs(toNote(hz) - toNote(last)) > 7 ? jumps + 1 : jumps;
  }, 0);
}

async function render(options: Partial<RendererOptions>): Promise<Float32Array[]> {
  const renderer = await createRenderer({
    vocal: null,
    voice: NO_VOICE,
    beat: null,
    mix: { vocalOffsetFrames: 0, beatGainDb: 0, beatMuted: false, duckDb: 0, vocalTrimDb: 0 },
    modules: [],
    registry: effects,
    mode: "mix",
    levels: null,
    vocalPeaks: null,
    ...options,
  });
  const output = createBlock(renderer.channels, renderer.totalFrames);
  renderer.render(output, renderer.totalFrames);
  return output;
}

/** How far held notes are from where they belong, in cents. */
function heldErrors(pitch: Float32Array, notes: Uint8Array): number[] {
  const errors: number[] = [];
  notes.forEach((note, hop) => {
    const nearby = Array.from({ length: 2 * HELD_HOPS + 1 }, (_, i) => hop + i - HELD_HOPS);
    const isHeld = nearby.every((at) => notes[at] === note && pitch[at] > 0);
    if (note > 0 && isHeld) errors.push(100 * Math.abs(toNote(pitch[hop]) - note));
  });
  return errors;
}

/** Reads a 16-bit WAV file as one channel at the engine's rate. */
function readVocal(file: string): Float32Array {
  const bytes = readFileSync(file);
  const channels = bytes.readUInt16LE(22);
  const fromRate = bytes.readUInt32LE(24);
  if (bytes.readUInt16LE(34) !== 16) throw new Error(`${file} is not a 16-bit WAV file`);
  const start = bytes.indexOf("data", 12, "latin1") + 8;
  const input = Float32Array.from(
    { length: Math.floor((bytes.length - start) / (2 * channels)) },
    (_, frame) => bytes.readInt16LE(start + frame * 2 * channels) / 2 ** 15,
  );
  const resampler = createResampler({ fromRate, toRate: SAMPLE_RATE, channels: 1 });
  const parts = [resampler.process([input], input.length), resampler.flush()];
  return Float32Array.from(parts.flatMap(([channel]) => [...channel]));
}
