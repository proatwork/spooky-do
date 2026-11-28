/**
 * Part of `pnpm i18n:check` (constitution XIII, research R18): every quoted sentence in a spec's
 * Communication table must exist in a translation catalog. `{placeholder}` in the spec matches
 * `{{placeholder}}` in the catalog, and catalog placeholders also match the spec's concrete
 * examples (e.g. "Deactivate Ana?" matches "Deactivate {{name}}?").
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SPECS_DIR = "specs";
const CATALOGS = ["apps/web/src/i18n/en.json", "apps/server/src/i18n/en.json"];

function flatten(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) flatten(v, out);
  return out;
}

function catalogPattern(value: string): RegExp {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped.replace(/\\\{\\\{[^}]+\\\}\\\}/g, ".+")}$`);
}

function communicationQuotes(spec: string): string[] {
  const section = spec.split(/^## Communication.*$/m)[1]?.split(/^## /m)[0];
  if (!section) return [];
  const rows = section.split("\n").filter((l) => l.startsWith("|") && !/^\|\s*-/.test(l));
  const quotes: string[] = [];
  for (const row of rows.slice(1)) {
    const wording = row.split("|").at(-2) ?? "";
    // A quote may contain escaped quotes, e.g. "renamed this to \"{new}\"".
    for (const m of wording.matchAll(/"((?:[^"\\]|\\.)+)"/g)) {
      quotes.push((m[1] as string).replace(/\\"/g, '"'));
    }
  }
  return quotes;
}

const values = CATALOGS.flatMap((p) => flatten(JSON.parse(readFileSync(p, "utf8"))));
/** A value that is only placeholders (such as "{{appName}}") would match every quote. */
const hasLiteralText = (value: string) => value.replace(/\{\{[^}]+\}\}/g, "").trim().length > 0;
const patterns = values.filter(hasLiteralText).map(catalogPattern);
const missing: string[] = [];

for (const dir of readdirSync(SPECS_DIR)) {
  const path = join(SPECS_DIR, dir, "spec.md");
  let spec: string;
  try {
    spec = readFileSync(path, "utf8");
  } catch {
    continue;
  }
  for (const quote of communicationQuotes(spec)) {
    const asCatalog = quote.replace(/\{([^}]+)\}/g, "{{$1}}");
    const found = values.includes(asCatalog) || patterns.some((re) => re.test(quote));
    if (!found) missing.push(`${path}: "${quote}"`);
  }
}

if (missing.length > 0) {
  console.error(
    `Communication wording missing from the translation catalogs:\n  ${missing.join("\n  ")}`,
  );
  process.exit(1);
}
console.log("Communication tables match the translation catalogs.");
