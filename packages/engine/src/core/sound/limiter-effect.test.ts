import { expect, it } from "vitest";
import { describeModuleContract, runEffect, sine, truePeakDb } from "../../testing";
import { LIMITER_LATENCY_FRAMES } from "../level/limiter";
import { limiterEffect } from "./limiter-effect";

describeModuleContract(limiterEffect, [{ ceilingDb: -18 }, { ceilingDb: 0 }]);

it.each([-12, -6, 0])("holds a loud tone at a ceiling of %i dB", async (ceilingDb) => {
  // The tone comes to its end, as cutting it off would add a peak of its own.
  const input = new Float32Array(48_000 + LIMITER_LATENCY_FRAMES);
  input.set(sine(997, 48_000, 2));
  const [output] = await runEffect(limiterEffect, { ceilingDb }, [input]);
  const below = ceilingDb - truePeakDb(output);
  expect(below).toBeGreaterThan(0);
  expect(below).toBeLessThan(0.6);
});

it("leaves what is below the ceiling as it is", async () => {
  const input = sine(440, 9_600, 0.2);
  const [output] = await runEffect(limiterEffect, { ceilingDb: -12 }, [input]);
  expect(output.subarray(LIMITER_LATENCY_FRAMES)).toEqual(
    input.subarray(0, -LIMITER_LATENCY_FRAMES),
  );
});
