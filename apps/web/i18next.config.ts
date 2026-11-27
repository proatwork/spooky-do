import { defineConfig } from "i18next-cli";

/**
 * `pnpm i18n:check` (research R18): every key used in the code must exist in the English
 * catalog, and the generated key types must be current. Unused keys are kept: several entries
 * mirror the spec's Communication table before the screen that shows them exists.
 */
export default defineConfig({
  locales: ["en"],
  extract: {
    input: ["src/**/*.{ts,tsx}"],
    output: "src/i18n/{{language}}.json",
    defaultNS: false,
    removeUnusedKeys: false,
    sort: false,
    indentation: 2,
  },
  types: {
    input: ["src/i18n/en.json"],
    output: "src/i18n/i18next.d.ts",
  },
});
