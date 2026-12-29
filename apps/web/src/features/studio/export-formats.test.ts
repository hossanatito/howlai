import { describe, expect, it } from "vitest";
import { FIRST_FORMATS, readFormats, usualFormat } from "./export-formats";

describe("the format of an export", () => {
  it("is the one used last, for songs and for vocals apart", () => {
    const last = { mix: "wav", vocal: "m4a" } as const;
    expect(usualFormat("mix", last, ["mp3", "m4a", "wav"])).toBe("wav");
    expect(usualFormat("vocal", last, ["mp3", "m4a", "wav"])).toBe("m4a");
  });

  it("is the first choice again where the browser cannot make the last one", () => {
    const last = { mix: "m4a", vocal: "m4a" } as const;
    expect(usualFormat("mix", last, ["mp3", "wav"])).toBe("mp3");
    expect(usualFormat("vocal", last, ["mp3", "wav"])).toBe("wav");
  });

  it.each([null, "", "nonsense", "[]", "null", '{"mix":"flac","vocal":3}'])(
    "is the first choice if what was stored is no use (%s)",
    (stored) => {
      expect(readFormats(stored)).toEqual(FIRST_FORMATS);
    },
  );

  it("survives being stored", () => {
    expect(readFormats('{"mix":"wav","vocal":"mp3"}')).toEqual({ mix: "wav", vocal: "mp3" });
    expect(readFormats('{"mix":"wav"}')).toEqual({ mix: "wav", vocal: "wav" });
  });
});
