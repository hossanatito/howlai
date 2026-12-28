import { song, writeWav } from "./audio";
import { expect, fixture, test, wavUpload } from "./studio";

const RATE = 48_000;
const vocal = wavUpload(
  "Hook.wav",
  writeWav({ sampleRate: RATE, bitDepth: 24, channels: [song(2, RATE)] }),
);

test("a question that is called off gives the focus back", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocal);
  await studio.button("Record").press("Enter");
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(studio.button("Record")).toBeFocused();
});

test("messages can be read and closed on a small phone", async ({ studio, page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await studio.pick("Upload vocal", fixture("lyrics.mp3"));
  const message = page.getByRole("alert").filter({ hasText: /can't read audio/i });
  await expect(message).toBeInViewport();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await overflow()).toBe(0);
  await message.getByRole("button").click();
  await expect(message).toBeHidden();
});
