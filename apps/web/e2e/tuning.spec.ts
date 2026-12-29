import { likeness, noteAt, song, sungNotes, writeWav } from "./audio";
import { MICROPHONE_HZ } from "./create-microphone";
import { expect, fixture, Studio, test, wavUpload } from "./studio";

const RATE = 48_000;
/** A tuned export may ring on for this long. */
const TAIL_FRAMES = 480;

const C_MAJOR = [60, 62, 64, 65, 67, 69, 71, 72];
/** Some of these are nearer to a black key than to the note that was meant. */
const ERRORS = [0.35, 0.6, -0.35, -0.35, 0.6, -0.6, 0.35, -0.35];
const NOTE_SECONDS = 0.5;

const wavOf = (samples: Float32Array) =>
  writeWav({ sampleRate: RATE, bitDepth: 24, channels: [samples] });

const offKey = wavUpload(
  "Scale.wav",
  wavOf(
    sungNotes(
      C_MAJOR.map((note, index) => note + ERRORS[index]),
      NOTE_SECONDS,
      RATE,
    ),
  ),
);

/** The note in the middle of each part of the scale. */
const notesOf = (sound: Float32Array) =>
  C_MAJOR.map((_, index) => noteAt(sound, (index + 0.5) * NOTE_SECONDS, RATE));

function expectNotes(heard: readonly number[], expected: readonly number[]): void {
  heard.forEach((note, index) => {
    expect(Math.abs(note - expected[index]), `note ${index}: ${note}`).toBeLessThan(0.1);
  });
}

test("an off-key scale comes out in the chosen key", async ({ studio }) => {
  await studio.upload("Upload vocal", offKey);
  const { wav: original } = await studio.export();
  expectNotes(
    notesOf(original.channels[0]),
    C_MAJOR.map((note, index) => note + ERRORS[index]),
  );

  await studio.sound("Hard Tune").click();
  await studio.menu("Key").selectOption("C");
  await expect(studio.menu("Scale")).toHaveValue("major");
  const { wav: tuned } = await studio.export();
  expectNotes(notesOf(tuned.channels[0]), C_MAJOR);
});

test("the key can be chosen where the sound uses it", async ({ studio, page }) => {
  await studio.upload("Upload vocal", offKey);
  for (const name of ["Original", "Telephone", "Deep Voice"]) {
    await studio.sound(name).click();
    await expect(studio.menu("Key")).toBeHidden();
  }
  const hint = page.getByText("Pick a key and the harmonies sing thirds and sixths.");
  for (const name of ["Hard Tune", "Robot", "Octave Twins"]) {
    await studio.sound(name).click();
    await expect(studio.menu("Key")).toBeVisible();
    await expect(hint).toBeHidden();
  }
  await studio.sound("Worship Harmony").click();
  await expect(hint).toBeVisible();
  await expect(studio.menu("Key")).toHaveAccessibleDescription(
    /Until then they sing a fifth above/,
  );
  await studio.menu("Key").selectOption("C");
  await expect(hint).toBeHidden();
});

test("Original still comes out exactly as it went in after trying a sound", async ({ studio }) => {
  const file = wavOf(song(3, RATE));
  await studio.upload("Upload vocal", wavUpload("Hook.wav", file));
  await studio.sound("Hard Tune").click();
  await studio.button("Play").click();
  await expect(studio.slider("Playback position")).toHaveAttribute("aria-valuenow", "1");
  await studio.sound("Original").click();
  await studio.button("Pause").click();
  const { wav } = await studio.export();
  expect(writeWav(wav).equals(file)).toBe(true);
});

test("a vocal without notes is not changed by Hard Tune", async ({ studio }) => {
  let seed = 1;
  const noise = Float32Array.from({ length: 2 * RATE }, () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647 - 0.5;
  });
  await studio.upload("Upload vocal", wavUpload("Shh.wav", wavOf(noise)));
  await studio.sound("Hard Tune").click();
  const { wav } = await studio.export();
  const [samples] = wav.channels;
  // Only its loudness is different.
  expect(likeness(noise, samples.slice(0, noise.length))).toBeGreaterThan(0.999999);
  expect(samples.slice(noise.length).every((sample) => sample === 0)).toBe(true);
});

test("a whole song uploaded as the vocal can be tuned and exported", async ({ studio }) => {
  await studio.upload("Upload vocal", fixture("song.mp3"));
  const { wav: original } = await studio.export();
  await studio.sound("Hard Tune").click();
  const { wav: tuned } = await studio.export();
  expect(tuned.channels[0].length).toBe(original.channels[0].length + TAIL_FRAMES);
});

test("a recorded note is tuned", async ({ studio, page }) => {
  await studio.record();
  await expect(page.getByRole("timer")).toHaveText("0:03");
  await studio.stop();
  const { wav: original } = await studio.export();
  expect(noteAt(original.channels[0], 1.5, RATE)).toBeCloseTo(
    69 + 12 * Math.log2(MICROPHONE_HZ / 440),
    2,
  );
  await studio.sound("Hard Tune").click();
  const { wav: tuned } = await studio.export();
  // The nearest note is a B, 21 cents down.
  expect(noteAt(tuned.channels[0], 1.5, RATE)).toBeCloseTo(71, 1);
});

test("changing the sound while playing keeps the place", async ({ studio }) => {
  await studio.upload("Upload vocal", wavUpload("Long.wav", wavOf(song(20, RATE))));
  const position = studio.slider("Playback position");
  const seconds = async () => Number(await position.getAttribute("aria-valuenow"));
  await studio.button("Play").click();
  await expect.poll(seconds).toBeGreaterThanOrEqual(3);
  for (const name of ["Hard Tune", "Soft Tune", "Original"]) {
    const before = await seconds();
    await studio.sound(name).click();
    await expect(studio.sound(name)).toBeChecked();
    // Too soon for playback that went back to the start.
    await expect.poll(seconds, { timeout: 2_500 }).toBeGreaterThan(before);
    expect(await seconds()).toBeLessThan(before + 4);
    await expect(studio.button("Pause")).toBeVisible();
  }
});

test("sound and key are still there after a reload", async ({ studio, page }) => {
  await studio.upload("Upload vocal", offKey);
  await studio.sound("Soft Tune").click();
  await studio.menu("Key").selectOption("D♯ / E♭");
  await studio.menu("Scale").selectOption("Minor");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(studio.sound("Soft Tune")).toBeChecked();
  await expect(studio.menu("Key").locator("option:checked")).toHaveText("D♯ / E♭");
  await expect(studio.menu("Scale")).toHaveValue("minor");
});

test("a project from before there were sounds can be tuned", async ({ studio, page }) => {
  await studio.upload("Upload vocal", offKey);
  await expect.poll(() => studio.files("voices")).toHaveLength(1);
  const { id } = await studio.stored();
  await page.goto("/projects");
  await page.evaluate(async () => {
    const storage = await navigator.storage.getDirectory();
    await storage.removeEntry("voices", { recursive: true });
  });
  await studio.forget(id, ["key"]);

  await page.goto(`/studio?project=${id}`);
  await expect(studio.sound("Original")).toBeChecked();
  await studio.sound("Hard Tune").click();
  await expect(studio.menu("Key").locator("option:checked")).toHaveText("Nearest note");
  await studio.menu("Key").selectOption("C");
  const { wav } = await studio.export();
  expectNotes(notesOf(wav.channels[0]), C_MAJOR);
});

test("deleting a project deletes what was learned about its voice", async ({ studio, page }) => {
  await studio.upload("Upload vocal", offKey);
  await expect.poll(() => studio.files("voices")).toHaveLength(1);
  await page.goto("/projects");
  const projects = new Studio(page);
  await projects.button("Delete Scale").click();
  await projects.button("Delete project").click();
  await expect(page.getByText(/nothing here yet/i)).toBeVisible();
  expect(await projects.files("voices")).toEqual([]);
});
