import { beat, noteAt, sungNotes, writeWav } from "./audio";
import { expect, fixture, test, wavUpload } from "./studio";

const RATE = 48_000;
const wavOf = (samples: Float32Array) =>
  writeWav({ sampleRate: RATE, bitDepth: 24, channels: [samples] });

const BEAT_SECONDS = 20;
const beatIn = (name: string, options: Parameters<typeof beat>[1]) =>
  wavUpload(`${name}.wav`, wavOf(beat(BEAT_SECONDS, options, RATE)));
const inAMinor = beatIn("Lagos night", { root: 33, scale: "minor", tempo: 104 });
const inFMinor = beatIn("Second idea", { root: 41, scale: "minor", tempo: 92 });
/** The same notes as A minor. */
const inCMajor = beatIn("Bright idea", { root: 36, scale: "major", tempo: 120 });

/** The notes of A minor, and how far off they are sung. Some are nearer to another note. */
const A_MINOR = [57, 59, 60, 62, 64, 65, 67, 69];
const ERRORS = [0.35, 0.35, -0.35, 0.6, 0.35, -0.35, 0.6, -0.6];
const NOTE_SECONDS = 0.5;
const singing = (cents = 0) =>
  wavUpload(
    "Scale.wav",
    wavOf(
      sungNotes(
        A_MINOR.map((note, index) => note + ERRORS[index] + cents / 100),
        NOTE_SECONDS,
        RATE,
      ),
    ),
  );

function expectNotes(sound: Float32Array, expected: readonly number[], within: number): void {
  expected.forEach((note, index) => {
    const heard = noteAt(sound, (index + 0.5) * NOTE_SECONDS, RATE);
    expect(Math.abs(heard - note), `note ${index}: ${heard}`).toBeLessThan(within);
  });
}

test("a beat sets the key and the tempo", async ({ studio, page }) => {
  await studio.upload("Upload vocal", singing());
  await studio.pickSound("Afro Snap");
  await studio.addBeat(inAMinor);
  await expect(page.getByText("from your beat")).toBeVisible();
  await expect(page.getByText("Listening to your beat")).toBeHidden();
  expect(await studio.key()).toBe("A minor");
  await expect(studio.tempo()).toHaveValue("104");

  await studio.button("Double tempo").click();
  await expect(studio.tempo()).toHaveValue("208");
  await expect(studio.button("Double tempo")).toBeDisabled();
  await studio.button("Half tempo").click();
  await studio.tempo().fill("92,5");
  await studio.tempo().press("Enter");
  await expect(studio.tempo()).toHaveValue("92.5");
  await studio.tempo().fill("fast");
  await studio.tempo().blur();
  await expect(studio.tempo()).toHaveValue("92.5");

  // Neither is there for a sound that has no use for it.
  await studio.pickSound("Telephone");
  await expect(studio.menu("Key")).toBeHidden();
  await expect(studio.tempo()).toBeHidden();
});

test("tuning uses the key of the beat", async ({ studio, page }) => {
  await studio.upload("Upload vocal", singing());
  await studio.tuneOnly();
  await studio.addBeat(inAMinor);
  await expect(page.getByText("from your beat")).toBeVisible();
  const { wav } = await studio.exportWav("Vocal only");
  expectNotes(wav.channels[0], A_MINOR, 0.1);
});

test("a beat between two notes is followed", async ({ studio, page }) => {
  const cents = 40;
  await studio.upload("Upload vocal", singing(cents));
  await studio.tuneOnly();
  await studio.addBeat(beatIn("Old tape", { root: 33, scale: "minor", tempo: 100, cents }));
  await expect(page.getByText(/a little higher than concert pitch/)).toBeVisible();
  const { wav } = await studio.exportWav("Vocal only");
  expectNotes(
    wav.channels[0],
    A_MINOR.map((note) => note + cents / 100),
    0.05,
  );
});

test("the echo of an exported word is in time with the beat", async ({ studio }) => {
  let seed = 1;
  const word = Float32Array.from({ length: 2 * RATE }, (_, frame) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return frame > RATE / 2 && frame < 0.54 * RATE ? seed / 2_147_483_647 - 0.5 : 0;
  });
  await studio.upload("Upload vocal", wavUpload("Tss.wav", wavOf(word)));
  await studio.pickSound("Afro Snap");
  await studio.addBeat(beatIn("Steady", { root: 33, scale: "minor", tempo: 100 }));
  const { wav } = await studio.exportWav("Vocal only");
  expect(echoSeconds(wav.channels[0])).toBeCloseTo(0.15, 3);

  const delay = await studio.unfold("Delay");
  await expect(delay.getByRole("slider", { name: "Time" })).toBeHidden();
  const length = delay.getByRole("combobox", { name: "Note length" });
  await expect(length.locator("option:checked")).toHaveText("Nearest (1/16)");
  await length.selectOption("1/8 triplet");
  await (await studio.adjust()).getByRole("button", { name: "Close" }).click();
  const { wav: triplet } = await studio.exportWav("Vocal only");
  expect(echoSeconds(triplet.channels[0])).toBeCloseTo(0.2, 3);

  await (await studio.unfold("Delay")).getByRole("switch", { name: "Follow the beat" }).click();
  await expect(delay.getByRole("slider", { name: "Time" })).toBeVisible();
  await expect(length).toBeHidden();
});

/** When a sound is most like itself again. */
function echoSeconds(sound: Float32Array): number {
  let best = { lag: 0, match: 0 };
  for (let lag = 0.1 * RATE; lag < 0.3 * RATE; lag++) {
    let match = 0;
    for (let i = 0.5 * RATE; i < 0.56 * RATE; i++) match += sound[i] * sound[i + lag];
    if (match > best.match) best = { lag, match };
  }
  return best.lag / RATE;
}

test("a picked key stays when the beat changes, and the new one is offered", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", singing());
  await studio.pickSound("Afro Snap");
  await studio.menu("Key").selectOption("A");
  await studio.menu("Scale").selectOption("Minor");
  const offer = page.getByText(/^Your new beat sounds like/);

  await studio.addBeat(inCMajor);
  await expect(studio.tempo()).toHaveValue("120");
  await expect(offer).toBeHidden();

  await studio.addBeat(inFMinor);
  await expect(offer).toHaveText("Your new beat sounds like F minor.");
  expect(await studio.key()).toBe("A minor");
  await studio.button("Keep A minor").click();
  await expect(offer).toBeHidden();
  expect(await studio.key()).toBe("A minor");
  await expect(page.getByRole("heading", { name: "Second idea" })).toBeFocused();

  await studio.addBeat(inFMinor);
  await studio.button("Use it").click();
  await expect(offer).toBeHidden();
  expect(await studio.key()).toBe("F minor");
  await expect(page.getByText("from your beat")).toBeHidden();
});

test("a note picked for the robot keeps the scale of the beat", async ({ studio }) => {
  await studio.upload("Upload vocal", singing());
  await studio.pickSound("Robot");
  await studio.addBeat(inAMinor);
  expect(await studio.key()).toBe("Nearest note");
  await studio.menu("Key").selectOption("A");
  expect(await studio.key()).toBe("A minor");
});

test("a corrected key and a typed tempo are still there after a reload", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", singing());
  await studio.pickSound("Afro Snap");
  await studio.addBeat(inAMinor);
  await studio.menu("Scale").selectOption("Major");
  await studio.tempo().fill("52");
  await studio.tempo().blur();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(studio.tempo()).toHaveValue("52");
  expect(await studio.key()).toBe("A major");
  await expect(page.getByText(/^Your new beat sounds like/)).toBeHidden();
  await expect(page.getByText("Listening to your beat")).toBeHidden();
});

test("the beat can be removed while the studio listens", async ({ studio, page }) => {
  const once = beat(BEAT_SECONDS, { root: 33, scale: "minor", tempo: 96 }, RATE);
  const long = new Float32Array(12 * once.length);
  for (let at = 0; at < long.length; at += once.length) long.set(once, at);
  const file = writeWav({ sampleRate: RATE, bitDepth: 16, channels: [long] });
  await studio.upload("Add beat", wavUpload("Long.wav", file));
  await expect(page.getByText("Listening to your beat")).toBeVisible();
  await studio.button("Remove beat").click();
  await expect(studio.button("Add beat")).toBeEnabled();
  await expect.poll(() => studio.files("audio")).toEqual([]);
  await expect(studio.message()).toBeHidden();
  expect((await studio.stored()).beat).toBeNull();
  await studio.addBeat(inAMinor);
  await expect(page.getByRole("heading", { name: "Lagos night" })).toBeVisible();
});

test("singing without a beat sets the key", async ({ studio, page }) => {
  const verse = [62, 64, 66, 69, 69, 67, 66, 64, 62, 66, 69, 71, 69, 67, 66, 64, 61, 62];
  const tune = sungNotes([...verse, ...verse], 0.4, RATE);
  await studio.upload("Upload vocal", wavUpload("Hum.wav", wavOf(tune)));
  await studio.pickSound("Afro Snap");
  await expect(page.getByText("from your singing")).toBeVisible();
  expect(await studio.key()).toBe("D major");
  await expect(studio.tempo()).toBeHidden();
  // The beat knows better.
  await studio.addBeat(inFMinor);
  await expect(page.getByText("from your beat")).toBeVisible();
  expect(await studio.key()).toBe("F minor");
  await studio.button("Remove beat").click();
  await expect(page.getByText("from your singing")).toBeVisible();
  expect(await studio.key()).toBe("D major");
});

test("a project from before sounds the same", async ({ studio, page }) => {
  await studio.upload("Upload vocal", singing());
  await studio.pickSound("Afro Snap");
  // Without a beat and with "Nearest note", tuning and echoes are what they always were.
  await studio.menu("Key").selectOption("Nearest note");
  const { file: before } = await studio.export({ format: "WAV" });

  await studio.addBeat(inFMinor);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const { id } = await studio.stored();
  await page.goto("/projects");
  await studio.forget(id, [
    ...["pickedKey", "pickedTempo", "offeredKey", "isHeard"],
    ...["beat.study", "vocal.sungKey"],
  ]);
  await page.goto(`/studio?project=${id}`);
  await expect(studio.menu("Key")).toBeEnabled();
  expect(await studio.key()).toBe("Nearest note");
  await expect(studio.tempo()).toHaveValue("");
  const { file: after } = await studio.export({ include: "Vocal only", format: "WAV" });
  expect(after.equals(before)).toBe(true);
  expect((await studio.stored()).beat).not.toHaveProperty("study");
});

test("a beat that says nothing leaves the choice to the singer", async ({ studio, page }) => {
  await studio.addBeat(fixture("song.mp3"));
  await expect(page.getByText(/^Not sure about the key/)).toBeVisible();
  await expect(studio.message()).toBeHidden();
});

test("key, tempo and offer work with the keyboard on a small phone", async ({ studio, page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await studio.upload("Upload vocal", singing());
  await studio.pickSound("Afro Snap");
  await studio.menu("Key").selectOption("A");
  await studio.addBeat(inFMinor);
  await expect(studio.button("Use it")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  for (const control of [studio.menu("Key"), studio.tempo(), studio.button("Half tempo")]) {
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }

  await studio.menu("Scale").focus();
  await page.keyboard.press("Tab");
  await expect(studio.tempo()).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("100");
  await page.keyboard.press("Escape");
  await expect(studio.tempo()).toHaveValue("92");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("100");
  await page.keyboard.press("Tab");
  await expect(studio.tempo()).toHaveValue("100");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(studio.tempo()).toHaveValue("200");

  await studio.button("Use it").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Second idea" })).toBeFocused();
  expect(await studio.key()).toBe("F minor");
});
