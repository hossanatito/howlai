import { describe, expect, it } from "vitest";
import { BEAT_STYLES, madeBeat, type BeatStyle } from "../../testing";
import { KEY_NAMES, type SongKey } from "../pitch/melody";
import { NoteListener } from "./held-notes";
import { findKey, hasSameNotes } from "./key-profile";

const SECONDS = 12;

function heard(style: BeatStyle, key: SongKey, drumsOnly = false) {
  const listener = new NoteListener();
  listener.add(madeBeat(style, SECONDS, { key, tempo: 104, drumsOnly })[0]);
  return findKey(listener.finish());
}

const keys = KEY_NAMES.flatMap((_, root) =>
  (["major", "minor"] as const).map((scale) => ({ root, scale })),
);

describe("the key of a beat", () => {
  // The pattern for Afrobeats is mostly bass and drums, which says less about major and minor.
  it.each<[BeatStyle, number]>([
    ["afrobeats", 0.4],
    ["amapiano", 0.9],
    ["trap", 0.9],
    ["worship", 0.9],
    ["pop", 0.9],
  ])("is right in %s wherever it is sure, which is often", { timeout: 60_000 }, (style, often) => {
    const found = keys.map((expected) => ({ expected, ...heard(style, expected) }));
    const sure = found.filter(({ isSure }) => isSure);
    expect(sure.length).toBeGreaterThanOrEqual(often * keys.length);
    expect(sure.filter((one) => !hasSameNotes(one.key, one.expected))).toEqual([]);
  });

  it.each(BEAT_STYLES)("is not sure in the drums of %s", (style) => {
    expect(heard(style, { root: 9, scale: "minor" }, true).isSure).toBe(false);
  });
});

it.each<[string, SongKey, string, SongKey, boolean]>([
  ["C major", { root: 0, scale: "major" }, "A minor", { root: 9, scale: "minor" }, true],
  ["C major", { root: 0, scale: "major" }, "C minor", { root: 0, scale: "minor" }, false],
  ["F♯ major", { root: 6, scale: "major" }, "E♭ minor", { root: 3, scale: "minor" }, true],
])("knows whether %s has the notes of %3$s", (_, a, _name, b, isSame) => {
  expect(hasSameNotes(a, b)).toBe(isSame);
});
