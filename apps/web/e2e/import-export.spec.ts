import type { Request } from "@playwright/test";
import { readFileSync } from "node:fs";
import { likeness, song, writeWav } from "./audio";
import { decode } from "./output";
import { expect, fixture, test, wavUpload } from "./studio";

const SECONDS = 3;
const RATE = 48_000;
const original = song(SECONDS, RATE);
/** Encoders add a little silence, up to about 50 ms. */
const CODEC_SLACK = 2_400;

test("a mono 24-bit WAV comes out exactly as it went in", async ({ studio }) => {
  const file = writeWav({ sampleRate: RATE, bitDepth: 24, channels: [original] });
  await studio.upload("Upload vocal", wavUpload("Hook.wav", file));
  const { name, wav } = await studio.exportWav();
  expect(name).toBe("Hook.wav");
  expect(wav).toMatchObject({ sampleRate: RATE, bitDepth: 24 });
  expect(wav.channels).toHaveLength(1);
  expect(writeWav(wav).equals(file)).toBe(true);
});

test("a stereo 44.1 kHz vocal is converted without audible change", async ({ studio }) => {
  const channel = song(SECONDS, 44_100);
  const file = writeWav({ sampleRate: 44_100, bitDepth: 16, channels: [channel, channel] });
  await studio.upload("Upload vocal", wavUpload("Hook.wav", file));
  const { wav } = await studio.exportWav();
  expect(wav.channels).toHaveLength(1);
  expect(wav.channels[0].length).toBe(original.length);
  expect(likeness(original, wav.channels[0])).toBeGreaterThan(0.9999);
});

test("MP3 files work", async ({ studio }) => {
  await studio.upload("Upload vocal", fixture("song.mp3"));
  const { wav } = await studio.exportWav();
  expect(Math.abs(wav.channels[0].length - original.length)).toBeLessThan(CODEC_SLACK);
  expect(likeness(original, wav.channels[0], CODEC_SLACK)).toBeGreaterThan(0.999);
});

test("M4A files work", async ({ studio, page }) => {
  const canPlay = await page.evaluate(() =>
    document.createElement("audio").canPlayType('audio/mp4; codecs="mp4a.40.2"'),
  );
  test.skip(!canPlay, "Chromium has no AAC decoder. Run with E2E_CHANNEL=chrome.");
  await studio.upload("Upload vocal", fixture("song.m4a"));
  const { wav } = await studio.exportWav();
  expect(Math.abs(wav.channels[0].length - original.length)).toBeLessThan(CODEC_SLACK);
  expect(likeness(original, wav.channels[0], CODEC_SLACK)).toBeGreaterThan(0.999);
});

test("browsers that cannot decode piece by piece load the file whole", async ({ page, studio }) => {
  let isPatched = false;
  await page.context().route("**/*.js", async (route) => {
    const response = await route.fetch();
    const script = await response.text();
    if (!script.includes("AudioDecoder")) return route.fulfill({ response });
    isPatched = true;
    const body = `if (!self.document) delete self.AudioDecoder;${script}`;
    return route.fulfill({ response, body });
  });
  await studio.open();
  await studio.upload("Upload vocal", fixture("song.mp3"));
  expect(isPatched).toBe(true);
  const { wav } = await studio.exportWav();
  expect(likeness(original, wav.channels[0], CODEC_SLACK)).toBeGreaterThan(0.999);
});

test("the mix contains vocal and beat, and the vocal keeps its place", async ({ studio }) => {
  const vocal = writeWav({ sampleRate: RATE, bitDepth: 24, channels: [original] });
  const silence = new Float32Array(5 * RATE);
  const beat = writeWav({ sampleRate: RATE, bitDepth: 16, channels: [silence, silence] });
  await studio.upload("Add beat", wavUpload("Slow.wav", beat));
  await studio.upload("Upload vocal", wavUpload("Hook.wav", vocal));
  await studio.slider("Nudge vocal").focus();
  for (let i = 0; i < 100; i++) await studio.page.keyboard.press("ArrowRight");

  const { wav: mix } = await studio.exportWav("Vocal + beat");
  expect(mix.channels).toHaveLength(2);
  expect(mix.channels[0].length).toBe(5 * RATE);
  expect(likeness(original, mix.channels[0].slice(4_800, 4_800 + original.length))).toBeGreaterThan(
    0.99999,
  );
  const { name, wav: stem } = await studio.exportWav("Vocal only");
  expect(name).toBe("Slow (vocal).wav");
  expect(stem.channels[0].slice(0, 4_800).every((sample) => sample === 0)).toBe(true);
  expect(stem.channels[0].length).toBe(4_800 + original.length);
});

test("an MP3 sounds like the WAV of the same song", async ({ studio, page }) => {
  const loud = song(4, RATE).map((sample) => 2.2 * sample);
  const beat = writeWav({ sampleRate: RATE, bitDepth: 16, channels: [loud, loud.toReversed()] });
  await studio.upload("Upload vocal", fixture("song.mp3"));
  await studio.upload("Add beat", wavUpload("Slow.wav", beat));
  const { wav } = await studio.exportWav("Vocal + beat");
  const { name, file } = await studio.export({ include: "Vocal + beat", format: "MP3" });
  await expect(page.getByText("Your MP3 is saved. Look in your downloads.")).toBeVisible();
  expect(name).toBe("song.mp3");
  // An average of 320 kbit/s.
  expect(file.length / 4 / 40_000).toBeCloseTo(1, 1);

  const decoded = await decode(page, file, RATE);
  expect(decoded).toHaveLength(2);
  for (const [channel, sound] of decoded.entries()) {
    expect(Math.abs(sound.length - wav.channels[channel].length)).toBeLessThanOrEqual(3 * 1_152);
    expect(likeness(wav.channels[channel], sound, CODEC_SLACK)).toBeGreaterThan(0.99);
    expect(sound.every((sample) => Math.abs(sample) <= 1)).toBe(true);
  }
});

test("the MP3 maker is loaded with the first MP3, not before", async ({ page, studio }) => {
  const scripts: Request[] = [];
  // Only once it is all there. One that a new page cuts off never gets a size.
  page.context().on("requestfinished", (request) => {
    if (request.url().endsWith(".js")) scripts.push(request);
  });
  const timesLoaded = async () => {
    const texts = await Promise.all(
      scripts.map(async (script) => {
        const { responseBodySize } = await script.sizes();
        // What the browser still has from last time comes without a body.
        return responseBodySize > 0 ? (await page.request.get(script.url())).text() : "";
      }),
    );
    return texts.filter((text) => text.includes("mp3-encoder loaded")).length;
  };

  await studio.open();
  await studio.upload("Upload vocal", fixture("song.mp3"));
  await studio.exportWav();
  expect(scripts.length).toBeGreaterThan(0);
  expect(await timesLoaded()).toBe(0);
  await studio.export({ format: "MP3" });
  await studio.export({ format: "MP3" });
  expect(await timesLoaded()).toBe(1);
});

test("without a connection, the first MP3 fails politely and WAV works", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", fixture("song.mp3"));
  await page.context().setOffline(true);
  // The switch above does not reach a worker that was started by a worker.
  const scripts = "**/*.js";
  await page.context().route(scripts, (route) => route.abort("internetdisconnected"));
  await studio.startExport({ format: "MP3" });
  await expect(studio.message()).toContainText("couldn't load the MP3 maker");
  const { wav } = await studio.exportWav();
  expect(likeness(original, wav.channels[0], CODEC_SLACK)).toBeGreaterThan(0.999);
  expect(await studio.files("exports")).toHaveLength(1);

  await page.context().unroute(scripts);
  await page.context().setOffline(false);
  const { name } = await studio.export({ format: "MP3" });
  expect(name).toBe("song.mp3");
});

test("an MP3 can be called off while its maker is still on the way", async ({ studio, page }) => {
  await studio.upload("Upload vocal", fixture("song.mp3"));
  const held: string[] = [];
  // Held back without an answer, like on a connection that hangs.
  await page.context().route("**/*.js", (route) => {
    held.push(route.request().url());
  });
  await studio.startExport({ format: "MP3" });
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await studio.button("Cancel").click();
  await expect(studio.button("Play")).toBeEnabled();
  await studio.exportWav();
  expect(await studio.files("exports")).toHaveLength(1);
});

test("the last format for each is remembered after a reload", async ({ studio, page }) => {
  await studio.upload("Upload vocal", fixture("song.mp3"));
  await studio.upload("Add beat", fixture("song.mp3"));
  const isChosen = (name: string) =>
    expect(page.getByRole("radio", { name, exact: true })).toBeChecked();

  await studio.button("Export").click();
  await isChosen("Vocal + beat");
  await isChosen("MP3");
  await page.getByRole("radio", { name: "Vocal only" }).click();
  await isChosen("WAV");
  await page.keyboard.press("Escape");
  await studio.export({ include: "Vocal + beat", format: "WAV" });
  await studio.export({ include: "Vocal only", format: "MP3" });

  await page.reload();
  await studio.button("Export").click();
  await isChosen("Vocal + beat");
  await isChosen("WAV");
  await page.getByRole("radio", { name: "Vocal only" }).click();
  await isChosen("MP3");
});

test("the keyboard carries on from the same place after an export", async ({ studio, page }) => {
  await studio.upload("Upload vocal", fixture("song.mp3"));
  await studio.button("Export").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(studio.button("Export MP3")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(studio.message()).toContainText("Your MP3 is saved");
  await page.keyboard.press("Tab");
  await expect(studio.button("Record")).toBeFocused();
});

const wavWithoutRate = writeWav({ sampleRate: 0, bitDepth: 16, channels: [original] });
const cutOffM4a = readFileSync(fixture("song.m4a")).subarray(0, 30_000);
const damagedM4a = readFileSync(fixture("song.m4a")).fill("damage", 20_000, 25_000);

for (const [what, file, text] of [
  ["a text file with the wrong name", fixture("lyrics.mp3"), /can't read audio/i],
  ["a video without sound", fixture("silent.mp4"), /can't read audio/i],
  ["a WAV without a sample rate", wavUpload("odd.wav", wavWithoutRate), /can't read audio/i],
  ["half an M4A", wavUpload("half.m4a", cutOffM4a), /can't read audio/i],
  ["a damaged M4A", wavUpload("bad.m4a", damagedM4a), /can't read audio/i],
  ["an empty file", wavUpload("empty.wav", Buffer.alloc(0)), /can't read audio/i],
  [
    "a WAV with no audio in it",
    wavUpload(
      "blank.wav",
      writeWav({ sampleRate: RATE, bitDepth: 16, channels: [new Float32Array()] }),
    ),
    /no sound/i,
  ],
] as const) {
  test(`${what} is refused and changes nothing`, async ({ studio, page }) => {
    const vocal = writeWav({ sampleRate: RATE, bitDepth: 24, channels: [original] });
    await studio.upload("Upload vocal", wavUpload("Hook.wav", vocal));
    // Its key is saved a moment later.
    await expect.poll(async () => (await studio.stored()).vocal?.sungKey).toBeNull();
    const before = await studio.stored();
    await studio.pick("Upload vocal", file);
    await studio.button("Replace vocal").click();
    await expect(page.getByRole("alert").filter({ hasText: text })).toBeVisible();
    expect(await studio.stored()).toEqual(before);
    await expect(studio.button("Play")).toBeEnabled();
  });
}
