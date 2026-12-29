import { expect, it } from "vitest";
import { drain } from "../../testing";
import { toHz } from "./melody";
import { ownPitch } from "./own-pitch";

const HOPS_PER_SECOND = 200;
const SCALE = [60, 62, 64, 65, 67, 65, 64, 62];

/** A melody of notes of 0.6 s with short breaths, moved by some semitones at every moment. */
const sing = (seconds: number, movedBy: (seconds: number) => number) =>
  Float32Array.from({ length: seconds * HOPS_PER_SECOND }, (_, hop) => {
    const note = SCALE[Math.floor(hop / 130) % SCALE.length];
    return hop % 130 < 120 ? toHz(note + movedBy(hop / HOPS_PER_SECOND)) : 0;
  });

function mostOff(heard: Float32Array, expected: (seconds: number) => number): number {
  return heard.reduce(
    (most, semitones, hop) =>
      Math.max(most, 100 * Math.abs(semitones - expected(hop / HOPS_PER_SECOND))),
    0,
  );
}

it("hears that somebody sings 30 cents low", () => {
  const heard = drain(
    ownPitch(
      sing(30, () => -0.3),
      0,
    ),
  );
  expect(heard).toHaveLength(6_000);
  expect(mostOff(heard, () => -0.3)).toBeLessThanOrEqual(5);
});

it("starts from where the key of the singer was found", () => {
  // Half-way between two notes, both names are right.
  expect(
    mostOff(
      drain(
        ownPitch(
          sing(20, () => 0.5),
          0.5,
        ),
      ),
      () => 0.5,
    ),
  ).toBeLessThanOrEqual(5);
  expect(
    mostOff(
      drain(
        ownPitch(
          sing(20, () => 0.5),
          -0.5,
        ),
      ),
      () => -0.5,
    ),
  ).toBeLessThanOrEqual(5);
});

it("follows a singer who sinks by 150 cents in a minute", () => {
  const sinking = (seconds: number) => (-1.5 * seconds) / 60;
  const heard = drain(ownPitch(sing(60, sinking), 0));
  // Where the song begins and ends, there is only one side to go by.
  const inside = heard.subarray(10 * HOPS_PER_SECOND, 50 * HOPS_PER_SECOND);
  expect(mostOff(inside, (seconds) => sinking(seconds + 10))).toBeLessThan(10);
  expect(mostOff(heard, sinking)).toBeLessThan(15);
});

it("is not fooled by a vibrato of 60 cents", () => {
  const vibrato = (seconds: number) => 0.6 * Math.sin(2 * Math.PI * 5.5 * seconds);
  expect(mostOff(drain(ownPitch(sing(20, vibrato), 0)), () => 0)).toBeLessThanOrEqual(5);
});

it("stays where it was while nobody sings", () => {
  const song = new Float32Array(60 * HOPS_PER_SECOND);
  song.set(sing(15, () => -0.3));
  const heard = drain(ownPitch(song, 0));
  expect(mostOff(heard, () => -0.3)).toBeLessThanOrEqual(5);
  expect(drain(ownPitch(new Float32Array(400), 0.2)).every((s) => Math.abs(s - 0.2) < 1e-6)).toBe(
    true,
  );
  expect(drain(ownPitch(new Float32Array(0), 0))).toHaveLength(0);
});
