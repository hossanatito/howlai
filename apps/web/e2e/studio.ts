import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { presets, type Pack } from "@howlsai/presets";
import type { Project } from "../src/features/projects/project";
import { readWav, type Wav } from "./audio";

type PickButton = "Upload vocal" | "Add beat" | "Change beat" | "Choose a recording" | "Change";
type Upload = string | { name: string; mimeType: string; buffer: Buffer };

interface ExportChoice {
  readonly include?: "Vocal + beat" | "Vocal only";
  readonly format?: "MP3" | "M4A" | "WAV";
}

/** The studio as a person uses it. */
export class Studio {
  constructor(readonly page: Page) {}

  readonly button = (name: string) => this.page.getByRole("button", { name, exact: true });
  readonly slider = (name: string) => this.page.getByRole("slider", { name });
  readonly message = () =>
    this.page
      .getByRole("main")
      .locator("[role=alert], [role=status]")
      .filter({ has: this.button("Dismiss") });
  readonly sound = (name: string) => this.page.getByRole("radio", { name, exact: true });
  readonly pack = (name: Pack) => this.page.getByRole("tab", { name });
  readonly menu = (name: string) => this.page.getByRole("combobox", { name, exact: true });
  readonly tempo = () => this.page.getByRole("textbox", { name: "Tempo" });
  readonly voiceStatus = () => this.page.getByText("Getting to know your voice");

  async open(): Promise<void> {
    await this.page.goto("/studio");
    await expect(this.button("Record")).toBeEnabled();
  }

  async pick(button: PickButton, file: Upload): Promise<void> {
    const chooser = this.page.waitForEvent("filechooser");
    await this.button(button).click();
    await (await chooser).setFiles(file);
  }

  async upload(button: "Upload vocal" | "Add beat", file: Upload): Promise<void> {
    await this.pick(button, file);
    await expect(this.button("Record")).toBeEnabled();
  }

  /** Adds a beat, or changes it, and waits until the studio has listened to it. */
  async addBeat(file: Upload): Promise<void> {
    const isFirst = await this.button("Add beat").isVisible();
    const before = isFirst ? undefined : (await this.stored()).beat?.id;
    await this.pick(isFirst ? "Add beat" : "Change beat", file);
    // Until there is audio, nothing is stored.
    await this.page.waitForURL(/project=/);
    const isHeard = async () => {
      const { beat } = await this.stored();
      return beat?.id !== before && beat?.study !== undefined;
    };
    await expect.poll(isHeard).toBe(true);
  }

  /** The key in the menus, as in "A minor". */
  async key(): Promise<string> {
    const root = await this.menu("Key").locator("option:checked").textContent();
    const scale = this.menu("Scale");
    return (await scale.isVisible()) ? `${root} ${await scale.inputValue()}` : `${root}`;
  }

  /** Opens the pack that a sound is in, and taps its card. */
  async pickSound(name: string): Promise<void> {
    const sound = presets.find((preset) => preset.name === name);
    // The original is in every pack.
    if (sound?.pack) await this.pack(sound.pack).click();
    await this.sound(name).click();
  }

  /** The panel that adjusts the chosen sound, opened if it is not. */
  async adjust(): Promise<Locator> {
    const panel = this.page.getByRole("dialog");
    if (!(await panel.isVisible()))
      await this.page.getByRole("button", { name: /^Adjust/ }).click();
    await expect(panel).toBeVisible();
    return panel;
  }

  /** Unfolds an effect in the panel, and returns its controls. */
  async unfold(effect: string): Promise<Locator> {
    const name = (await this.adjust()).getByRole("button", { name: effect, exact: true });
    if ((await name.getAttribute("aria-expanded")) === "false") await name.click();
    return this.page.getByRole("group", { name: effect, exact: true });
  }

  /** Matches the tone of a recording, and waits until it can be heard. */
  async match(file: Upload): Promise<void> {
    const panel = await this.adjust();
    await this.pick("Choose a recording", file);
    await expect(panel.getByRole("switch", { name: "Tone match" })).toBeChecked();
    await expect
      .poll(async () => {
        const { presetId, vocal } = await this.stored();
        return vocal?.soundTones?.[presetId] !== undefined;
      })
      .toBe(true);
  }

  /** Leaves nothing of a sound but its hard tuning, so that notes can be measured. */
  async tuneOnly(): Promise<void> {
    await this.pickSound("Afro Snap");
    const panel = await this.adjust();
    await panel.getByRole("switch", { name: "Gate", exact: true }).click();
    const chain = panel.getByRole("list").nth(1).getByRole("heading", { level: 4 });
    for (const effect of await chain.allTextContents()) {
      await this.unfold(effect);
      await panel.getByRole("button", { name: "Remove" }).click();
    }
    await expect(chain).toHaveCount(0);
    await panel.getByRole("button", { name: "Close" }).click();
  }

  /** Starts a take and waits until it is running. */
  async record(): Promise<void> {
    await this.button("Record").click();
    const confirm = this.button("Start recording");
    if (await confirm.isVisible()) await confirm.click();
    await expect(this.page.getByRole("timer")).toHaveText(/0:0[1-9]/, { timeout: 15_000 });
  }

  async stop(): Promise<void> {
    await this.button("Stop").click();
    await expect(this.button("Play")).toBeEnabled();
  }

  /** Exports, with what the dialog suggests for everything that is left out here. */
  async export({ include, format }: ExportChoice = {}): Promise<{ name: string; file: Buffer }> {
    const download = this.page.waitForEvent("download");
    await this.startExport({ include, format });
    const finished = await download;
    return { name: finished.suggestedFilename(), file: await readFile(await finished.path()) };
  }

  async exportWav(include?: ExportChoice["include"]): Promise<{ name: string; wav: Wav }> {
    const { name, file } = await this.export({ include, format: "WAV" });
    return { name, wav: readWav(file) };
  }

  async startExport({ include, format }: ExportChoice): Promise<void> {
    await this.button("Export").click();
    for (const choice of [include, format]) {
      if (choice) await this.page.getByRole("radio", { name: choice, exact: true }).click();
    }
    await this.page
      .getByRole("dialog")
      .getByRole("button", { name: /^Export/ })
      .click();
  }

  /** The names of the files the app keeps in one of its folders. */
  files(folder: "audio" | "exports" | "voices"): Promise<string[]> {
    return this.page.evaluate(async (name) => {
      const storage = await navigator.storage.getDirectory();
      const names: string[] = [];
      for await (const file of (await storage.getDirectoryHandle(name)).keys()) names.push(file);
      return names;
    }, folder);
  }

  /** What is stored about the project in the address. */
  stored(): Promise<Project> {
    return this.page.evaluate(async () => {
      const id = new URLSearchParams(location.search).get("project") ?? "";
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("howlsai");
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(new Error("The database did not open"));
        };
      });
      return new Promise((resolve) => {
        const request = database.transaction("projects").objectStore("projects").get(id);
        request.onsuccess = () => {
          database.close();
          resolve(request.result as Project);
        };
      });
    });
  }

  /** Makes a project look like one from an older version, which did not have fields like "vocal.loudness". */
  forget(projectId: string, fields: readonly string[]): Promise<void> {
    return this.page.evaluate(
      async ([id, paths]) => {
        type Fields = Record<string, unknown>;
        const database = await new Promise<IDBDatabase>((resolve) => {
          const request = indexedDB.open("howlsai");
          request.onsuccess = () => {
            resolve(request.result);
          };
        });
        const projects = database.transaction("projects", "readwrite").objectStore("projects");
        await new Promise<void>((resolve) => {
          projects.get(id).onsuccess = ({ target }) => {
            const project = (target as IDBRequest<Fields>).result;
            for (const path of paths) {
              const names = path.split(".");
              const last = names.pop() ?? "";
              const owner = names.reduce((object, name) => object[name] as Fields, project);
              Reflect.deleteProperty(owner, last);
            }
            projects.put(project).onsuccess = () => {
              resolve();
            };
          };
        });
        database.close();
      },
      [projectId, fields] as const,
    );
  }
}

/** Every test fails if the app crashes or talks to anyone but its own server. */
export const test = base.extend<{ studio: Studio }>({
  context: async ({ context, baseURL }, use) => {
    const problems: string[] = [];
    context.on("request", (request) => {
      const { origin, protocol } = new URL(request.url());
      if (origin !== baseURL && protocol !== "blob:" && protocol !== "data:") {
        problems.push(`Request to ${request.url()}`);
      }
    });
    context.on("weberror", (error) => problems.push(`Crash: ${error.error().message}`));
    await use(context);
    expect(problems).toEqual([]);
  },
  studio: async ({ page }, use) => {
    const studio = new Studio(page);
    await studio.open();
    await use(studio);
  },
});

export { expect };

export function fixture(name: string): string {
  return path.join(import.meta.dirname, "fixtures", name);
}

export function wavUpload(name: string, buffer: Buffer): Upload {
  return { name, mimeType: "audio/wav", buffer };
}
