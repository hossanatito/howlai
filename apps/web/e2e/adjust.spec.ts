import type { Locator, Page } from "@playwright/test";
import { effects } from "@howlsai/engine";
import { likeness, noteAt, song, sungNotes, writeWav } from "./audio";
import { breaksInTone, framesHeard, heard, skipsAfter, tapOutput } from "./output";
import { expect, test, wavUpload, type Studio } from "./studio";

const RATE = 48_000;
const upload = (name: string, samples: Float32Array) =>
  wavUpload(name, writeWav({ sampleRate: RATE, bitDepth: 24, channels: [samples] }));
const tone = (seconds: number) =>
  Float32Array.from(
    { length: seconds * RATE },
    (_, i) => 0.25 * Math.sin((2 * Math.PI * 200 * i) / RATE),
  );

const switchOf = (panel: Locator, name: string) => panel.getByRole("switch", { name, exact: true });
/** The sound effects in the panel, from first to last. */
const chainOf = (panel: Locator) =>
  panel.getByRole("list").nth(1).getByRole("heading", { level: 4 }).allTextContents();
const loudest = (sound: Float32Array) =>
  sound.reduce((highest, sample) => Math.max(highest, Math.abs(sample)), 0);

test("a change is heard, marks the card, survives a reload and is in the file", async ({
  studio,
  page,
}) => {
  await tapOutput(page);
  await studio.open();
  const note = 57;
  await studio.upload("Upload vocal", upload("Note.wav", sungNotes([note], 20, RATE)));
  await studio.pickSound("Natural");
  await expect.poll(() => studio.files("voices")).toHaveLength(1);
  await studio.button("Play").click();
  await page.waitForTimeout(1_500);
  const before = await framesHeard(page);

  const pitch = await studio.unfold("Pitch");
  await switchOf(await studio.adjust(), "Pitch").click();
  await pitch.getByRole("slider", { name: "Pitch" }).press("End");
  await expect(pitch.getByRole("slider", { name: "Pitch" })).toHaveAttribute(
    "aria-valuetext",
    "+12 semitones",
  );
  await expect(studio.sound("Natural")).toHaveAccessibleDescription("Changed");
  await page.waitForTimeout(1_500);
  const { samples, sampleRate } = await heard(page);
  const output = Float32Array.from(samples);
  const heardAt = (frame: number) => noteAt(output, frame / sampleRate, sampleRate);
  expect(heardAt(before - 0.2 * sampleRate)).toBeCloseTo(note, 0);
  expect(heardAt(output.length - 0.5 * sampleRate)).toBeCloseTo(note + 12, 0);

  await expect.poll(async () => (await studio.stored()).edits.natural).toBeDefined();
  await page.reload();
  await expect(studio.sound("Natural")).toHaveAccessibleDescription("Changed");
  await studio.unfold("Pitch");
  await expect(pitch.getByRole("slider", { name: "Pitch" })).toHaveAttribute("aria-valuenow", "12");
  const { wav } = await studio.exportWav();
  expect(noteAt(wav.channels[0], 5, RATE)).toBeCloseTo(note + 12, 0);
});

test("each card keeps its own changes, and Reset only undoes one", async ({ studio, page }) => {
  await studio.upload("Upload vocal", upload("Hook.wav", song(3, RATE)));
  await studio.pickSound("Worship Hall");
  const { wav: untouched } = await studio.exportWav();
  const panel = await studio.adjust();
  await expect(panel.getByRole("button", { name: "Reset" })).toBeHidden();
  await (await studio.unfold("Reverb")).getByRole("slider", { name: "Mix" }).press("Home");
  // The page can be used meanwhile, and the panel follows.
  await studio.pickSound("Trap Upfront");
  await expect(panel.getByRole("heading", { level: 2 })).toHaveText("Trap Upfront");
  await switchOf(panel, "Compressor").click();
  await expect(studio.sound("Trap Upfront")).toHaveAccessibleDescription("Changed");
  await studio.pickSound("Worship Hall");
  await expect(studio.sound("Worship Hall")).toHaveAccessibleDescription("Changed");
  const mix = (await studio.unfold("Reverb")).getByRole("slider", { name: "Mix" });
  await expect(mix).toHaveAttribute("aria-valuetext", "0%");

  await panel.getByRole("button", { name: "Reset" }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toHaveAccessibleName("Put Worship Hall back to how it was?");
  await question.getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByRole("button", { name: "Reset" })).toBeFocused();
  await expect(mix).toHaveAttribute("aria-valuetext", "0%");
  await panel.getByRole("button", { name: "Reset" }).click();
  await question.getByRole("button", { name: "Reset" }).click();
  await expect(studio.sound("Worship Hall")).toHaveAccessibleDescription("Wide and far away");
  await expect(panel.getByRole("button", { name: "Reset" })).toBeHidden();
  await expect(panel).toBeFocused();
  await expect(studio.sound("Trap Upfront")).toHaveAccessibleDescription("Changed");
  const { wav: again } = await studio.exportWav();
  expect(again).toEqual(untouched);
});

test("effects can be switched off, moved, added and removed while playing", async ({ studio }) => {
  const { page } = studio;
  const { panel, from } = await playPastTheVoice(studio);
  const before = await chainOf(panel);
  await expect(switchOf(panel, "EQ")).toBeChecked();
  await switchOf(panel, "EQ").click();
  await expect(switchOf(panel, "EQ")).not.toBeChecked();
  await page.waitForTimeout(250);
  await studio.unfold(before[0]);
  await panel.getByRole("button", { name: "Later" }).click();
  await page.waitForTimeout(250);
  expect(await chainOf(panel)).toEqual([before[1], before[0], ...before.slice(2)]);
  await panel.getByRole("button", { name: "Add an effect" }).click();
  await panel.getByRole("button", { name: "Lo-fi" }).click();
  await page.waitForTimeout(250);
  expect((await chainOf(panel)).at(-1)).toBe("Lo-fi");
  await panel.getByRole("button", { name: "Remove" }).click();
  await page.waitForTimeout(250);
  expect(await chainOf(panel)).not.toContain("Lo-fi");
  await expectSteadyBeat(page, from);
});

test("dragging a control for three seconds does not interrupt the beat", async ({ studio }) => {
  const { page } = studio;
  const { from } = await playPastTheVoice(studio);
  const slider = (await studio.unfold("Reverb")).getByRole("slider", { name: "Size" });
  const handle = await slider.boundingBox();
  const track = await slider.locator("xpath=ancestor::*[@data-orientation][last()]").boundingBox();
  if (!handle || !track) throw new Error("The slider is not there.");
  const y = handle.y + handle.height / 2;
  await page.mouse.move(handle.x + handle.width / 2, y);
  await page.mouse.down();
  const start = Date.now();
  while (Date.now() - start < 3_000) {
    const swing = Math.sin((Date.now() - start) / 200);
    await page.mouse.move(track.x + track.width * (0.5 + 0.45 * swing), y);
  }
  await page.mouse.move(track.x + track.width / 2, y);
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuetext", "50%");
  await page.waitForTimeout(500);
  await expectSteadyBeat(page, from);
  await expect
    .poll(async () => {
      const { edits } = await studio.stored();
      return edits["worship-hall"]?.find(({ type }) => type === "reverb")?.params.size;
    })
    .toBe(50);
});

test("a chain with everything removed, and one with everything at its end, still work", async ({
  studio,
}) => {
  await studio.upload("Upload vocal", upload("Hook.wav", song(3, RATE)));
  const { wav: original } = await studio.exportWav();
  await studio.pickSound("Natural");
  const panel = await studio.adjust();
  const voice = ["Noise cleanup", "Gate", "Pitch"];
  for (const name of voice) {
    if (await switchOf(panel, name).isChecked()) await switchOf(panel, name).click();
  }
  for (const name of await chainOf(panel)) {
    await studio.unfold(name);
    await panel.getByRole("button", { name: "Remove" }).click();
  }
  expect(await chainOf(panel)).toEqual([]);
  await expect(panel.getByRole("button", { name: "Add an effect" })).toBeFocused();
  const { wav: bare } = await studio.exportWav();
  expect(likeness(original.channels[0], bare.channels[0])).toBeGreaterThan(0.999);

  for (const { name, stage } of effects.values()) {
    if (stage === "voice") continue;
    await panel.getByRole("button", { name: "Add an effect" }).click();
    await panel.getByRole("button", { name, exact: true }).click();
  }
  await expect(panel.getByRole("button", { name: "Add an effect" })).toBeHidden();
  for (const { name } of effects.values()) {
    if (!(await switchOf(panel, name).isChecked())) await switchOf(panel, name).click();
    const controls = await studio.unfold(name);
    for (const slider of await controls.getByRole("slider").all()) {
      if (await slider.isEnabled()) await slider.press("End");
    }
  }
  const { wav: extreme } = await studio.exportWav();
  for (const channel of extreme.channels) {
    expect(channel.every(Number.isFinite)).toBe(true);
    expect(loudest(channel)).toBeLessThan(10 ** (-0.9 / 20));
  }
  await studio.button("Play").click();
  const position = studio.slider("Playback position");
  await expect
    .poll(async () => Number(await position.getAttribute("aria-valuenow")))
    .toBeGreaterThanOrEqual(1);
  await expect(studio.message()).toBeHidden();
});

test("controls that do nothing right now cannot be set", async ({ studio }) => {
  await studio.upload("Upload vocal", upload("Hook.wav", song(2, RATE)));
  await studio.pickSound("Afro Snap");
  const pitch = await studio.unfold("Pitch");
  const slider = (name: string) => pitch.getByRole("slider", { name, exact: true });
  await expect(slider("Harmony 1 level")).toBeDisabled();
  await pitch.getByRole("combobox", { name: "Harmony 1" }).selectOption("Third above");
  await expect(slider("Harmony 1 level")).toBeEnabled();
  await expect(slider("Harmony 2 level")).toBeDisabled();
  await expect(slider("Speed")).toBeEnabled();
  await expect(slider("Keep vibrato")).toBeEnabled();
  await expect(slider("Buzz")).toBeDisabled();
  await pitch.getByRole("switch", { name: "Robot voice" }).click();
  await expect(slider("Speed")).toBeDisabled();
  await expect(slider("Keep vibrato")).toBeDisabled();
  await expect(slider("Buzz")).toBeEnabled();
  // The key belongs to the song, and has its own menu.
  await expect(pitch.getByRole("combobox")).toHaveCount(3);
});

test("the panel works with the keyboard alone, and gives the focus back", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", upload("Hook.wav", song(2, RATE)));
  await studio.pickSound("Worship Hall");
  await studio.button("Adjust Worship Hall").press("Enter");
  const panel = page.getByRole("dialog", { name: "Worship Hall" });
  await expect(panel).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Choose a recording" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(switchOf(panel, "Noise cleanup")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(switchOf(panel, "Noise cleanup")).not.toBeChecked();

  const eq = panel.getByRole("button", { name: "EQ", exact: true });
  await eq.press("Enter");
  const lowCut = panel.getByRole("group", { name: "Low cut" }).getByRole("slider");
  await page.keyboard.press("Tab");
  await expect(lowCut).toBeFocused();
  await expect(lowCut).toHaveAttribute("aria-valuetext", "90 Hz");
  await page.keyboard.press("ArrowRight");
  await expect(lowCut).not.toHaveAttribute("aria-valuetext", "90 Hz");

  const later = panel.getByRole("button", { name: "Later" });
  // The first one is about the match.
  const announcement = panel.getByRole("status").last();
  const count = (await chainOf(panel)).length;
  await later.focus();
  for (let place = 2; place <= count; place++) {
    await page.keyboard.press("Enter");
    await expect(announcement).toHaveText(`EQ is now ${place} of ${count}`);
    await expect(later).toBeFocused();
  }
  await expect(later).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  expect((await chainOf(panel)).at(-1)).toBe("EQ");
  await expect(later).toBeFocused();

  const [first, second] = await chainOf(panel);
  await studio.unfold(first);
  await panel.getByRole("button", { name: "Remove" }).press("Enter");
  await expect(panel.getByRole("button", { name: second, exact: true })).toBeFocused();
  await expect(announcement).toHaveText(`${first} removed`);
  await panel.getByRole("button", { name: "Add an effect" }).press("Enter");
  await panel.getByRole("button", { name: first, exact: true }).press("Enter");
  const added = panel.getByRole("button", { name: first, exact: true });
  await expect(added).toBeFocused();
  await expect(added).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(studio.button("Adjust Worship Hall")).toBeFocused();
});

test("the panel closes for the original, a recording and an import", async ({ studio, page }) => {
  const panel = page.getByRole("dialog");
  await studio.upload("Upload vocal", upload("Hook.wav", song(2, RATE)));
  await studio.pickSound("Natural");
  await studio.adjust();
  await studio.pickSound("Original");
  await expect(panel).toBeHidden();
  await expect(page.getByRole("button", { name: /^Adjust/ })).toBeHidden();
  await studio.pickSound("Natural");
  await expect(panel).toBeHidden();

  await studio.adjust();
  await studio.upload("Add beat", upload("Beat.wav", tone(2)));
  await expect(panel).toBeHidden();
  await studio.adjust();
  await studio.record();
  await studio.stop();
  await expect(studio.button("Adjust Natural")).toBeVisible();
  await expect(panel).toBeHidden();
});

test("the panel stays open when the beat is taken away", async ({ studio }) => {
  await studio.upload("Upload vocal", upload("Hook.wav", song(2, RATE)));
  await studio.upload("Add beat", upload("Beat.wav", tone(2)));
  await studio.pickSound("Natural");
  const panel = await studio.adjust();
  await studio.button("Remove beat").click();
  await expect(studio.button("Add beat")).toBeEnabled();
  await expect(panel).toBeVisible();
});

test("Escape in the project name does not close the panel", async ({ studio, page }) => {
  await studio.upload("Upload vocal", upload("Hook.wav", song(2, RATE)));
  await studio.pickSound("Natural");
  const panel = await studio.adjust();
  const name = page.getByRole("textbox", { name: "Project name" });
  await name.fill("Not this");
  await name.press("Escape");
  await expect(name).toHaveValue("Hook");
  await expect(panel).toBeVisible();
  await studio.button("Play").focus();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 640 } });

  test("the panel leaves the waveform in view and nothing is cut off", async ({ studio, page }) => {
    await studio.upload("Upload vocal", upload("Hook.wav", song(4, RATE)));
    await studio.pickSound("Worship Hall");
    const panel = await studio.adjust();
    const waveform = page.getByRole("region", { name: "Waveform" });
    await expect(waveform).toBeInViewport({ ratio: 1 });
    const inView = await Promise.all([waveform.boundingBox(), panel.boundingBox()]);
    const [stage, sheet] = inView.map((box) => box?.y ?? 0);
    await expect.poll(async () => (await panel.boundingBox())?.height).toBeCloseTo(422, 0);
    expect(sheet - stage).toBeGreaterThan(90);
    for (const { name } of effects.values()) {
      if (!(await switchOf(panel, name).isVisible())) continue;
      const controls = await studio.unfold(name);
      await expect(controls).toBeInViewport();
      const widest = await panel.evaluate((element) =>
        Math.max(...[element, ...element.querySelectorAll("*")].map((e) => e.scrollWidth)),
      );
      expect(widest, name).toBeLessThanOrEqual(360);
    }
    await panel.getByRole("button", { name: "Play" }).click();
    await expect(panel.getByRole("button", { name: "Pause" })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Hold for original" })).toBeVisible();
    // The whole page can still be reached above the panel.
    await studio.button("Export").focus();
    const button = await studio.button("Export").boundingBox();
    const top = await panel.boundingBox();
    expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual(top?.y ?? 0);
  });

  test("scrolling with a finger does not change a control", async ({ studio, page }) => {
    await studio.upload("Upload vocal", upload("Hook.wav", song(2, RATE)));
    await studio.pickSound("Worship Hall");
    const slider = (await studio.unfold("Reverb")).getByRole("slider", { name: "Length" });
    await slider.scrollIntoViewIfNeeded();
    const before = await slider.getAttribute("aria-valuetext");
    const box = await slider.boundingBox();
    if (!box) throw new Error("The slider is not there.");
    const y = box.y + box.height / 2;
    await swipe(page, { x: box.x - 60, y }, { x: box.x - 10, y });
    await swipe(page, { x: box.x - 60, y }, { x: box.x - 60, y: y - 80 });
    expect(await slider.getAttribute("aria-valuetext")).toBe(before);
    await expect.poll(async () => (await slider.boundingBox())?.y).toBeLessThan(box.y - 40);

    const now = await slider.boundingBox();
    const handle = { x: (now?.x ?? 0) + 12, y: (now?.y ?? 0) + 12 };
    await swipe(page, handle, { x: handle.x + 80, y: handle.y });
    expect(await slider.getAttribute("aria-valuetext")).not.toBe(before);
  });
});

/** Plays one word over a steady tone, up to where even the largest room is silent. */
async function playPastTheVoice(studio: Studio) {
  const { page } = studio;
  await tapOutput(page);
  await studio.open();
  await studio.upload("Upload vocal", upload("Word.wav", sungNotes([60], 0.5, RATE)));
  await studio.upload("Add beat", upload("Tone.wav", tone(40)));
  await studio.pickSound("Worship Hall");
  await studio.button("Play").click();
  const position = studio.slider("Playback position");
  const seconds = async () => Number(await position.getAttribute("aria-valuenow"));
  await expect.poll(seconds, { timeout: 15_000 }).toBeGreaterThanOrEqual(9);
  return { panel: await studio.adjust(), from: await framesHeard(page) };
}

/** The tone went on without a gap or a click since `from`. */
async function expectSteadyBeat(page: Page, from: number) {
  const { samples, skips } = await heard(page);
  const output = samples.slice(from);
  expect(output.length).toBeGreaterThan(RATE);
  expect(loudest(Float32Array.from(output))).toBeGreaterThan(0.1);
  expect({
    breaks: breaksInTone(output, 200),
    skips: skipsAfter(from, skips),
  }).toEqual({ breaks: [], skips: [] });
}

async function swipe(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const fingers = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) =>
    fingers.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
  await touch("touchStart", from);
  for (let step = 1; step <= 10; step++) {
    const share = step / 10;
    await touch("touchMove", {
      x: from.x + (to.x - from.x) * share,
      y: from.y + (to.y - from.y) * share,
    });
  }
  await touch("touchEnd");
}
