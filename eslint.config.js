import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

const forbidFrameworks = {
  group: ["react", "react-dom", "react/*", "next", "next/*"],
  message: "The engine is framework-free: the native app reuses it.",
};

export default defineConfig(
  globalIgnores(["**/node_modules/", "**/.next/", "**/next-env.d.ts", "**/test-results/"]),
  js.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    files: ["packages/engine/src/**/*.{ts,js}"],
    rules: { "no-restricted-imports": ["error", { patterns: [forbidFrameworks] }] },
  },
  {
    files: ["packages/engine/src/core/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            forbidFrameworks,
            { regex: "^(?![.]/)", message: "The engine core imports nothing outside itself." },
          ],
        },
      ],
    },
  },
  {
    // One folder down, "../" is still inside the core.
    files: ["packages/engine/src/core/*/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            forbidFrameworks,
            {
              regex: "^(?![.]/|[.][.]/(?![.]))",
              message: "The engine core imports nothing outside itself.",
            },
          ],
        },
      ],
    },
  },
  {
    // Type checking (checkJs) already covers undefined names in the worklets.
    files: ["packages/engine/src/web/worklets/**/*.js"],
    rules: { "no-undef": "off" },
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended, nextPlugin.configs["core-web-vitals"]],
    settings: { next: { rootDir: "apps/web" } },
  },
);
