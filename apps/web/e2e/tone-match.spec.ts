import { beat, joined, strength, sungNotes, toHz, writeWav } from "./audio";
import { expect, test, wavUpload } from "./studio";

const RATE = 48_000;
const upload = (name: string, samples: Float32Array) =>
  wavUpload(name, writeWav({ sampleRate: RATE, bitDepth: 16, channels: [samples] }));

const NOTE = 57;
const dull = { overtones: 40, dullness: 2.2 };
const bright = { overtones: 40, dullness: 1 };
const vocal = upload("Hook.wav", sungNotes([NOTE, NOTE], 1.5, RATE, dull));
const brightNotes = sungNotes([59, 62, 64], 1, RATE, bright);
const brightVoice = upload("Bright voice.wav", brightNotes);

/** How loud the high overtones of a note are against the low ones, in dB. */
function brightness(sound: Float32Array): number {
  const stretch = sound.subarray(0.2 * RATE, 1.2 * RATE);
  const power = (from: number, to: number) => {
    let sum = 0;
    for (let overtone = from; overtone <= to; overtone++)
      sum += strength(stretch, overtone * toHz(NOTE), RATE) ** 2;
    return sum;
  };
  return 10 * Math.log10(power(12, 24) / power(1, 4));
}

test("a dull voice takes on a bright one", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocal);
  await studio.pickSound("Natural");
  const { wav: before } = await studio.exportWav();
  await studio.match(brightVoice);
  const { wav: matched } = await studio.exportWav();
  expect(brightness(matched.channels[0]) - brightness(before.channels[0])).toBeGreaterThan(3);

  const row = await studio.unfold("Tone match");
  await expect(row).toContainText("Bright voice");
  await row.getByRole("slider", { name: "Amount" }).press("Home");
  await expect(row.getByRole("slider")).toHaveAttribute("aria-valuetext", "0%");
  const { wav: none } = await studio.exportWav();
  expect(brightness(none.channels[0])).toBeCloseTo(brightness(before.channels[0]), 1);
  await expect(page.getByText("Changed", { exact: true })).toBeHidden();
});

test("the match stays with the song from card to card, and Fun voices leave it out", async ({
  studio,
}) => {
  await studio.upload("Upload vocal", vocal);
  await studio.pickSound("Telephone");
  const { wav: before } = await studio.exportWav();
  const panel = await studio.adjust();
  await expect(panel).toContainText("Tone match works with Clean vocal and Tuned sounds.");
  await expect(panel.getByRole("button", { name: "Choose a recording" })).toBeHidden();

  await studio.pickSound("Natural");
  await studio.match(brightVoice);
  await studio.pickSound("Afro Glide");
  await expect(panel.getByRole("switch", { name: "Tone match" })).toBeChecked();
  await expect
    .poll(async () => Object.keys((await studio.stored()).vocal?.soundTones ?? {}))
    .toEqual(["natural", "afro-glide"]);
  await studio.pickSound("Telephone");
  await expect(panel.getByRole("switch", { name: "Tone match" })).toBeHidden();
  const { wav: after } = await studio.exportWav();
  expect(after).toEqual(before);
});

test("a match is still there after a reload, and the recording is not", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", vocal);
  await studio.pickSound("Natural");
  await studio.match(brightVoice);
  const row = await studio.unfold("Tone match");
  await row.getByRole("slider", { name: "Amount" }).press("End");
  const { wav: before } = await studio.exportWav();
  await expect.poll(async () => (await studio.stored()).toneMatch?.amount).toBe(1);

  await page.reload();
  await studio.unfold("Tone match");
  await expect(row).toContainText("Bright voice");
  await expect(row.getByRole("slider")).toHaveAttribute("aria-valuetext", "100%");
  const { wav: after } = await studio.exportWav();
  expect(after).toEqual(before);
  const { vocal: own } = await studio.stored();
  expect(await studio.files("audio")).toEqual([expect.stringContaining(own?.id ?? "")]);
  expect(await studio.files("voices")).toEqual([expect.stringContaining(own?.id ?? "")]);
});

test("a whole song is only used when asked for", async ({ studio, page }) => {
  const singing = sungNotes([57, 60, 62, 60], 1, RATE, bright);
  const silence = new Float32Array(RATE);
  const voice = joined(silence, singing, silence, singing);
  const music = beat(10, { root: 33, scale: "minor", tempo: 120 }, RATE);
  const song = upload(
    "Album.wav",
    music.map((sample, i) => 0.6 * (sample + voice[i])),
  );
  await studio.upload("Upload vocal", vocal);
  await studio.pickSound("Natural");
  const panel = await studio.adjust();
  await studio.pick("Choose a recording", song);
  const question = page.getByRole("alertdialog");
  await expect(question).toHaveAccessibleName("This sounds like a whole song");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByRole("button", { name: "Choose a recording" })).toBeFocused();
  expect((await studio.stored()).toneMatch).toBeNull();

  await studio.pick("Choose a recording", song);
  await question.getByRole("button", { name: "Use it anyway" }).click();
  await expect(panel.getByRole("button", { name: "Tone match" })).toBeFocused();
  await expect(panel).toContainText("Album");
});

test("a recording without a voice says so, and the old match stays", async ({ studio }) => {
  await studio.upload("Upload vocal", vocal);
  await studio.pickSound("Natural");
  await studio.match(brightVoice);
  const panel = await studio.adjust();
  const hiss = Float32Array.from({ length: 2 * RATE }, (_, i) => 0.05 * Math.sin(i * i * 0.7));
  for (const [file, problem] of [
    [
      upload("Fan.wav", hiss),
      "We couldn't hear a voice in “Fan”. Try a recording of one person singing.",
    ],
    [
      { name: "Notes.txt", mimeType: "text/plain", buffer: Buffer.from("no audio") },
      "We can't read audio from that file. Try a WAV, MP3 or M4A.",
    ],
  ] as const) {
    await studio.pick("Change", file);
    await expect(panel.getByRole("status").filter({ hasText: problem })).toBeVisible();
    await expect(panel.getByRole("group", { name: "Tone match" })).toContainText("Bright voice");
    await expect(panel.getByRole("switch", { name: "Tone match" })).toBeChecked();
  }
  await expect.poll(() => studio.files("audio")).toHaveLength(1);
});

test("the match can be used with the keyboard alone, and fits 360 px", async ({ studio, page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await studio.upload("Upload vocal", vocal);
  // From early on, as a key is quicker than the browser is to hand over its dialog.
  page.on("filechooser", (chooser) => {
    void chooser.setFiles(
      upload("A long name of a voice that nobody can read to the end.wav", brightNotes),
    );
  });
  await studio.pickSound("Natural");
  await studio.button("Adjust Natural").press("Enter");
  const panel = page.getByRole("dialog");
  const choose = panel.getByRole("button", { name: "Choose a recording" });
  await expect(panel).toBeFocused();
  // Past the buttons to close it, to play and to compare.
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  await expect(choose).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("button", { name: "Tone match" })).toBeFocused();
  await page.keyboard.press("Tab");
  const amount = panel.getByRole("slider", { name: "Amount" });
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute("aria-valuetext", "70%");
  await page.keyboard.press("ArrowRight");
  await expect(amount).toHaveAttribute("aria-valuetext", "71%");
  const widest = await panel.evaluate((element) =>
    Math.max(
      ...[element, ...element.querySelectorAll("*")].map(
        (part) => part.getBoundingClientRect().right,
      ),
    ),
  );
  expect(widest).toBeLessThanOrEqual(360);

  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Change", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(choose).toBeFocused();
});

test("leaving the panel calls off a match that is still being made", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocal);
  await studio.pickSound("Natural");
  const panel = await studio.adjust();
  await studio.pick(
    "Choose a recording",
    upload("Long.wav", sungNotes([57, 60, 62, 64], 30, RATE)),
  );
  await expect(panel.getByRole("progressbar")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(1);
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(studio.button("Record")).toBeEnabled();
  await expect.poll(() => studio.files("audio")).toHaveLength(1);
  expect((await studio.stored()).toneMatch).toBeNull();
});

test("a project from before opens and sounds the same", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocal);
  await studio.pickSound("Natural");
  const { wav: before } = await studio.exportWav();
  await expect.poll(async () => (await studio.stored()).presetId).toBe("natural");
  const { id } = await studio.stored();
  await page.goto("/projects");
  await studio.forget(id, ["toneMatch"]);
  await page.goto(`/studio?project=${id}`);
  await expect(studio.button("Play")).toBeEnabled();
  const { wav: after } = await studio.exportWav();
  expect(after).toEqual(before);
  await expect(studio.sound("Natural")).not.toHaveAccessibleDescription("Changed");
});

test("a recording that a closed tab left behind is gone at the next start", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", vocal);
  const files = (folderName: string) =>
    page.evaluate(async (name) => {
      const storage = await navigator.storage.getDirectory();
      const folder = await storage.getDirectoryHandle(name);
      const ids: string[] = [];
      for await (const id of folder.keys()) ids.push(id);
      return ids;
    }, folderName);
  const own = [await files("audio"), await files("voices")];
  await page.evaluate(async () => {
    const storage = await navigator.storage.getDirectory();
    for (const name of ["audio", "voices"]) {
      const folder = await storage.getDirectoryHandle(name);
      const file = await folder.getFileHandle("borrowed-1", { create: true });
      const writer = await file.createWritable();
      await writer.write("Somebody else's voice");
      await writer.close();
    }
  });
  // Until then it could belong to a tab that is just opening it.
  await page.waitForTimeout(10_500);
  await page.reload();
  await expect.poll(() => files("audio")).toEqual(own[0]);
  await expect.poll(() => files("voices")).toEqual(own[1]);
});
