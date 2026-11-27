/**
 * data-model.md: the migration's CHECK lists for `user.theme` and `user.accent` must equal the
 * shared `THEMES` and `ACCENTS`, the one source the server and web app validate with.
 */
import { ACCENTS, DEFAULT_ACCENT, DEFAULT_THEME, THEMES } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0002_appearance.sql?raw";

function column(name: string): { values: string[]; defaultValue: string | undefined } {
  const match = new RegExp(
    `add column "${name}" text not null default '([^']+)'\\s+check \\("${name}" in \\(([^)]*)\\)\\)`,
  ).exec(migration);
  if (!match) throw new Error(`No CHECK for user.${name} in 0002_appearance.sql`);
  const values = [...(match[2] as string).matchAll(/'([^']+)'/g)].map((m) => m[1] as string);
  return { values, defaultValue: match[1] };
}

describe("0002_appearance.sql", () => {
  it("allows exactly the shared themes, defaulting to Auto", () => {
    const { values, defaultValue } = column("theme");
    expect(values).toEqual([...THEMES]);
    expect(defaultValue).toBe(DEFAULT_THEME);
  });

  it("allows exactly the shared accents, defaulting to Blue", () => {
    const { values, defaultValue } = column("accent");
    expect(values).toEqual([...ACCENTS]);
    expect(defaultValue).toBe(DEFAULT_ACCENT);
  });
});
