import { expect, it } from "vitest";
import { freeBytes } from "./free-bytes";

it("is what the browser allows, less what is used", async () => {
  const estimate = () => Promise.resolve({ quota: 1_000, usage: 300 });
  expect(await freeBytes({ estimate } as StorageManager)).toBe(700);
});

it("does not stand in the way where the browser cannot tell, as in Safari 16", async () => {
  expect(await freeBytes({} as StorageManager)).toBe(Infinity);
});
