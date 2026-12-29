import { purity, song, writeWav } from "./audio";
import { MICROPHONE_HZ } from "./create-microphone";
import { expect, test, wavUpload, type Studio } from "./studio";

const RATE = 48_000;
const beat = wavUpload(
  "Slow.wav",
  writeWav({ sampleRate: RATE, bitDepth: 16, channels: [song(8, RATE)] }),
);

test("a take holds what the microphone heard, from start to stop", async ({ studio, page }) => {
  await studio.record();
  await expect(page.getByRole("timer")).toHaveText("0:03");
  await studio.stop();
  const { wav } = await studio.exportWav();
  const seconds = wav.channels[0].length / RATE;
  expect(seconds).toBeGreaterThan(2.9);
  expect(seconds).toBeLessThan(5);
  expect(purity(wav.channels[0], MICROPHONE_HZ, RATE)).toBeGreaterThan(0.98);
});

test("a take over a beat is in time with it", async ({ studio, page }) => {
  // The microphone hears the headphones, as if someone clapped along without any delay.
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => {
      const room = new AudioContext();
      const microphone = room.createMediaStreamDestination();
      const connect = Object.getOwnPropertyDescriptor(AudioNode.prototype, "connect")?.value as (
        this: AudioNode,
        target: AudioNode,
      ) => AudioNode;
      AudioNode.prototype.connect = function (this: AudioNode, target: AudioNode) {
        if (target === this.context.destination) {
          const headphones = new MediaStreamAudioDestinationNode(this.context as AudioContext);
          connect.call(this, headphones);
          connect.call(room.createMediaStreamSource(headphones.stream), microphone);
        }
        return connect.call(this, target);
      } as AudioNode["connect"];
      return Promise.resolve(microphone.stream);
    };
  });
  const clapAt = 1.5;
  const claps = new Float32Array(4 * RATE);
  claps.set(song(0.05, RATE), clapAt * RATE);
  await studio.open();
  await studio.upload(
    "Add beat",
    wavUpload("Clap.wav", writeWav({ sampleRate: RATE, bitDepth: 16, channels: [claps] })),
  );
  await studio.record();
  await expect(page.getByRole("timer")).toHaveText("0:02");
  await studio.stop();
  const { wav } = await studio.exportWav("Vocal only");
  const [vocal] = wav.channels;
  const heardAt = vocal.findIndex((sample) => Math.abs(sample) > 0.05) / RATE;
  // The detour through the page takes a moment, which no device would report.
  expect(Math.abs(heardAt - clapAt)).toBeLessThan(0.15);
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
  const { wav } = await studio.exportWav("Vocal + beat");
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
  const { wav } = await studio.exportWav();
  expect(purity(wav.channels[0], MICROPHONE_HZ, RATE)).toBeGreaterThan(0.98);
});

/** Opens a studio whose microphone can be unplugged. */
async function openWithLooseCable(studio: Studio): Promise<{ unplug: () => Promise<unknown> }> {
  await studio.page.addInitScript(() => {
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
  return { unplug: () => studio.page.evaluate(() => window.dispatchEvent(new Event("unplug"))) };
}

test("losing the microphone keeps what was sung", async ({ studio, page }) => {
  const { unplug } = await openWithLooseCable(studio);
  await studio.record();
  await unplug();
  await expect(page.getByText(/lost the microphone/i)).toBeVisible();
  const { wav } = await studio.exportWav();
  expect(wav.channels[0].length).toBeGreaterThan(0.9 * RATE);
});

test("losing the microphone during a retake does not cost the finished take", async ({
  studio,
  page,
}) => {
  const { unplug } = await openWithLooseCable(studio);
  await studio.upload("Upload vocal", beat);
  await studio.record();
  await unplug();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Which take do you want to keep?");
  await dialog.getByRole("button", { name: "Keep the old take" }).click();
  await expect(dialog).toBeHidden();
  const { wav } = await studio.exportWav();
  expect(wav.channels[0].length).toBe(8 * RATE);
});

test("losing the microphone during the count-in changes nothing", async ({ studio, page }) => {
  const { unplug } = await openWithLooseCable(studio);
  await studio.upload("Upload vocal", beat);
  const before = await studio.stored();
  await studio.button("Record").click();
  await studio.button("Start recording").click();
  await expect(page.getByRole("status").filter({ hasText: /^[123]$/ })).toBeVisible();
  await unplug();
  await expect(page.getByRole("alert").filter({ hasText: /lost the microphone/i })).toBeVisible();
  expect(await studio.stored()).toMatchObject({ vocal: before.vocal, pendingTake: null });
});

test("a question about the microphone can be left unanswered", async ({ studio, page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(() => undefined);
  });
  await studio.open();
  await studio.button("Record").click();
  await studio.button("Cancel").click();
  await expect(studio.button("Record")).toBeEnabled();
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
