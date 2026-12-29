import { getServices } from "@/lib/services";
import { clampNudge } from "../projects/project";
import { lockProject } from "../projects/project-lock";
import { readFormats } from "./export-formats";
import type { StudioDeps } from "./studio-store";

const NUDGE_KEY = "howlsai-last-nudge-ms";
const FORMATS_KEY = "howlsai-last-formats";
/** Browsers read a download after the click, so its address has to live on for a while. */
const DOWNLOAD_MS = 60_000;

export function createBrowserDeps(): StudioDeps {
  return {
    ...getServices(),
    lockProject,
    deviceSettings: {
      get lastNudgeMs() {
        return clampNudge(Number(localStorage.getItem(NUDGE_KEY)) || 0);
      },
      set lastNudgeMs(milliseconds) {
        localStorage.setItem(NUDGE_KEY, String(milliseconds));
      },
      get lastFormats() {
        return readFormats(localStorage.getItem(FORMATS_KEY));
      },
      set lastFormats(formats) {
        localStorage.setItem(FORMATS_KEY, JSON.stringify(formats));
      },
    },
    saveFile: (file, name) => {
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, DOWNLOAD_MS);
    },
    wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  };
}
