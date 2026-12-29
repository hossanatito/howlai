import { presets } from "@howlsai/presets";
import { likeness, noteAt, song, strength, sungNotes, toHz, writeWav } from "./audio";
import { breaksInTone, framesHeard, heard, silencesIn, skipsAfter, tapOutput } from "./output";
import { expect, test, wavUpload, type Studio } from "./studio";

const RATE = 48_000;
/** Where the limiter keeps a mix: 1 dB below full scale. */
const CEILING = 10 ** (-1 / 20);

const wavOf = (samples: Float32Array) =>
  writeWav({ sampleRate: RATE, bitDepth: 24, channels: [samples] });
const offKey = sungNotes([60.35, 63.7, 67.3, 64.4], 0.5, RATE);

const loudest = (sound: Float32Array) =>
  sound.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);
const levelDb = (sound: Float32Array, from: number, to: number) => {
  const part = sound.subarray(from * RATE, to * RATE);
  return 10 * Math.log10(part.reduce((sum, sample) => sum + sample ** 2, 0) / part.length);
};

test("every preset can be exported and sounds different", async ({ studio }) => {
  await studio.upload("Upload vocal", wavUpload("Line.wav", wavOf(offKey)));
  const exports: Float32Array[] = [];
  for (const { name } of presets) {
    await studio.pickSound(name);
    const { wav } = await studio.exportWav();
    for (const channel of wav.channels) expect(loudest(channel), name).toBeLessThan(CEILING);
    const [sound] = wav.channels;
    expect(loudest(sound), name).toBeGreaterThan(0.1);
    for (const other of exports) expect(likeness(other, sound), name).toBeLessThan(0.999);
    exports.push(sound);
  }
});

test("a song ends soon after its last echo", async ({ studio }) => {
  await studio.upload("Upload vocal", wavUpload("Line.wav", wavOf(offKey)));
  await studio.pickSound("Worship Hall");
  const shown = Number(await studio.slider("Playback position").getAttribute("aria-valuemax"));
  const { wav } = await studio.exportWav();
  expect(wav.channels).toHaveLength(2);
  for (const channel of wav.channels) {
    const seconds = channel.length / RATE;
    expect(Math.abs(seconds - shown)).toBeLessThanOrEqual(1);
    // The hall takes 4.5 seconds to fade, and the first echo comes a little late.
    expect(seconds).toBeGreaterThan(2 + 4.5);
    expect(seconds).toBeLessThan(2 + 5.5);
    expect(levelDb(channel, 2.2, 2.7)).toBeGreaterThan(-45);
    expect(levelDb(channel, seconds - 0.2, seconds)).toBeLessThan(-70);
  }
});

test("switching presets while playing keeps the song in place", async ({ studio }) => {
  await studio.upload("Upload vocal", wavUpload("Long.wav", wavOf(song(30, RATE))));
  const position = studio.slider("Playback position");
  const seconds = async () => Number(await position.getAttribute("aria-valuenow"));
  await studio.button("Play").click();
  await expect.poll(seconds).toBeGreaterThanOrEqual(3);
  for (const { name } of [...presets].reverse()) {
    const before = await seconds();
    await studio.pickSound(name);
    await expect(studio.sound(name)).toBeChecked();
    // Too soon for playback that went back to the start.
    await expect.poll(seconds, { timeout: 2_500 }).toBeGreaterThan(before);
    expect(await seconds()).toBeLessThan(before + 4);
    await expect(studio.button("Pause")).toBeVisible();
  }
});

test("switching presets while playing does not interrupt the beat", async ({ studio }) => {
  await tapOutput(studio.page);
  await studio.open();
  const tone = Float32Array.from(
    { length: 30 * RATE },
    (_, i) => 0.25 * Math.sin((2 * Math.PI * 200 * i) / RATE),
  );
  // The singer is long done, and even the largest room is silent, when the switching begins.
  await studio.upload("Upload vocal", wavUpload("Word.wav", wavOf(sungNotes([60], 0.5, RATE))));
  await studio.upload("Add beat", wavUpload("Tone.wav", wavOf(tone)));
  await studio.button("Play").click();
  const position = studio.slider("Playback position");
  const seconds = async () => Number(await position.getAttribute("aria-valuenow"));
  await expect.poll(seconds, { timeout: 15_000 }).toBeGreaterThanOrEqual(6);
  const from = await framesHeard(studio.page);
  for (const { name } of [...presets, ...presets]) {
    await studio.pickSound(name);
    await studio.page.waitForTimeout(250);
  }
  const { samples, skips } = await heard(studio.page);
  const output = samples.slice(from);
  expect(output.length).toBeGreaterThan(3 * RATE);
  expect(loudest(Float32Array.from(output))).toBeGreaterThan(0.1);
  expect({
    breaks: breaksInTone(output, 200),
    skips: skipsAfter(from, skips),
  }).toEqual({ breaks: [], skips: [] });
});

test("switching to a preset with harmonies while playing does not interrupt the beat", async ({
  studio,
}) => {
  await tapOutput(studio.page);
  await studio.open();
  const melody = [57, 60, 64, 62, 60, 64, 65, 62, 60, 57];
  const tone = Float32Array.from(
    { length: 20 * RATE },
    (_, i) => 0.25 * Math.sin((2 * Math.PI * 200 * i) / RATE),
  );
  await studio.upload("Upload vocal", wavUpload("Song.wav", wavOf(sungNotes(melody, 2, RATE))));
  await studio.upload("Add beat", wavUpload("Tone.wav", wavOf(tone)));
  await studio.pickSound("Worship Harmony");
  await studio.pickSound("Original");
  await studio.button("Play").click();
  const position = studio.slider("Playback position");
  const seconds = async () => Number(await position.getAttribute("aria-valuenow"));
  await expect.poll(seconds).toBeGreaterThanOrEqual(2);
  const from = await framesHeard(studio.page);
  for (let round = 0; round < 4; round++) {
    for (const name of ["Worship Harmony", "Original", "Worship Harmony", "Octave Twins"]) {
      await studio.pickSound(name);
      await studio.page.waitForTimeout(250);
    }
  }
  const { samples, skips } = await heard(studio.page);
  const output = samples.slice(from);
  expect(output.length).toBeGreaterThan(3 * RATE);
  expect({
    silences: silencesIn(output),
    skips: skipsAfter(from, skips),
  }).toEqual({ silences: [], skips: [] });
});

test("Helium sings an octave higher and Deep Voice an octave lower, as long as before", async ({
  studio,
}) => {
  const notes = [57, 62, 60];
  await studio.upload("Upload vocal", wavUpload("Line.wav", wavOf(sungNotes(notes, 0.6, RATE))));
  for (const [name, octave] of [
    ["Helium", 12],
    ["Deep Voice", -12],
  ] as const) {
    await studio.pickSound(name);
    const [sound] = (await studio.exportWav()).wav.channels;
    notes.forEach((note, index) => {
      const sung = noteAt(sound, (index + 0.5) * 0.6, RATE);
      expect(Math.abs(sung - (note + octave)), `${name}, note ${index}: ${sung}`).toBeLessThan(0.1);
    });
    // The voice ends where it did.
    expect(levelDb(sound, 1.65, 1.75)).toBeGreaterThan(-30);
    expect(sound.length / RATE).toBeLessThan(1.9);
  }
});

test("a key turns the harmonies of Worship Harmony into thirds", async ({ studio }) => {
  const [c, e, g] = [60, 64, 67].map(toHz);
  await studio.upload("Upload vocal", wavUpload("C.wav", wavOf(sungNotes([60], 2, RATE))));
  await studio.pickSound("Worship Harmony");
  /** How strong these notes are next to the singer's, in dB. */
  const harmonies = async () => {
    const { wav } = await studio.exportWav();
    expect(wav.channels).toHaveLength(2);
    const [sound] = wav.channels.map((channel) => channel.subarray(0.5 * RATE, 1.5 * RATE));
    const inDb = (hz: number) =>
      20 * Math.log10(strength(sound, hz, RATE) / strength(sound, c, RATE));
    return { third: inDb(e), fifth: inDb(g) };
  };
  const withoutKey = await harmonies();
  expect(withoutKey.fifth).toBeGreaterThan(-15);
  expect(withoutKey.third).toBeLessThan(-30);
  await studio.menu("Key").selectOption("C");
  const inC = await harmonies();
  expect(inC.third).toBeGreaterThan(-15);
  expect(inC.fifth).toBeLessThan(-30);
});

test("the gate quiets the room between words in Trap Snap", async ({ studio }) => {
  const before = await quietInOriginal(studio);
  await studio.pickSound("Trap Snap");
  expect(await quietBetweenWords(studio)).toBeGreaterThan(before + 3);
});

test("cleanup quiets the room between words in Natural", async ({ studio }) => {
  const before = await quietInOriginal(studio);
  await studio.pickSound("Natural");
  // The gate alone gets half as far.
  expect(await quietBetweenWords(studio)).toBeGreaterThan(before + 12);
});

/** Uploads two words from a room that hisses. Returns how quiet it is between them. */
async function quietInOriginal(studio: Studio): Promise<number> {
  let seed = 1;
  const hiss = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return 0.004 * (seed / 2_147_483_647 - 0.5);
  };
  const words = sungNotes([60, 60, 64], 2, RATE);
  const take = words.map((sample, i) => (i >= 2 * RATE && i < 4 * RATE ? 0 : sample) + hiss());
  await studio.upload("Upload vocal", wavUpload("Room.wav", wavOf(take)));
  return quietBetweenWords(studio);
}

/** How far the room is below the voice in the export, late in the pause, in dB. */
async function quietBetweenWords(studio: Studio): Promise<number> {
  const [sound] = (await studio.exportWav()).wav.channels;
  return levelDb(sound, 0.5, 1.5) - levelDb(sound, 3.2, 3.7);
}

test("a take that the last version studied is studied again", async ({ studio, page }) => {
  /** The version and size of what is known about the voice. */
  const study = () =>
    page.evaluate(async () => {
      const storage = await navigator.storage.getDirectory();
      const folder = await storage.getDirectoryHandle("voices");
      for await (const handle of folder.values()) {
        const bytes = await (await (handle as FileSystemFileHandle).getFile()).arrayBuffer();
        if (bytes.byteLength > 12)
          return { version: new Uint32Array(bytes)[0], bytes: bytes.byteLength };
      }
      return null;
    });
  await studio.upload("Upload vocal", wavUpload("Line.wav", wavOf(offKey)));
  await expect.poll(study).toMatchObject({ version: 4 });
  const current = await study();
  const { id } = await studio.stored();
  await page.goto("/projects");
  await page.evaluate(async () => {
    const storage = await navigator.storage.getDirectory();
    const folder = await storage.getDirectoryHandle("voices");
    for await (const handle of folder.values()) {
      const file = handle as FileSystemFileHandle;
      const bytes = await (await file.getFile()).arrayBuffer();
      const [, hops, count] = new Uint32Array(bytes);
      const pulses = new Float64Array(bytes, 16, count);
      const pitchesAndLevels = new Float32Array(bytes, 16 + 8 * count, 2 * hops);
      // Version 2 had whole pulses, after the pitches, and knew nothing of the noise.
      const writer = await file.createWritable();
      await writer.write(Uint32Array.of(2, hops, count));
      await writer.write(pitchesAndLevels.slice(0, hops));
      await writer.write(Int32Array.from(pulses));
      await writer.write(pitchesAndLevels.slice(hops));
      await writer.close();
    }
  });
  expect(await study()).toMatchObject({ version: 2 });

  await page.goto(`/studio?project=${id}`);
  await studio.pickSound("Hard Tune");
  await studio.menu("Key").selectOption("C");
  const { wav } = await studio.exportWav();
  [60, 64, 67, 64].forEach((note, index) => {
    const heard = noteAt(wav.channels[0], (index + 0.5) * 0.5, RATE);
    expect(Math.abs(heard - note), `note ${index}: ${heard}`).toBeLessThan(0.1);
  });
  await expect.poll(study).toEqual(current);
});
