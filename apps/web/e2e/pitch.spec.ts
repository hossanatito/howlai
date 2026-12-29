import type { Page } from "@playwright/test";
import { beat, noteAt, song, sungNotes, swingOf, writeWav } from "./audio";
import { framesHeard, heard, tapOutput } from "./output";
import { expect, test, wavUpload, type Studio } from "./studio";

const RATE = 48_000;
const NOTE_SECONDS = 0.8;
const C_MAJOR = [60, 62, 64, 65, 67, 69, 71, 72, 71, 69, 67, 65, 64, 62, 60];

const vocalOf = (samples: Float32Array) =>
  wavUpload("Hook.wav", writeWav({ sampleRate: RATE, bitDepth: 24, channels: [samples] }));
const scale = (missedBy: Readonly<Record<number, number>> = {}) =>
  vocalOf(
    sungNotes(
      C_MAJOR.map((note, index) => note + (missedBy[index] ?? 0)),
      NOTE_SECONDS,
      RATE,
    ),
  );
/** The third note a little flat, the sixth a little sharp, the eleventh far too low. */
const MISSED = { 2: -0.45, 5: 0.45, 10: -0.7 };

const spots = (page: Page) =>
  page.getByRole("list", { name: "Start here:" }).getByRole("button", { name: /^(Play|Stop)/ });
const verdict = (page: Page) =>
  page.getByRole("region", { name: "Your pitch", exact: true }).getByRole("status");

async function seePitch(studio: Studio): Promise<void> {
  await studio.button("See your pitch").click();
  await expect(studio.page.getByRole("heading", { name: "Your pitch" })).toBeFocused();
}

test("the notes that were off are listed, the first to work on first", async ({ studio, page }) => {
  await studio.upload("Upload vocal", scale(MISSED));
  await seePitch(studio);
  await studio.menu("Key").selectOption("C");
  await studio.menu("Scale").selectOption("Major");
  await expect(verdict(page)).toHaveText("3 notes to work on.");
  await expect(page.getByText("Compared with the notes of C major")).toBeVisible();
  await expect(spots(page)).toHaveText(["0:01A little flat", "0:04A little sharp", "0:08Flat"]);
});

test("a spot plays the untouched voice, and then the sound is back", async ({ studio, page }) => {
  await tapOutput(page);
  await studio.open();
  await studio.upload("Upload vocal", scale(MISSED));
  await studio.pickSound("Helium");
  await expect.poll(() => studio.files("voices")).toHaveLength(1);
  await seePitch(studio);
  const spot = page.getByRole("button", { name: "Play 0:08, flat" });
  await spot.click();
  const stop = page.getByRole("button", { name: "Stop 0:08, flat" });
  await expect(stop).toBeVisible();
  // It ends by itself, back at its start.
  await expect(spot).toBeVisible();
  await expect(spot).toBeFocused();
  await expect(studio.button("Play")).toBeVisible();
  await expect(page.getByText("0:06", { exact: true })).toBeVisible();
  const framesOfSpot = await framesHeard(page);

  await studio.button("Play").click();
  await expect(studio.button("Pause")).toBeVisible();
  await page.waitForTimeout(3_500);
  const { samples, sampleRate } = await heard(page);
  const output = Float32Array.from(samples);
  const firstSound = (from: number) =>
    from + output.subarray(from).findIndex((sample) => Math.abs(sample) > 1e-3);
  // Both begin two seconds before the missed note, which lasts for 0.8 seconds.
  const [inSpot, inSong] = [0, framesOfSpot].map((from) =>
    noteAt(output, firstSound(from) / sampleRate + 2.4, sampleRate),
  );
  expect(inSpot).toBeCloseTo(C_MAJOR[10] + MISSED[10], 0);
  expect(inSong - inSpot).toBeGreaterThan(11);
  expect(inSong - inSpot).toBeLessThan(13);
});

test("with a beat, the beat decides what is flat", async ({ studio, page }) => {
  const allLow = Object.fromEntries(C_MAJOR.map((_, index) => [index, -0.35]));
  await studio.upload("Upload vocal", scale(allLow));
  await seePitch(studio);
  await expect(page.getByText("Your own pitch counts here")).toBeVisible();
  await expect(verdict(page)).toHaveText("Right on the notes. Nothing to fix.");

  const inC = beat(24, { root: 36, scale: "major", tempo: 100 }, RATE);
  await studio.addBeat(vocalOf(inC));
  await expect(page.getByText("Your own pitch counts here")).toBeHidden();
  await expect(verdict(page)).toHaveText(`${C_MAJOR.length} notes to work on.`);
  await expect(spots(page)).toHaveCount(5);
});

test("from the notes to a new take, and back to see whether it got better", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", scale(MISSED));
  await seePitch(studio);
  await studio.menu("Key").selectOption("C");
  await studio.menu("Scale").selectOption("Major");
  await expect(verdict(page)).toHaveText("3 notes to work on.");

  await studio.button("Record again").click();
  await studio.button("Start recording").click();
  await expect(page.getByRole("timer")).toHaveText("0:03", { timeout: 15_000 });
  await studio.stop();
  await seePitch(studio);
  await expect(verdict(page)).toHaveText(
    "Right on the notes. Nothing to fix. Your last take had 3.",
  );
  // Compared with other notes, the two counts have nothing to do with each other.
  await studio.menu("Key").selectOption("G");
  await expect(page.getByText("Compared with the notes of G major")).toBeVisible();
  await expect(verdict(page)).toHaveText("Right on the notes. Nothing to fix.");
});

test("another key changes which notes were off", async ({ studio, page }) => {
  // Between E flat and E: closer to E, but only C minor has the E flat.
  await studio.upload("Upload vocal", scale({ 2: -0.45 }));
  await seePitch(studio);
  await studio.menu("Key").selectOption("C");
  await studio.menu("Scale").selectOption("Major");
  await expect(spots(page)).toHaveText(["0:01A little flat"]);
  await studio.menu("Scale").selectOption("Minor");
  await expect(page.getByText("Compared with the notes of C minor")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play 0:01, sharp" })).toBeVisible();
});

test("a take without held notes says so", async ({ studio, page }) => {
  let seed = 1;
  const noise = Float32Array.from({ length: 3 * RATE }, () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return 0.5 * (seed / 2_147_483_647 - 0.5);
  });
  await studio.upload("Upload vocal", vocalOf(noise));
  await seePitch(studio);
  await expect(verdict(page)).toHaveText("There are no held notes in this take.");
  await expect(spots(page)).toHaveCount(0);
  await expect(studio.button("Record again")).toBeEnabled();
});

test("works with the keyboard on a small phone", async ({ studio, page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await studio.upload("Upload vocal", scale(MISSED));
  await studio.button("See your pitch").press("Enter");
  await expect(page.getByRole("heading", { name: "Your pitch" })).toBeFocused();
  await expect(spots(page)).toHaveCount(3);
  for (const button of await page.locator("button:visible").all()) {
    const name = await button.textContent();
    expect((await button.boundingBox())?.height, name ?? "").toBeGreaterThanOrEqual(44);
  }

  const position = studio.slider("Playback position");
  await position.press("ArrowRight");
  await expect(page.getByText("0:05", { exact: true })).toBeVisible();
  await position.press("End");
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await overflow()).toBe(0);

  await spots(page).first().press("Enter");
  await expect(studio.button("Pause")).toBeVisible();
  await spots(page).first().press("Enter");
  await expect(studio.button("Play")).toBeVisible();
  await studio.button("Close your pitch").press("Enter");
  await expect(studio.button("See your pitch")).toBeFocused();
});

test("vibrato that is kept is heard in the file", async ({ studio }) => {
  const cents = 50;
  const held = sungNotes([69, 71], 2, RATE, { cents, hertz: 5.5 });
  expect(Math.abs(swingOf(held, [0.5, 1.5], RATE) - cents)).toBeLessThan(5);
  await studio.upload("Upload vocal", vocalOf(held));
  await studio.pickSound("Trap Snap");
  const swing = async () => {
    const { wav } = await studio.exportWav();
    return swingOf(wav.channels[0], [0.5, 1.5], RATE);
  };
  expect(await swing()).toBeLessThan(10);
  const keep = (await studio.unfold("Pitch")).getByRole("slider", { name: "Keep vibrato" });
  await keep.press("End");
  await expect(keep).toHaveAttribute("aria-valuetext", "100%");
  expect(Math.abs((await swing()) - cents)).toBeLessThan(10);
});

test("a project from before sounds the same", async ({ studio, page }) => {
  await studio.upload("Upload vocal", scale(MISSED));
  await studio.pickSound("Trap Snap");
  const speed = (await studio.unfold("Pitch")).getByRole("slider", { name: "Speed" });
  await speed.press("ArrowRight");
  await seePitch(studio);
  await expect(verdict(page)).toHaveText(/to work on/);
  await expect.poll(async () => (await studio.stored()).vocal?.offNotes).toBeDefined();
  const { wav: before } = await studio.exportWav();

  const { id, edits } = await studio.stored();
  // What a sound does by itself is not stored, so this is how such a project looks as well.
  expect(JSON.stringify(edits["trap-snap"])).not.toContain("keepVibrato");
  await page.goto("/projects");
  await studio.forget(id, ["lastOffNotes", "vocal.offNotes"]);
  await page.goto(`/studio?project=${id}`);
  await expect(studio.sound("Trap Snap")).toBeChecked();
  await expect(studio.sound("Trap Snap")).toHaveAccessibleDescription("Changed");
  const { wav: after } = await studio.exportWav();
  expect(writeWav(after).equals(writeWav(before))).toBe(true);
});

test("the clock follows when the place is changed", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocalOf(song(12, RATE)));
  await studio.slider("Playback position").press("End");
  await expect(page.getByText("0:12", { exact: true })).toBeVisible();
});
