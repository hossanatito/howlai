import { defineConfig } from "vitest/config";

export default defineConfig({
  // Rendering audio is slow while other packages are tested too. This is for tests that hang.
  test: { testTimeout: 30_000 },
});
