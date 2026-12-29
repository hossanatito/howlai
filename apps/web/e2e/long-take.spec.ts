import { open, readFile } from "node:fs/promises";
import type { Browser, Page } from "@playwright/test";
import { likeness, song, writeWav } from "./audio";
import { watchLiveMemory } from "./live-memory";
import { expect, test } from "./studio";

const RATE = 48_000;
const MINUTES = 10;
/** How far memory may rise during one step. Ten minutes of vocal, beat and mix are about 575 MB. */
const MAX_RISE_MB = 150;
/** How much may still be in use after a step. Holding on to just the vocal would be 115 MB. */
const MAX_KEPT_MB = 40;

test.skip(process.platform !== "linux", "Reads the memory of a process the way Linux reports it");

test("ten minutes of vocal and beat never sit in memory", async ({ studio, page, browser }) => {
  test.setTimeout(180_000);
  const vocal = test.info().outputPath("vocal.wav");
  const beat = test.info().outputPath("beat.wav");
  await Promise.all([writeLongWav(vocal, 1), writeLongWav(beat, 2)]);
  const watch = await watchMemory(browser, page);

  const importing = { timeout: 60_000 };
  await watch("Importing a vocal", async () => {
    await studio.pick("Upload vocal", vocal);
    await expect(studio.button("Export")).toBeEnabled(importing);
  });
  await watch("Importing a beat", async () => {
    await studio.pick("Add beat", beat);
    await expect(studio.button("Change beat")).toBeEnabled(importing);
  });
  await page.getByRole("switch", { name: "Mute beat" }).click();
  const { wav } = await watch("Exporting a WAV", () => studio.exportWav("Vocal + beat"));
  const { file } = await watch("Exporting an MP3", () => studio.export({ format: "MP3" }));

  expect(wav.channels[0].length).toBe(MINUTES * 60 * RATE);
  const lastMinute = wav.channels[0].slice(-60 * RATE);
  expect(likeness(song(60, RATE), lastMinute)).toBeGreaterThan(0.9999);
  // 320,000 bits a second.
  expect(file.length / (MINUTES * 60 * 40_000)).toBeCloseTo(1, 2);
});

/** Returns a function that runs one step and checks the memory it takes and leaves behind. */
async function watchMemory(browser: Browser, page: Page) {
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  const renderers = processInfo.filter(({ type }) => type === "renderer");
  const usedMb = async () => {
    const statuses = await Promise.all(
      renderers.map(({ id }) => readFile(`/proc/${id}/status`, "utf8").catch(() => "")),
    );
    const kilobytes = statuses.map((status) => Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0));
    return Math.max(...kilobytes) / 1_024;
  };
  const usedMbWithoutGarbage = async () => {
    const collect = () => {
      (globalThis as unknown as { gc: () => void }).gc();
    };
    await Promise.all([page.evaluate(collect), ...page.workers().map((w) => w.evaluate(collect))]);
    await page.waitForTimeout(300);
    return usedMb();
  };
  const liveMb = await watchLiveMemory(page);
  expect(await usedMbWithoutGarbage()).toBeGreaterThan(0);
  expect(await liveMb()).toBeGreaterThan(0);

  return async <T>(step: string, run: () => Promise<T>): Promise<T> => {
    const before = await usedMbWithoutGarbage();
    let highest = before;
    const timer = setInterval(() => {
      void usedMb().then((now) => {
        highest = Math.max(highest, now);
      });
    }, 50);
    const result = await run().finally(() => {
      clearInterval(timer);
    });
    const kept = await liveMb();
    const description = `+${Math.round(highest - before)} MB at most, +${Math.round(kept)} MB kept`;
    test.info().annotations.push({ type: step, description });
    expect(highest - before, `${step}: rise in MB`).toBeLessThan(MAX_RISE_MB);
    expect(kept, `${step}: kept in MB`).toBeLessThan(MAX_KEPT_MB);
    return result;
  };
}

/** Writes the same minute ten times over. */
async function writeLongWav(path: string, channelCount: number): Promise<void> {
  const channels = Array.from({ length: channelCount }, () => song(60, RATE));
  const minute = writeWav({ sampleRate: RATE, bitDepth: 16, channels });
  const header = minute.subarray(0, 44);
  const audio = minute.subarray(44);
  header.writeUInt32LE(36 + audio.length * MINUTES, 4);
  header.writeUInt32LE(audio.length * MINUTES, 40);
  const file = await open(path, "w");
  await file.write(header);
  for (let i = 0; i < MINUTES; i++) await file.write(audio);
  await file.close();
}
