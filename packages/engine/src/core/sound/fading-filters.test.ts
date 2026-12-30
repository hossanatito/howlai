import { expect, it } from "vitest";
import { noise } from "../../testing";
import { FadingFilters } from "./fading-filters";
import { designFilter } from "./filter";

const dull = [designFilter({ shape: "highCut", hz: 2_000 })];
const bright = [
  designFilter({ shape: "bell", hz: 3_000, db: 6 }),
  designFilter({ shape: "lowCut", hz: 200 }),
];
const FRAMES = 6_000;
const input = [noise(FRAMES, 0.5, 1), noise(FRAMES, 0.5, 2)];
/** What changes, and at which frame. The third comes while the second is still fading in. */
const changes = [
  { at: 1_000, filters: bright },
  { at: 1_200, filters: dull },
  { at: 4_000, filters: [] },
];

function filterOneByOne() {
  const filters = new FadingFilters(2);
  filters.change(dull);
  filters.reset();
  const output = input.map(() => new Float32Array(FRAMES));
  for (let i = 0; i < FRAMES; i++) {
    for (const { at, filters: next } of changes) if (at === i) filters.change(next);
    filters.advance();
    for (let c = 0; c < 2; c++) output[c][i] = filters.next(c, input[c][i]);
  }
  return output;
}

it.each([1, 7, 512, 2_400])("filters %i samples at once as it filters one", (blockFrames) => {
  const filters = new FadingFilters(2);
  filters.change(dull);
  filters.reset();
  const output = input.map((channel) => channel.slice());
  let from = 0;
  while (from < FRAMES) {
    for (const { at, filters: next } of changes) if (at === from) filters.change(next);
    const nextChange = changes.find(({ at }) => at > from)?.at ?? FRAMES;
    const to = Math.min(from + blockFrames, nextChange);
    filters.process(
      output.map((channel) => channel.subarray(from, to)),
      to - from,
    );
    from = to;
  }
  expect(output).toEqual(filterOneByOne());
});

it("leaves audio alone without a filter", () => {
  const block = [input[0].slice()];
  new FadingFilters(1).process(block, FRAMES);
  expect(block[0]).toEqual(input[0]);
});
