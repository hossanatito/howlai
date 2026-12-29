import { song, writeWav } from "./audio";
import { decode } from "./output";
import { expect, Studio, test, wavUpload } from "./studio";

const RATE = 48_000;
const MINUTE = 60_000;

test("from the landing page to an MP3 in under a minute", async ({ page }) => {
  test.setTimeout(MINUTE);
  const from = Date.now();
  await page.goto("/");
  await page.getByRole("link", { name: "Open the studio" }).click();
  const studio = new Studio(page);
  await studio.record();
  await expect(page.getByRole("timer")).toHaveText("0:05", { timeout: 10_000 });
  await studio.stop();

  await studio.pickSound("Trap Upfront");
  await studio.button("Hold to hear the original").hover();
  await page.mouse.down();
  await expect(studio.button("Pause")).toBeVisible();
  await page.waitForTimeout(1_000);
  await page.mouse.up();
  await expect(studio.button("Play")).toBeVisible();

  const { name, file } = await studio.export({ format: "MP3" });
  expect(Date.now() - from).toBeLessThan(MINUTE);
  expect(name).toMatch(/\.mp3$/);
  const [sound] = await decode(page, file, RATE);
  expect(sound.length).toBeGreaterThanOrEqual(5 * RATE);
  // Each second of it can be heard.
  for (let second = 0; second < 5; second++) {
    const part = sound.slice(second * RATE, (second + 1) * RATE);
    expect(part.some((sample) => Math.abs(sample) > 0.05)).toBe(true);
  }
});

test("a project from the last version opens, plays and exports as before", async ({
  studio,
  page,
}) => {
  const [voice, beat] = [song(4, RATE), song(6, RATE).toReversed()];
  const vocalFile = writeWav({ sampleRate: RATE, bitDepth: 24, channels: [voice] });
  const beatFile = writeWav({ sampleRate: RATE, bitDepth: 16, channels: [beat, beat] });
  await studio.upload("Add beat", wavUpload("Slow.wav", beatFile));
  await studio.upload("Upload vocal", wavUpload("Hook.wav", vocalFile));
  await studio.pickSound("Worship Hall");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const { wav: before } = await studio.exportWav("Vocal + beat");
  const { id } = await studio.stored();
  await page.goto("/projects");
  await studio.forget(id, ["edits"]);

  await page.goto(`/studio?project=${id}`);
  await expect(studio.sound("Worship Hall")).toBeChecked();
  await studio.button("Play").click();
  await expect(studio.button("Pause")).toBeVisible();
  await studio.button("Pause").click();
  const { wav: after } = await studio.exportWav("Vocal + beat");
  expect(writeWav(after).equals(writeWav(before))).toBe(true);
  await studio.adjust();
  await expect(page.getByRole("dialog")).toContainText("Worship Hall");
});
