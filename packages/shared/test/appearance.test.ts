import { describe, expect, it } from "vitest";
import {
  ACCENTS,
  accentSchema,
  appearanceSchema,
  DEFAULT_ACCENT,
  DEFAULT_APPEARANCE,
  DEFAULT_THEME,
  THEMES,
  themeSchema,
} from "../src";

describe("appearance values", () => {
  it("offers Light, Dark and Auto", () => {
    expect([...THEMES]).toEqual(["light", "dark", "auto"]);
  });

  it("offers the 8 spec presets and no red", () => {
    expect([...ACCENTS]).toEqual([
      "blue",
      "indigo",
      "violet",
      "rose",
      "orange",
      "green",
      "teal",
      "graphite",
    ]);
    expect(ACCENTS).not.toContain("red");
  });

  it("defaults to Auto and Blue", () => {
    expect(DEFAULT_THEME).toBe("auto");
    expect(DEFAULT_ACCENT).toBe("blue");
    expect(DEFAULT_APPEARANCE).toEqual({ theme: "auto", accent: "blue" });
  });

  it("accepts every listed value", () => {
    for (const theme of THEMES) expect(themeSchema.parse(theme)).toBe(theme);
    for (const accent of ACCENTS) expect(accentSchema.parse(accent)).toBe(accent);
  });

  it("refuses anything else", () => {
    for (const bad of ["", "Dark", "system", "red", null, 1]) {
      expect(themeSchema.safeParse(bad).success).toBe(false);
      expect(accentSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("parses a whole appearance", () => {
    expect(appearanceSchema.safeParse({ theme: "dark", accent: "teal" }).success).toBe(true);
    expect(appearanceSchema.safeParse({ theme: "dark" }).success).toBe(false);
  });
});
