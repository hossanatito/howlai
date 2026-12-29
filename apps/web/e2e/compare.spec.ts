import type { Page } from "@playwright/test";
import { noteAt, song, sungNotes, writeWav } from "./audio";
import { framesHeard, heard, tapOutput } from "./output";
import { expect, test, wavUpload } from "./studio";

const RATE = 48_000;
const LABEL = "Hold to hear the original";
const vocalOf = (samples: Float32Array) =>
  wavUpload("Hook.wav", writeWav({ sampleRate: RATE, bitDepth: 24, channels: [samples] }));

test("holding the button plays the original at the same place", async ({ studio, page }) => {
  await tapOutput(page);
  await studio.open();
  const melody = [57, 60, 64, 62, 59, 55, 57, 62, 60, 64, 57, 59, 62, 64, 60, 57];
  const noteSeconds = 0.5;
  await studio.upload("Upload vocal", vocalOf(sungNotes(melody, noteSeconds, RATE)));
  await expect(studio.button(LABEL)).toBeHidden();
  await studio.pickSound("Helium");
  await expect.poll(() => studio.files("voices")).toHaveLength(1);

  await studio.button("Play").click();
  await expect(studio.button("Pause")).toBeVisible();
  await page.waitForTimeout(2_000);
  await studio.button(LABEL).hover();
  await page.mouse.down();
  await expect(studio.button(LABEL)).toHaveAttribute("aria-pressed", "true");
  const heldFrom = await framesHeard(page);
  await page.waitForTimeout(2_500);
  await page.mouse.up();
  await expect(studio.button(LABEL)).toHaveAttribute("aria-pressed", "false");
  const heldTo = await framesHeard(page);
  await page.waitForTimeout(2_000);

  const { samples, sampleRate: rate } = await heard(page);
  const output = Float32Array.from(samples);
  const start = output.findIndex((sample) => Math.abs(sample) > 1e-4);
  const octaves = { held: 0, free: 0 };
  melody.forEach((note, index) => {
    const from = start + index * noteSeconds * rate;
    const to = from + noteSeconds * rate;
    // A change is heard within about 200 ms.
    const settle = 0.3 * rate;
    const isHeld = from > heldFrom + settle && to < heldTo;
    const isFree = to < heldFrom || (from > heldTo + settle && to < output.length);
    if (!isHeld && !isFree) return;
    octaves[isHeld ? "held" : "free"]++;
    const sung = noteAt(output, (from + to) / 2 / rate, rate);
    expect(sung, `note ${index}`).toBeCloseTo(isHeld ? note : note + 12, 0);
  });
  expect(octaves.held).toBeGreaterThanOrEqual(2);
  expect(octaves.free).toBeGreaterThanOrEqual(4);
});

test("holding it while the song is paused plays from there, and stops there", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", vocalOf(song(10, RATE)));
  await studio.pickSound("Telephone");
  const position = studio.slider("Playback position");
  await position.press("ArrowRight");
  const before = await position.getAttribute("aria-valuenow");
  expect(Number(before)).toBeGreaterThan(0);
  await studio.button(LABEL).hover();
  await page.mouse.down();
  await expect(studio.button("Pause")).toBeVisible();
  await page.waitForTimeout(1_200);
  await page.mouse.up();
  await expect(studio.button("Play")).toBeVisible();
  await expect(position).toHaveAttribute("aria-valuenow", before ?? "");
});

/** What the page notices when another tab or app comes to the front. */
async function hide(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "visibilityState");
  });
}

test("the effects come back when the pointer slides off, or the window loses focus or is hidden", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", vocalOf(song(10, RATE)));
  await studio.pickSound("Telephone");
  const button = studio.button(LABEL);
  for (const leave of [
    () => page.mouse.move(5, 5),
    () => page.evaluate(() => window.dispatchEvent(new Event("blur"))),
    () => hide(page),
    // The mouse is always number 1.
    () => button.dispatchEvent("pointercancel", { pointerId: 1 }),
  ]) {
    await button.hover();
    await page.mouse.down();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await leave();
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await page.mouse.up();
    await expect(button).toHaveAttribute("aria-pressed", "false");
  }
});

test("the keyboard switches the original on and off", async ({ studio }) => {
  await studio.upload("Upload vocal", vocalOf(song(4, RATE)));
  await studio.pickSound("Telephone");
  const button = studio.button(LABEL);
  await button.press("Enter");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(studio.button("Play")).toBeVisible();
  await button.press("Space");
  await expect(button).toHaveAttribute("aria-pressed", "false");
});

test("an export after comparing has the effects", async ({ studio }) => {
  await studio.upload("Upload vocal", vocalOf(song(4, RATE)));
  await studio.pickSound("Telephone");
  const { wav: before } = await studio.exportWav();
  await studio.button(LABEL).press("Enter");
  const { wav: after } = await studio.exportWav();
  expect(after).toEqual(before);
  await expect(studio.button(LABEL)).toHaveAttribute("aria-pressed", "false");
});

test("the meter moves with the music and rests after it", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocalOf(song(10, RATE)));
  const bar = page.getByTestId("output-meter").locator("div").first();
  const width = async () => (await bar.boundingBox())?.width ?? 0;
  expect(await width()).toBe(0);
  await studio.button("Play").click();
  await expect.poll(width).toBeGreaterThan(50);
  const widths = new Set<number>();
  for (let i = 0; i < 10; i++) {
    widths.add(await width());
    await page.waitForTimeout(60);
  }
  expect(widths.size).toBeGreaterThan(5);
  await studio.button("Pause").click();
  await expect.poll(width, { timeout: 4_000 }).toBe(0);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 640 } });

  test("the effects come back when the finger slides off", async ({ studio, page }) => {
    await studio.upload("Upload vocal", vocalOf(song(10, RATE)));
    await studio.pickSound("Telephone");
    const button = studio.button(LABEL);
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    if (!box) throw new Error("The button is not there.");
    expect(box.width).toBe(320);
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const fingers = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
      fingers.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });

    await touch("touchStart", { x, y });
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await touch("touchMove", { x: x + 8, y: y + 4 });
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await touch("touchMove", { x, y: y + 80 });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await touch("touchEnd");
    await touch("touchStart", { x, y });
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await touch("touchEnd");
    await expect(button).toHaveAttribute("aria-pressed", "false");
  });

  test("a second finger does not leave the song playing", async ({ studio, page }) => {
    await studio.upload("Upload vocal", vocalOf(song(10, RATE)));
    await studio.pickSound("Telephone");
    const position = studio.slider("Playback position");
    await position.press("ArrowRight");
    const before = (await position.getAttribute("aria-valuenow")) ?? "";
    const button = studio.button(LABEL);
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    if (!box) throw new Error("The button is not there.");
    const first = { x: box.x + 60, y: box.y + box.height / 2, id: 1 };
    const second = { ...first, x: first.x + 150, id: 2 };
    const fingers = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", touchPoints: (typeof first)[]) =>
      fingers.send("Input.dispatchTouchEvent", { type, touchPoints });

    await touch("touchStart", [first]);
    await expect(studio.button("Pause")).toBeVisible();
    await touch("touchStart", [first, second]);
    // Only the second finger goes up.
    await touch("touchMove", [first]);
    await page.waitForTimeout(300);
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await touch("touchEnd", []);
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await expect(studio.button("Play")).toBeVisible();
    await expect(position).toHaveAttribute("aria-valuenow", before);
  });
});
