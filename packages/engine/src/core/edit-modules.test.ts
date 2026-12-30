import { describe, expect, it } from "vitest";
import { use } from "../testing/test-modules";
import {
  sameSound,
  withEffect,
  withEffectMoved,
  withoutEffect,
  withParam,
  withSwitch,
  type Modules,
} from "./edit-modules";

const chain: Modules = [use("cleanup", { amount: 9 }), use("eq"), use("delay"), use("reverb")];
const typesOf = (modules: Modules) => modules.map(({ type }) => type);

describe("withParam", () => {
  it("changes one value and nothing else", () => {
    const changed = withParam(chain, "cleanup", "amount", 12);
    expect(changed[0]).toEqual(use("cleanup", { amount: 12 }));
    expect(changed.slice(1)).toEqual(chain.slice(1));
    expect(chain[0].params.amount).toBe(9);
  });

  it("keeps a voice effect that was not there switched off", () => {
    const [, gate] = withParam(chain, "gate", "depthDb", 6);
    expect(gate).toEqual(use("gate", { depthDb: 6 }, true));
  });

  it("ignores sound effects that are not there", () => {
    expect(withParam(chain, "lo-fi", "noise", 1)).toBe(chain);
  });
});

describe("withSwitch", () => {
  it("switches an effect off and on", () => {
    const off = withSwitch(chain, "eq", false);
    expect(off[1]).toEqual(use("eq", {}, true));
    expect(withSwitch(off, "eq", true)).toEqual(chain);
  });

  it("puts in a missing voice effect at its place", () => {
    expect(typesOf(withSwitch([use("eq")], "pitch", true))).toEqual(["pitch", "eq"]);
    const voice = [use("cleanup"), use("pitch"), use("eq")];
    const more = withSwitch(voice, "gate", true);
    expect(typesOf(more)).toEqual(["cleanup", "gate", "pitch", "eq"]);
    expect(more[1]).toEqual(use("gate"));
    expect(typesOf(withSwitch([], "cleanup", true))).toEqual(["cleanup"]);
  });
});

describe("a voice effect that is newer than the sound", () => {
  it("does not count as a change while it is off", () => {
    expect(sameSound(withSwitch(withSwitch(chain, "breaths", true), "breaths", false), chain)).toBe(
      true,
    );
    expect(sameSound(withSwitch(chain, "breaths", true), chain)).toBe(false);
  });
});

describe("adding and removing", () => {
  it("adds an effect once, at the end", () => {
    const more = withEffect(chain, "limiter");
    expect(more).toEqual([...chain, use("limiter")]);
    expect(withEffect(more, "eq")).toBe(more);
  });

  it("adds nothing that is not a sound effect", () => {
    expect(withEffect(chain, "pitch")).toBe(chain);
    expect(withEffect(chain, "nonsense")).toBe(chain);
  });

  it("removes an effect", () => {
    expect(typesOf(withoutEffect(chain, "delay"))).toEqual(["cleanup", "eq", "reverb"]);
    expect(withoutEffect(chain, "limiter")).toBe(chain);
  });
});

describe("withEffectMoved", () => {
  it("moves an effect by one place", () => {
    const earlier = withEffectMoved(chain, "reverb", -1);
    expect(typesOf(earlier)).toEqual(["cleanup", "eq", "reverb", "delay"]);
    expect(withEffectMoved(earlier, "reverb", 1)).toEqual(chain);
  });

  it("does not move it before the voice effects or past the end", () => {
    expect(withEffectMoved(chain, "eq", -1)).toBe(chain);
    expect(withEffectMoved(chain, "reverb", 1)).toBe(chain);
    expect(withEffectMoved(chain, "cleanup", 1)).toBe(chain);
  });
});

describe("sameSound", () => {
  it("knows when a change was undone", () => {
    expect(sameSound(withSwitch(withSwitch(chain, "gate", true), "gate", false), chain)).toBe(true);
    expect(sameSound(withParam(chain, "eq", "bell1Db", 0), chain)).toBe(true);
    expect(sameSound(withoutEffect(withEffect(chain, "limiter"), "limiter"), chain)).toBe(true);
  });

  it("does not call a sound changed that was stored before an effect got a new value", () => {
    const [before, now] = [{ speedMs: 0 }, { speedMs: 0, keepVibrato: 0 }];
    expect(sameSound([use("pitch", before)], [use("pitch", now)])).toBe(true);
  });

  it("notices every kind of change", () => {
    for (const changed of [
      withParam(chain, "eq", "bell1Db", 1),
      withParam(chain, "gate", "depthDb", 6),
      withSwitch(chain, "eq", false),
      withSwitch(chain, "gate", true),
      withEffect(chain, "limiter"),
      withoutEffect(chain, "eq"),
      withEffectMoved(chain, "eq", 1),
    ]) {
      expect(sameSound(changed, chain)).toBe(false);
      expect(sameSound(chain, changed)).toBe(false);
    }
  });
});
