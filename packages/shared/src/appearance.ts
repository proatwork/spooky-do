/**
 * A person's appearance (spec FR-016, FR-017, FR-023; data-model.md `user.theme`, `user.accent`).
 * This is the one list of values: the server's validation, the web app and the migration's CHECK
 * lists (kept in step by a test) all follow it.
 */
import { z } from "zod";

export const THEMES = ["light", "dark", "auto"] as const;
/** No red: it stays reserved for warnings and destructive actions (FR-021). */
export const ACCENTS = [
  "blue",
  "indigo",
  "violet",
  "rose",
  "orange",
  "green",
  "teal",
  "graphite",
] as const;

export type Theme = (typeof THEMES)[number];
export type Accent = (typeof ACCENTS)[number];

export const DEFAULT_THEME: Theme = "auto";
export const DEFAULT_ACCENT: Accent = "blue";

export const themeSchema = z.enum(THEMES);
export const accentSchema = z.enum(ACCENTS);

export const appearanceSchema = z.object({ theme: themeSchema, accent: accentSchema });
export type Appearance = z.infer<typeof appearanceSchema>;

export const DEFAULT_APPEARANCE: Appearance = { theme: DEFAULT_THEME, accent: DEFAULT_ACCENT };

/**
 * The product name when a deployment doesn't set `APP_NAME` (feature 002 FR-008a). The server
 * validates the setting; the web app falls back to this only when a page wasn't served by the
 * Worker, e.g. under plain `vite`.
 */
export const DEFAULT_APP_NAME = "PPM";
