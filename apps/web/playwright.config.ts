import { defineConfig } from "@playwright/test";
import { MICROPHONE_FILE } from "./e2e/create-microphone";

const PORT = 3123;

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/create-microphone",
  // Recording happens in real time, so tests that share a processor disturb each other's timing.
  workers: process.env.CI ? 2 : 4,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Set to "chrome" to test M4A where Chromium comes without an AAC decoder.
    channel: process.env.E2E_CHANNEL,
    permissions: ["microphone"],
    // Traces would show more, but take processor time from tests that record in real time.
    screenshot: "only-on-failure",
    launchOptions: {
      args: [
        // Lets the memory test clear garbage before it measures.
        "--js-flags=--expose-gc",
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${MICROPHONE_FILE}`,
      ],
    },
  },
  webServer: { command: `next start -p ${PORT}`, port: PORT, reuseExistingServer: false },
});
