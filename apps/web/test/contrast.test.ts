/**
 * Spec FR-024 and SC-001: every text and control pairing meets its contrast level for all 8
 * accents in both themes (16 combinations), computed from the tokens in styles.css itself.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ACCENTS, type Accent } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { contrast, inSrgbGamut, parseOklch } from "./support/contrast";

/** Read from disk: Vitest empties CSS modules, `?raw` included. */
const css = readFileSync(resolve(import.meta.dirname, "../src/styles.css"), "utf8");

type Theme = "light" | "dark";
const THEMES: Theme[] = ["light", "dark"];

/** FR-024 levels. */
const BODY = 7;
const SECONDARY = 4.5;
const NON_TEXT = 3;

interface Rule {
  selectors: string[];
  decls: Record<string, string>;
}

/** Top-level rules only: tokens never live inside @layer, @media or @theme blocks. */
function topLevelRules(source: string): Rule[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") {
      if (depth === 0) {
        const header = text.slice(start, i).trim();
        const end = text.indexOf("}", i);
        const body = text.slice(i + 1, end);
        if (!header.startsWith("@") && !body.includes("{")) {
          const decls: Record<string, string> = {};
          for (const d of body.split(";")) {
            const m = /^\s*(--[\w-]+)\s*:\s*(.+?)\s*$/.exec(d);
            if (m) decls[m[1] as string] = m[2] as string;
          }
          rules.push({ selectors: header.split(",").map((s) => s.trim()), decls });
        }
      }
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) start = i + 1;
    } else if (ch === ";" && depth === 0) {
      start = i + 1;
    }
  }
  return rules;
}

/** Specificity of a selector that matches `<html data-theme data-accent>`, or -1. */
function matchSpecificity(selector: string, attrs: Record<string, string>): number {
  if (selector === ":root") return 1;
  const parts = [...selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)];
  if (parts.length === 0 || parts.map((p) => p[0]).join("") !== selector) return -1;
  for (const [, name, value] of parts) {
    const actual = attrs[name as string];
    if (actual === undefined || (value !== undefined && actual !== value)) return -1;
  }
  return parts.length;
}

const RULES = topLevelRules(css);

function tokens(theme: Theme, accent: Accent): (name: string) => string {
  const attrs = { "data-theme": theme, "data-accent": accent };
  const winners: Record<string, { spec: number; order: number; value: string }> = {};
  RULES.forEach((rule, order) => {
    const spec = Math.max(...rule.selectors.map((s) => matchSpecificity(s, attrs)));
    if (spec < 0) return;
    for (const [name, value] of Object.entries(rule.decls)) {
      const prev = winners[name];
      if (!prev || spec > prev.spec || (spec === prev.spec && order >= prev.order)) {
        winners[name] = { spec, order, value };
      }
    }
  });
  const resolve = (name: string): string => {
    const value = winners[`--${name}`]?.value;
    if (!value) throw new Error(`--${name} isn't defined for ${theme}/${accent}`);
    const ref = /^var\(--([\w-]+)\)$/.exec(value);
    return ref ? resolve(ref[1] as string) : value;
  };
  return resolve;
}

/** [foreground, background, minimum, what it is]. */
const PAIRINGS: [string, string, number, string][] = [
  ["ink", "surface", BODY, "body text"],
  ["ink", "surface-raised", BODY, "body text in the sidebar, menus and dialogs"],
  ["ink", "accent-soft", BODY, "the current nav item and selected rows"],
  ["ink", "notice", BODY, "notice banners"],
  ["ink", "line", BODY, "initials on an avatar without a photo"],
  ["accent-ink", "accent", BODY, "labels on accent buttons"],
  ["danger-ink", "danger", BODY, "labels on danger buttons"],
  ["accent", "surface", BODY, "links on the page"],
  ["danger", "surface", BODY, "error text on the page"],
  ["muted", "surface", SECONDARY, "secondary text"],
  ["muted", "surface-raised", SECONDARY, "secondary text in the sidebar, menus and dialogs"],
  ["muted", "accent-soft", SECONDARY, "secondary text on the current item"],
  ["muted", "notice", SECONDARY, "secondary text on notices"],
  ["accent", "surface-raised", SECONDARY, "links in menus and dialogs"],
  ["danger", "surface-raised", SECONDARY, "error text in dialogs"],
  ["focus", "surface", NON_TEXT, "the focus ring"],
  ["focus", "surface-raised", NON_TEXT, "the focus ring in the sidebar, menus and dialogs"],
  ["accent", "surface-raised", NON_TEXT, "the current-page marker in the sidebar"],
  ["line-strong", "surface", NON_TEXT, "control borders"],
  ["line-strong", "surface-raised", NON_TEXT, "control borders in dialogs"],
  ["ink", "surface-sunken", BODY, "column names and counts on the board"],
  ["muted", "surface-sunken", SECONDARY, "secondary text in board columns"],
  ["focus", "surface-sunken", NON_TEXT, "the focus ring in board columns"],
  ["line-strong", "surface-sunken", NON_TEXT, "control borders in board columns"],
];

describe("design token contrast (FR-024, SC-001)", () => {
  it("finds the token blocks", () => {
    expect(RULES.length).toBeGreaterThan(16);
  });

  for (const theme of THEMES) {
    for (const accent of ACCENTS) {
      it(`${theme} theme with ${accent}`, () => {
        const token = tokens(theme, accent);
        const failures: string[] = [];
        for (const [fg, bg, min, what] of PAIRINGS) {
          const ratio = contrast(token(fg), token(bg));
          if (ratio < min) failures.push(`${fg} on ${bg} (${what}): ${ratio.toFixed(2)} < ${min}`);
        }
        for (const name of new Set(
          PAIRINGS.flatMap((pairing) => pairing.slice(0, 2) as string[]),
        )) {
          if (!inSrgbGamut(parseOklch(token(name)))) failures.push(`${name} is outside sRGB`);
        }
        expect(failures).toEqual([]);
      });
    }
  }

  it("keeps the accent distinct from danger, so red stays reserved (FR-021)", () => {
    for (const theme of THEMES) {
      const danger = tokens(theme, "blue")("danger");
      for (const accent of ACCENTS) expect(tokens(theme, accent)("accent")).not.toBe(danger);
    }
  });
});
