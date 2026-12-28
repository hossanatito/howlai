import type { Page } from "@playwright/test";
import { song, writeWav } from "./audio";
import { expect, Studio, test, wavUpload } from "./studio";

const RATE = 48_000;
const vocal = wavUpload(
  "Hook.wav",
  writeWav({ sampleRate: RATE, bitDepth: 24, channels: [song(8, RATE)] }),
);
const beat = wavUpload(
  "Slow.wav",
  writeWav({ sampleRate: RATE, bitDepth: 16, channels: [song(10, RATE)] }),
);

/** Ends the page the hard way, as when a phone kills the browser. */
async function crash(page: Page): Promise<void> {
  const crashed = page.waitForEvent("crash");
  const session = await page.context().newCDPSession(page);
  void session.send("Page.crash").catch(() => undefined);
  await crashed;
}

async function reopen(page: Page, url: string): Promise<Studio> {
  const next = await page.context().newPage();
  await next.goto(url);
  return new Studio(next);
}

test("a project is as it was after closing the tab", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocal);
  await studio.upload("Add beat", beat);
  await studio.slider("Beat level").press("Home");
  await page.getByRole("switch", { name: "Mute beat" }).click();
  await page.getByRole("textbox", { name: "Project name" }).fill("Late night");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  const before = await studio.stored();
  expect(before).toMatchObject({ name: "Late night", beatGainDb: -30, beatMuted: true });
  await page.close();

  const list = await page.context().newPage();
  await list.goto("/projects");
  await list.getByRole("link", { name: /Late night/ }).click();
  const reopened = new Studio(list);
  await expect(reopened.button("Play")).toBeEnabled();
  expect(await reopened.stored()).toEqual(before);
  await reopened.button("Play").click();
  await expect(reopened.button("Pause")).toBeVisible();
});

test("a take survives a crash", async ({ studio, page }) => {
  await studio.record();
  await expect(page.getByRole("timer")).toHaveText("0:03");
  const url = page.url();
  await crash(page);
  const reopened = await reopen(page, url);
  await expect(reopened.page.getByText(/recording was cut off/i)).toBeVisible();
  const { wav } = await reopened.export();
  expect(wav.channels[0].length).toBeGreaterThan(1.9 * RATE);
});

for (const [choice, kept] of [
  ["old", 8 * RATE],
  ["new", 0],
] as const) {
  test(`after a crash during a retake, the ${choice} take can be kept`, async ({
    studio,
    page,
  }) => {
    await studio.upload("Upload vocal", vocal);
    await studio.record();
    await expect(page.getByRole("timer")).toHaveText("0:03");
    const url = page.url();
    await crash(page);
    const reopened = await reopen(page, url);
    const dialog = reopened.page.getByRole("alertdialog");
    await expect(dialog).toContainText("Which take do you want to keep?");
    await dialog.getByRole("button", { name: `Keep the ${choice} take` }).click();
    await expect(dialog).toBeHidden();
    const { vocal: stored, pendingTake } = await reopened.stored();
    expect(pendingTake).toBeNull();
    if (kept) expect(stored?.frames).toBe(kept);
    else expect(stored?.frames).toBeLessThan(5 * RATE);
    await reopened.button("Play").click();
    await expect(reopened.button("Pause")).toBeVisible();
  });
}

test("a project can only be open in one tab", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocal);
  await studio.export();
  const second = await reopen(page, page.url());
  await expect(second.page.getByRole("heading", { name: /open in another tab/i })).toBeVisible();

  await second.page.goto("/projects");
  await second.button("Delete Hook").click();
  await second.button("Delete project").click();
  await expect(second.page.getByRole("alert").filter({ hasText: /another tab/i })).toBeVisible();

  await page.close();
  await second.button("Delete Hook").click();
  await second.button("Delete project").click();
  await expect(second.page.getByText(/nothing here yet/i)).toBeVisible();
  const files = await second.page.evaluate(async () => {
    const storage = await navigator.storage.getDirectory();
    const names: string[] = [];
    for (const folder of ["audio", "exports"]) {
      for await (const name of (await storage.getDirectoryHandle(folder)).keys()) names.push(name);
    }
    return names;
  });
  expect(files).toEqual([]);
});

test("a deleted project says so", async ({ page }) => {
  await page.goto("/studio?project=gone");
  await expect(page.getByRole("heading", { name: "This project isn't here" })).toBeVisible();
});

test("playback follows the last thing that was pressed", async ({ studio }) => {
  await studio.upload("Upload vocal", vocal);
  const position = studio.slider("Playback position");
  for (let i = 0; i < 6; i++) {
    await studio.button("Play").click();
    await position.click({ position: { x: 100 + 60 * i, y: 40 } });
    await studio.button("Pause").click();
  }
  await position.press("Home");
  await studio.button("Play").click();
  await position.press("ArrowRight");
  await expect(position).toHaveAttribute("aria-valuenow", "6");
  await expect(studio.button("Pause")).toBeVisible();
  // It plays to the end, then goes back to the start.
  await expect(studio.button("Play")).toBeVisible();
  await expect(position).toHaveAttribute("aria-valuenow", "0");
});
