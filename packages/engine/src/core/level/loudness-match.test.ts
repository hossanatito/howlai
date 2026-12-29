import { describe, expect, it } from "vitest";
import { sine } from "../../testing/signals";
import { toGain } from "../decibels";
import { LoudnessMatch } from "./loudness-match";

const SECOND = 48_000;
/** One second at the loudness of a levelled voice. */
const voice = sine(997, SECOND, toGain(-16));
const inDb = (gain: number) => 20 * Math.log10(gain);
const louder = (db: number, signal = voice) => signal.map((value) => value * toGain(db));

/** Plays a second, in blocks as long as those of the renderer. */
function play(match: LoudnessMatch, before: Float32Array, after: Float32Array) {
  for (let from = 0; from < before.length; from += 480) match.add([before], [after], from, 480);
}

describe("LoudnessMatch", () => {
  it("changes nothing at first", () => {
    expect(new LoudnessMatch().gain).toBe(1);
  });

  it.each([
    [6, 4.5, 6],
    // The belief that nothing changed is louder than this voice, so it weighs a little more.
    [-6, -6, -3.5],
  ])("finds that a voice came back %d dB louder", (db, least, most) => {
    const match = new LoudnessMatch();
    for (let second = 0; second < 20; second++) play(match, voice, louder(db));
    expect(inDb(match.gain)).toBeGreaterThan(least);
    expect(inDb(match.gain)).toBeLessThan(most);
  });

  it("counts a voice on two speakers like one in the middle", () => {
    const match = new LoudnessMatch();
    for (let from = 0; from < SECOND; from += 480) match.add([voice], [voice, voice], from, 480);
    expect(match.gain).toBeCloseTo(1, 6);
  });

  it("does not follow single words", () => {
    const match = new LoudnessMatch();
    const gains: number[] = [];
    for (let second = 0; second < 30; second++) {
      play(match, voice, louder(second % 2 === 0 ? 3 : -3));
      if (second >= 10) gains.push(inDb(match.gain));
    }
    expect(Math.max(...gains) - Math.min(...gains)).toBeLessThan(1);
  });

  it("ignores pauses", () => {
    const match = new LoudnessMatch();
    play(match, voice, louder(6));
    const { gain } = match;
    // A room rings on after the voice, and there is a hiss before it.
    play(match, louder(-60), louder(-20));
    play(match, louder(-20), louder(-60));
    expect(match.gain).toBe(gain);
  });

  it("finds a singer who gets much softer again after a while", () => {
    const match = new LoudnessMatch();
    play(match, voice, voice);
    const soft = louder(-20);
    for (let second = 0; second < 60; second++) play(match, soft, louder(6, soft));
    expect(inDb(match.gain)).toBeGreaterThan(0.1);
  });

  it("stays within 12 dB when an effect silences the voice, or makes it scream", () => {
    const silenced = new LoudnessMatch();
    const screaming = new LoudnessMatch();
    for (let second = 0; second < 300; second++) {
      play(silenced, voice, new Float32Array(SECOND));
      play(screaming, voice, louder(60));
    }
    expect(inDb(silenced.gain)).toBeCloseTo(-12, 6);
    expect(inDb(screaming.gain)).toBeCloseTo(12, 6);
  }, 30_000);

  it("starts over from what it knows when settings change", () => {
    const [settled, restarted] = [new LoudnessMatch(), new LoudnessMatch()];
    for (const match of [settled, restarted]) {
      for (let second = 0; second < 60; second++) play(match, voice, louder(6));
    }
    restarted.settingsChanged();
    expect(restarted.gain).toBe(settled.gain);
    for (const match of [settled, restarted]) {
      for (let second = 0; second < 5; second++) play(match, voice, voice);
    }
    expect(inDb(restarted.gain)).toBeLessThan(inDb(settled.gain) - 1);
  });
});
