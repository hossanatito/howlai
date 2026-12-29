import { strength, writeWav } from "./audio";
import { MICROPHONE_HZ } from "./create-microphone";
import { expect, test, wavUpload, type Studio } from "./studio";

const RATE = 48_000;
const TONE_HZ = 997;
/** The amplitude of this tone when it is as loud as a vocal (-16 LUFS) or a beat (-18 LUFS). */
const VOCAL_AMPLITUDE = 10 ** (-16 / 20);
const BEAT_AMPLITUDE = 10 ** (-18 / 20);

const decibels = (ratio: number) => 20 * Math.log10(ratio);
const wavOf = (...channels: Float32Array[]) =>
  writeWav({ sampleRate: RATE, bitDepth: 24, channels });

const tone = (seconds: number, dbfs: number) =>
  Float32Array.from(
    { length: seconds * RATE },
    (_, frame) => 10 ** (dbfs / 20) * Math.sin((2 * Math.PI * TONE_HZ * frame) / RATE),
  );

function after(seconds: number, sound: Float32Array): Float32Array {
  const later = new Float32Array(seconds * RATE + sound.length);
  later.set(sound, seconds * RATE);
  return later;
}

const whisper = tone(3, -38);
const loudBeat = after(3, tone(6, -1));

/** The first three seconds are the vocal alone, and the rest is the beat alone. */
async function expectBalance(studio: Studio): Promise<void> {
  const { wav } = await studio.exportWav("Vocal + beat");
  expect(wav.channels).toHaveLength(2);
  for (const channel of wav.channels) {
    const levelOf = (from: number, to: number) =>
      strength(channel.subarray(from * RATE, to * RATE), TONE_HZ, RATE);
    expect(Math.abs(decibels(levelOf(1, 2) / VOCAL_AMPLITUDE))).toBeLessThan(0.3);
    expect(Math.abs(decibels(levelOf(5, 8) / BEAT_AMPLITUDE))).toBeLessThan(0.3);
  }
}

test("a whisper and a loud beat come out well balanced", async ({ studio }) => {
  await studio.upload("Add beat", wavUpload("Loud.wav", wavOf(loudBeat, loudBeat)));
  await studio.upload("Upload vocal", wavUpload("Whisper.wav", wavOf(whisper)));
  await expectBalance(studio);
});

test("the beat makes room for the voice", async ({ studio, page }) => {
  const beatHz = 440;
  const beat = Float32Array.from(
    { length: 10 * RATE },
    (_, frame) => 0.3 * Math.sin((2 * Math.PI * beatHz * frame) / RATE),
  );
  // The voice sings for three seconds, rests for four, and sings again.
  const vocal = tone(10, -20).map((sample, i) => (i >= 3 * RATE && i < 7 * RATE ? 0 : sample));
  await studio.upload("Add beat", wavUpload("Beat.wav", wavOf(beat)));
  await studio.upload("Upload vocal", wavUpload("Vocal.wav", wavOf(vocal)));
  const slider = studio.slider("Duck beat");
  await expect(slider).toHaveAttribute("aria-valuetext", "3 dB");

  /** How much weaker the beat is under the voice than in the rest, in dB. */
  const dip = async () => {
    const { wav } = await studio.exportWav("Vocal + beat");
    const beatAt = (from: number, to: number) =>
      strength(wav.channels[0].subarray(from * RATE, to * RATE), beatHz, RATE);
    return decibels(beatAt(5, 6) / beatAt(1, 2));
  };
  expect(Math.abs((await dip()) - 3)).toBeLessThan(0.3);
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(slider).toHaveAttribute("aria-valuetext", "Off");
  expect(Math.abs(await dip())).toBeLessThan(0.05);
});

test("a loud mix stays under the ceiling", async ({ studio }) => {
  // Short beeps: once they are as loud as a voice, their peaks no longer fit in a file.
  const beeps = tone(3, 0).map((sample, frame) => (frame % 19_200 < 480 ? sample : 0));
  await studio.upload("Add beat", wavUpload("Beeps.wav", wavOf(beeps, beeps)));
  await studio.upload("Upload vocal", wavUpload("Beeps.wav", wavOf(beeps)));
  await studio.slider("Beat level").focus();
  await studio.page.keyboard.press("End");
  const { wav } = await studio.exportWav("Vocal + beat");
  for (const channel of wav.channels) {
    const peak = channel.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);
    expect(peak).toBeGreaterThan(0.8);
    expect(peak).toBeLessThan(10 ** (-1 / 20));
  }
});

test("Original by itself is exact, however quiet", async ({ studio }) => {
  const file = wavOf(whisper);
  await studio.upload("Upload vocal", wavUpload("Whisper.wav", file));
  const { wav: alone } = await studio.exportWav();
  expect(writeWav(alone).equals(file)).toBe(true);
  await studio.upload("Add beat", wavUpload("Loud.wav", wavOf(loudBeat)));
  const { wav: stem } = await studio.exportWav("Vocal only");
  expect(writeWav(stem).equals(file)).toBe(true);
});

test("a recording is brought to the same loudness", async ({ studio, page }) => {
  const silence = new Float32Array(6 * RATE);
  await studio.upload("Add beat", wavUpload("Silence.wav", wavOf(silence)));
  await studio.record();
  await expect(page.getByRole("timer")).toHaveText("0:03");
  await studio.stop();
  const { wav } = await studio.exportWav("Vocal + beat");
  const heard = strength(wav.channels[0].subarray(RATE, 2 * RATE), MICROPHONE_HZ, RATE);
  // Ears are 0.65 dB weaker at this frequency than at 1,000 Hz.
  expect(Math.abs(decibels(heard / VOCAL_AMPLITUDE) - 0.65)).toBeLessThan(1);
});

test("a project from before loudness was measured is balanced", async ({ studio, page }) => {
  await studio.upload("Add beat", wavUpload("Loud.wav", wavOf(loudBeat)));
  await studio.upload("Upload vocal", wavUpload("Whisper.wav", wavOf(whisper)));
  await studio.slider("Beat level").focus();
  await page.keyboard.press("Home");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const { id } = await studio.stored();
  await page.goto("/projects");
  await studio.forget(id, ["vocal.loudness", "beat.loudness"]);
  await page.goto(`/studio?project=${id}`);
  await expectBalance(studio);
});
