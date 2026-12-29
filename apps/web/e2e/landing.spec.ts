import { expect, test } from "@playwright/test";

test("the page is silent, asks nobody else for anything and does not load the engine", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => {
    for (const name of ["AudioContext", "Worker"] as const) {
      Object.defineProperty(globalThis, name, {
        value: function refuse() {
          throw new Error(`The landing page wants a ${name}`);
        },
      });
    }
  });
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));

  await page.goto("/");
  await page.getByRole("radio", { name: "Robot" }).click();
  await page.waitForLoadState("networkidle");

  expect(errors).toEqual([]);
  expect(requests.filter((url) => !url.startsWith(`${baseURL}/`))).toEqual([]);
  const scripts = requests.filter((url) => url.endsWith(".js"));
  expect(scripts.length).toBeGreaterThan(0);
  for (const script of scripts) {
    const text = await (await page.request.get(script)).text();
    expect(text, script).not.toMatch(/AudioWorklet|sweepAssets/);
  }
});

test("tapping a sound changes the howl", async ({ page }) => {
  await page.goto("/");
  const voices = page.getByTestId("howl").locator("path");
  const shape = () => voices.first().getAttribute("d");
  const sounds = page.getByRole("radiogroup", { name: "See what a sound does" });
  await expect(sounds.getByRole("radio")).toHaveText([
    "Original",
    "Afro Snap",
    "Worship Harmony",
    "Worship Hall",
    "Robot",
    "Deep Voice",
  ]);
  await expect(sounds.getByRole("radio", { name: "Original" })).toBeChecked();
  await expect(voices).toHaveCount(3);
  await expect(voices.nth(1)).toHaveCSS("opacity", "0");
  // Dashes are measured differently once the howl is stretched, and leave gaps on wide screens.
  await expect(voices.first()).toHaveCSS("stroke-dasharray", "none");
  const original = await shape();

  await sounds.getByRole("radio", { name: "Worship Harmony" }).click();
  await expect(voices.nth(1)).toHaveCSS("opacity", "1");
  await expect(voices.nth(2)).toHaveCSS("opacity", "1");
  expect(await shape()).not.toBe(original);

  await sounds.getByRole("radio", { name: "Original" }).click();
  await expect(voices.nth(1)).toHaveCSS("opacity", "0");
  expect(await shape()).toBe(original);
});

test("the way to the studio is in view on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  const studio = page.getByRole("link", { name: "Open the studio" });
  await expect(studio).toBeInViewport({ ratio: 1 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await overflow()).toBe(0);
  await studio.click();
  await expect(page.getByRole("button", { name: "Record" })).toBeVisible();
});

test("licences link to their full texts", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Licences" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Licences" })).toBeVisible();
  for (const [name, text] of [
    ["LAME", "GNU LIBRARY GENERAL PUBLIC LICENSE"],
    ["Mediabunny", "Mozilla Public License Version 2.0"],
    ["Anybody", "SIL OPEN FONT LICENSE Version 1.1"],
    ["Instrument Sans", "SIL OPEN FONT LICENSE Version 1.1"],
  ] as const) {
    const link = page.getByRole("link", { name: `Full licence of ${name}` });
    const answer = await page.request.get((await link.getAttribute("href")) ?? "");
    expect(answer.ok()).toBe(true);
    expect(await answer.text()).toContain(text);
  }
  for (const address of [
    "https://lame.sourceforge.io",
    "https://github.com/Vanilagy/mediabunny",
    "https://doi.org/10.5281/zenodo.4153506",
    "https://creativecommons.org/licenses/by-sa/4.0/legalcode",
  ]) {
    await expect(page.locator(`a[href="${address}"]`)).toBeVisible();
  }
});
