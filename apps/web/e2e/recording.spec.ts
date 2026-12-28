import { purity, song, writeWav } from "./audio";
import { MICROPHONE_HZ } from "./create-microphone";
import { expect, test, wavUpload } from "./studio";

const RATE = 48_000;
const beat = wavUpload(
  "Slow.wav",
  writeWav({ sampleRate: RATE, bitDepth: 16, channels: [song(8, RATE)] }),
);

test("a take holds what the microphone heard, from start to stop", async ({ studio, page }) => {
  await studio.record();
  await expect(page.getByRole("timer")).toHaveText("0:03");
  await studio.stop();
  const { wav } = await studio.export();
  const seconds = wav.channels[0].length / RATE;
  expect(seconds).toBeGreaterThan(2.9);
  expect(seconds).toBeLessThan(5);
  expect(purity(wav.channels[0], MICROPHONE_HZ, RATE)).toBeGreaterThan(0.98);
});

test("a take over a beat is placed by the delays the device reports", async ({ studio, page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(AudioContext.prototype, "outputLatency", { get: () => 0.12 });
    const original = Object.getOwnPropertyDescriptor(MediaStreamTrack.prototype, "getSettings");
    const readSettings = original?.value as (this: MediaStreamTrack) => MediaTrackSettings;
    MediaStreamTrack.prototype.getSettings = function () {
      return { ...readSettings.call(this), latency: 0.03 };
    };
  });
  await studio.open();
  await studio.upload("Add beat", beat);
  await studio.record();
  await studio.stop();
  expect(await studio.stored()).toMatchObject({
    vocalOffsetFrames: -0.15 * RATE,
    isSungToBeat: true,
    pendingTake: null,
  });
  const { wav } = await studio.export("Vocal + beat");
  expect(wav.channels[0].length).toBe(8 * RATE);
});

test("devices that run at 44.1 kHz record at the right speed", async ({ studio, page }) => {
  await page.addInitScript(() => {
    const Original = AudioContext;
    window.AudioContext = class extends Original {
      constructor(options?: AudioContextOptions) {
        super({ ...options, sampleRate: 44_100 });
      }
    };
  });
  await studio.open();
  await studio.record();
  await studio.stop();
  const { wav } = await studio.export();
  expect(purity(wav.channels[0], MICROPHONE_HZ, RATE)).toBeGreaterThan(0.98);
});

test("losing the microphone keeps what was sung", async ({ studio, page }) => {
  await page.addInitScript(() => {
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await ask(constraints);
      const [track] = stream.getAudioTracks();
      window.addEventListener("unplug", () => {
        track.stop();
        track.dispatchEvent(new Event("ended"));
      });
      return stream;
    };
  });
  await studio.open();
  await studio.record();
  await page.evaluate(() => window.dispatchEvent(new Event("unplug")));
  await expect(page.getByText(/lost the microphone/i)).toBeVisible();
  const { wav } = await studio.export();
  expect(wav.channels[0].length).toBeGreaterThan(0.9 * RATE);
});

test("a blocked microphone is explained", async ({ studio, page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException("", "NotAllowedError"));
  });
  await studio.open();
  await studio.button("Record").click();
  await expect(page.getByRole("alert").filter({ hasText: /microphone is blocked/i })).toBeVisible();
  await expect(studio.button("Record")).toBeEnabled();
});

test("the count-in can be called off", async ({ studio, page }) => {
  await studio.button("Record").click();
  await studio.button("Cancel").click();
  await expect(studio.button("Record")).toBeEnabled();
  await expect(page).toHaveURL(/\/studio$/);
});
