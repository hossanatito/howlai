import { expect, it } from "vitest";
import { EngineError, toEngineError } from "./errors";

it.each([
  ["QuotaExceededError", "storage-full"],
  ["NoModificationAllowedError", "asset-busy"],
  ["NotFoundError", "asset-missing"],
  ["AbortError", "cancelled"],
  ["SecurityError", "internal"],
])("turns %s into %s", (name, code) => {
  expect(toEngineError(new DOMException("why", name))).toMatchObject({ code, message: "why" });
});

it("leaves an engine error alone", () => {
  const error = new EngineError("too-long");
  expect(toEngineError(error)).toBe(error);
});
