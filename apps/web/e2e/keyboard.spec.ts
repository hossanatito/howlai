import type { Page } from "@playwright/test";
import { song, writeWav } from "./audio";
import { expect, fixture, test, wavUpload } from "./studio";

const RATE = 48_000;
const vocal = wavUpload(
  "Hook.wav",
  writeWav({ sampleRate: RATE, bitDepth: 24, channels: [song(2, RATE)] }),
);

test("a question that is called off gives the focus back", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocal);
  await studio.button("Record").press("Enter");
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(studio.button("Record")).toBeFocused();
});

test("the button that opened a dialog can be reached and seen after it closed", async ({
  studio,
  page,
}) => {
  await studio.upload("Upload vocal", vocal);
  await studio.pickSound("Natural");
  for (const [name, dialog] of [
    ["Export", "Export"],
    ["Adjust Natural", "Natural"],
  ]) {
    await studio.button(name).press("Enter");
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(studio.button(name)).toBeFocused();
    await expect(studio.button(name)).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Shift+Tab");
    await expect(studio.button(name)).not.toBeFocused();
    await page.keyboard.press("Tab");
    await expect(studio.button(name)).toBeFocused();
  }
});

test("a dialog that closed does not take the focus back from where it went since", async ({
  studio,
  page,
}) => {
  const lateMs = 400;
  // On a busy phone, what should happen next can happen a good while later.
  await page.addInitScript((late) => {
    const start = window.setTimeout.bind(window);
    const setLateTimeout = (run: () => void, ms = 0) => start(run, ms === 0 ? late : ms);
    Object.assign(window, { setTimeout: setLateTimeout });
  }, lateMs);
  await studio.open();
  await studio.upload("Upload vocal", vocal);
  await studio.pickSound("Natural");
  for (const name of ["Record", "Export", "Adjust Natural"]) {
    const dialog = page.locator("[role=dialog], [role=alertdialog]");
    await studio.button(name).press("Enter");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(studio.button(name)).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.waitForTimeout(lateMs + 100);
    await expect(studio.button(name)).not.toBeFocused();
  }
});

test("messages can be read and closed on a small phone", async ({ studio, page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await studio.pick("Upload vocal", fixture("lyrics.mp3"));
  const message = page.getByRole("alert").filter({ hasText: /can't read audio/i });
  await expect(message).toBeInViewport();
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await overflow()).toBe(0);
  await message.getByRole("button").click();
  await expect(message).toBeHidden();
});

/** Presses a button with the keyboard. It makes way for something else, and something keeps the focus. */
async function pressAway(page: Page, name: string): Promise<void> {
  const button = page.getByRole("button", { name, exact: true });
  await button.press("Enter");
  await expect(button).toBeHidden();
  await expect(page.locator("body *:focus")).toHaveCount(1);
}

test("the focus is not lost when a button makes way for something else", async ({
  studio,
  page,
}) => {
  await pressAway(page, "Record");
  await expect(page.getByRole("timer")).toHaveText("0:01", { timeout: 15_000 });
  await page.keyboard.press("Tab");
  await expect(studio.button("Stop")).toBeFocused();
  await pressAway(page, "Stop");
  await expect(studio.button("Play")).toBeEnabled();

  await studio.upload("Add beat", vocal);
  await pressAway(page, "Remove beat");
  await studio.pick("Add beat", fixture("lyrics.mp3"));
  await pressAway(page, "Dismiss");

  await studio.button("Record").press("Enter");
  await pressAway(page, "Start recording");
  await pressAway(page, "Cancel");

  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.goto("/projects");
  await page.getByRole("button", { name: /^Delete/ }).press("Enter");
  await pressAway(page, "Delete project");
  await expect(page.getByText("Nothing here yet")).toBeVisible();
  await expect(page.locator("body *:focus")).toHaveCount(1);
});

test("the tab of a pack belongs to its cards", async ({ studio, page }) => {
  await studio.upload("Upload vocal", vocal);
  for (const pack of ["Clean vocal", "Tuned", "Fun voices"] as const) {
    await studio.pack(pack).click();
    await expect(page.getByRole("tabpanel", { name: pack, exact: true })).toBeVisible();
    const cards = await studio.pack(pack).getAttribute("aria-controls");
    await expect(page.locator(`[id="${cards ?? ""}"]`)).toBeVisible();
    // A space would make it two addresses.
    expect(cards).not.toContain(" ");
  }
});

test("links and buttons are large enough for a thumb", async ({ studio, page }) => {
  const sizes = () =>
    page.locator("a:visible, button:visible").evaluateAll((controls) =>
      controls.map((control) => {
        // Small buttons have a larger area around them that can be tapped.
        const around = getComputedStyle(control, "::after");
        const extra = around.position === "absolute" ? -2 * parseFloat(around.top) : 0;
        const name = control.getAttribute("aria-label") ?? control.textContent;
        return { name, height: control.getBoundingClientRect().height + (extra || 0) };
      }),
    );
  const expectLarge = async () => {
    expect((await sizes()).filter(({ height }) => height < 44)).toEqual([]);
  };
  await page.setViewportSize({ width: 360, height: 780 });
  await studio.upload("Upload vocal", vocal);
  await expectLarge();
  await expect(page.getByText("Saved", { exact: true })).toBeAttached();
  for (const path of ["/", "/licences", "/projects"]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expectLarge();
  }
});
