import type { Page } from "@playwright/test";
import { likeness, song, writeWav } from "./audio";
import { expect, test, wavUpload } from "./studio";

const RATE = 48_000;
const vocalOf = (seconds: number) =>
  wavUpload(
    "Hook.wav",
    writeWav({ sampleRate: RATE, bitDepth: 24, channels: [song(seconds, RATE)] }),
  );

test("without a vocal there is nothing to choose, and with one the packs appear", async ({
  studio,
  page,
}) => {
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Studio");
  await studio.upload("Upload vocal", vocalOf(2));
  await expect(page.getByRole("tab")).toHaveText(["Clean vocal", "Tuned", "Fun voices"]);
  await expect(studio.sound("Original")).toBeChecked();
  await expect(studio.sound("Natural")).toHaveAccessibleDescription("Clean and warm");
});

test("a card is heard at once and keeps the place", async ({ studio }) => {
  await studio.upload("Upload vocal", vocalOf(20));
  const { wav: original } = await studio.exportWav();
  const position = studio.slider("Playback position");
  const seconds = async () => Number(await position.getAttribute("aria-valuenow"));
  await studio.button("Play").click();
  await expect.poll(seconds).toBeGreaterThanOrEqual(2);
  await studio.pickSound("Telephone");
  const before = await seconds();
  await expect.poll(seconds, { timeout: 2_500 }).toBeGreaterThan(before);
  expect(await seconds()).toBeLessThan(before + 4);
  const { wav: telephone } = await studio.exportWav();
  expect(likeness(original.channels[0], telephone.channels[0])).toBeLessThan(0.99);
});

test("the pack of the chosen sound is open after a reload, scrolled to it", async ({
  studio,
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await studio.upload("Upload vocal", vocalOf(2));
  await studio.pickSound("Octave Twins");
  await studio.pack("Tuned").click();
  await expect(studio.sound("Octave Twins")).toBeHidden();
  await expect(studio.pack("Fun voices")).toHaveAccessibleName(
    "Fun voices has the sound that is on",
  );
  await expect.poll(async () => (await studio.stored()).presetId).toBe("octave-twins");
  await page.reload();
  await expect(studio.sound("Octave Twins")).toBeChecked();
  await studio.sound("Octave Twins").scrollIntoViewIfNeeded();
  await expect(studio.sound("Octave Twins")).toBeInViewport({ ratio: 1 });
  await expect(studio.sound("Original")).not.toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBe(0);
});

test("the last card of a full pack can be reached on a small phone", async ({ studio, page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await studio.upload("Upload vocal", vocalOf(2));
  await studio.pack("Tuned").click();
  const last = studio.sound("Pop Gloss");
  /** Whether all of it can be seen without moving the row. */
  const isInRow = async () => {
    const { x, width } = (await last.boundingBox()) ?? { x: Infinity, width: 0 };
    return x >= 0 && x + width <= 360;
  };
  await expect.poll(isInRow).toBe(false);
  await studio.sound("Original").focus();
  // From the first card backwards comes the last.
  await page.keyboard.press("ArrowLeft");
  await expect(last).toBeChecked();
  await expect.poll(isInRow).toBe(true);

  await studio.sound("Original").click();
  await expect.poll(isInRow).toBe(false);
  const { x, y } = (await studio.sound("Afro Glide").boundingBox()) ?? { x: 0, y: 0 };
  await page.mouse.move(x + 20, y + 20);
  await page.mouse.wheel(5_000, 0);
  await expect.poll(isInRow).toBe(true);
  await last.click();
  await expect.poll(async () => (await studio.stored()).presetId).toBe("pop-gloss");
  await page.reload();
  await expect(last).toBeChecked();
  await expect.poll(isInRow).toBe(true);
});

test("cards can be reached and chosen with the keyboard", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocalOf(2));
  await studio.pack("Clean vocal").focus();
  await page.keyboard.press("ArrowRight");
  await expect(studio.pack("Tuned")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(studio.sound("Original")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(studio.sound("Afro Glide")).toBeFocused();
  await expect(studio.sound("Afro Glide")).toBeChecked();
  await page.keyboard.press("Shift+Tab");
  // The sound uses the key of the song, so its menu lies between the packs and the cards.
  await expect(studio.menu("Key")).toBeFocused();
});

test("a vocal that cannot be studied says what is off, and can be tried again", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", vocalOf(2));
  await expect.poll(() => studio.files("voices")).toHaveLength(1);
  await hideAudio(page);
  await page.reload();
  await expect(
    page.getByText("We couldn’t study this vocal, so tuning, cleanup and voices are off."),
  ).toBeVisible();

  await studio.button("Try again").press("Enter");
  await expect(studio.button("Try again")).toBeEnabled();
  await expect(studio.button("Try again")).toBeFocused();

  await bringAudioBack(page);
  await studio.button("Try again").press("Enter");
  await expect(page.getByText("Your voice is ready.")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Your voice" })).toBeFocused();
});

/** Puts everything that is known about the vocal out of the app's reach. */
async function hideAudio(page: Page): Promise<void> {
  await page.goto("/projects");
  await page.evaluate(async () => {
    const storage = await navigator.storage.getDirectory();
    await storage.removeEntry("voices", { recursive: true });
    await moveAll(await storage.getDirectoryHandle("audio"), "hidden");

    async function moveAll(from: FileSystemDirectoryHandle, name: string) {
      const to = await storage.getDirectoryHandle(name, { create: true });
      for await (const [file, handle] of from.entries()) {
        const copy = await (await to.getFileHandle(file, { create: true })).createWritable();
        await copy.write(await (handle as FileSystemFileHandle).getFile());
        await copy.close();
        await from.removeEntry(file);
      }
    }
  });
  await page.goBack();
}

async function bringAudioBack(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const storage = await navigator.storage.getDirectory();
    const hidden = await storage.getDirectoryHandle("hidden");
    const audio = await storage.getDirectoryHandle("audio", { create: true });
    for await (const [file, handle] of hidden.entries()) {
      const copy = await (await audio.getFileHandle(file, { create: true })).createWritable();
      await copy.write(await (handle as FileSystemFileHandle).getFile());
      await copy.close();
    }
  });
}
