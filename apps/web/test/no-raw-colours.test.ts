/**
 * Feature 002 contracts/ui-contract.md: screens use the design tokens (`bg-surface`, `text-ink`,
 * `bg-accent` …), never raw Tailwind palette classes, so every theme and accent applies everywhere
 * and stays contrast-checked (test/contrast.test.ts).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(import.meta.dirname, "../src");
const SOURCE_FILE = /\.(tsx?|css|html)$/;
const PALETTE =
  "white|black|gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const UTILITY =
  "bg|text|border|border-[trblxyse]|ring|ring-offset|outline|fill|stroke|from|via|to|divide|shadow|decoration|caret|placeholder|accent";
const RAW_COLOUR = new RegExp(
  `(?<![\\w-])(?:[\\w-]+:)*(?:${UTILITY})-(?:${PALETTE})(?:-\\d{2,3})?(?:/\\d+)?(?![\\w-])`,
  "g",
);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return SOURCE_FILE.test(entry.name) ? [path] : [];
  });
}

describe("colours", () => {
  it("recognises raw palette classes", () => {
    const sample = "bg-white hover:bg-gray-50 text-red-600 bg-black/30 border-t-gray-200";
    expect(sample.match(RAW_COLOUR)).toHaveLength(5);
    expect("bg-surface text-accent-ink bg-accent-soft border-line".match(RAW_COLOUR)).toBeNull();
  });

  it("are never literal colour values outside styles.css", () => {
    const LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/gi;
    const offenders = files(SRC)
      .filter((path) => !path.endsWith("styles.css"))
      .flatMap((path) =>
        (readFileSync(path, "utf8").match(LITERAL) ?? []).map(
          (value) => `${relative(SRC, path)}: ${value}`,
        ),
      );
    expect(offenders).toEqual([]);
  });

  it("are never raw Tailwind palette classes in apps/web/src", () => {
    const offenders = files(SRC).flatMap((path) =>
      (readFileSync(path, "utf8").match(RAW_COLOUR) ?? []).map(
        (cls) => `${relative(SRC, path)}: ${cls}`,
      ),
    );
    expect(offenders).toEqual([]);
  });
});
