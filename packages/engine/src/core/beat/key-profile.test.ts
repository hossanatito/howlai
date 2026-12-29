import { describe, expect, it } from "vitest";
import { BEAT_STYLES, drain, madeBeat, type BeatStyle, type MadeBeatOptions } from "../../testing";
import { ALL_KEYS, hasSameNotes } from "../pitch/melody";
import { NoteListener } from "./held-notes";
import { findKey } from "./key-profile";

function heard(
  style: BeatStyle,
  seconds: number,
  options: Pick<MadeBeatOptions, "key" | "drumsOnly">,
) {
  const listener = new NoteListener();
  listener.add(madeBeat(style, seconds, { tempo: 104, ...options })[0]);
  return findKey(drain(listener.finish()));
}

/** Studies a beat in every key, and returns those where it is sure. */
function sureKeys(style: BeatStyle, seconds: number) {
  return ALL_KEYS.flatMap((key) => {
    const found = heard(style, seconds, { key });
    return found.isSure ? [{ made: key, found: found.key }] : [];
  });
}

describe("the key of a beat", () => {
  it.each(["amapiano", "trap", "worship", "pop"] as const)(
    "is heard in %s, and never wrong when sure",
    { timeout: 60_000 },
    (style) => {
      const sure = sureKeys(style, 12);
      expect(sure.length).toBeGreaterThanOrEqual(0.9 * ALL_KEYS.length);
      expect(sure.filter(({ made, found }) => !hasSameNotes(made, found))).toEqual([]);
    },
  );

  // Mostly bass and drums, which say little about major and minor. So it is often not sure.
  it("is never wrong when sure, in afrobeats", { timeout: 60_000 }, () => {
    const sure = sureKeys("afrobeats", 40);
    expect(sure.filter(({ made, found }) => !hasSameNotes(made, found))).toEqual([]);
  });

  it.each(BEAT_STYLES)("is not sure in the drums of %s", (style) => {
    expect(heard(style, 12, { key: { root: 9, scale: "minor" }, drumsOnly: true }).isSure).toBe(
      false,
    );
  });
});
