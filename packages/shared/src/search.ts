/**
 * The search query language (feature 010 research R2, constitution XV): free text plus filters
 * such as `assignee:me -label:bug due:<2026-12-01`. One parser for the API and the UI, so the
 * two can't drift. The server compiles the result to SQL; the web drives its chips with it.
 */
import { parseTaskRef, type TaskRef } from "./projects";

/** data-model.md "Shared constants". */
export const SEARCH_FILTER_KEYS = [
  "assignee",
  "status",
  "is",
  "priority",
  "label",
  "due",
  "created",
  "parent",
] as const;
export type SearchFilterKey = (typeof SEARCH_FILTER_KEYS)[number];

/** `is:` values; `in-progress` is accepted as `in_progress`. */
export const IS_VALUES = [
  "open",
  "done",
  "backlog",
  "todo",
  "in_progress",
  "cancelled",
  "archived",
] as const;
export type IsValue = (typeof IS_VALUES)[number];

/** Relative date words for `due:` and `created:` (plus `-Nd` and `+Nd`). */
export const RELATIVE_DATES = [
  "today",
  "tomorrow",
  "yesterday",
  "this-week",
  "next-week",
  "last-week",
  "overdue",
  "none",
] as const;

export const MAX_QUERY_LENGTH = 500;
export const MAX_QUERY_WORDS = 20;
/** Keeps a query's bound parameters well under D1's 100 (feature 010 review). */
export const MAX_QUERY_FILTERS = 20;
export const SEARCH_PAGE_SIZE = 25;
/** The deepest result a search pages to (research R3). */
export const MAX_SEARCH_RESULTS = 1000;
/** The palette waits this long after the last key before searching (research R9). */
export const SEARCH_DEBOUNCE_MS = 150;

/** Filters with a chip (spec FR-009); `parent:` and `created:` are typed only. */
export const CHIP_FILTERS = ["assignee", "status", "priority", "label", "due"] as const;

export type FilterOp = "=" | "<" | "<=" | ">" | ">=" | "..";

export interface SearchFilter {
  key: SearchFilterKey;
  op: FilterOp;
  value: string;
  /** The range's end, for `a..b`. */
  to?: string;
  negated: boolean;
  /** What was typed, for explanations. */
  raw: string;
}

export type ParseProblemCode = "unknown_filter" | "too_many_words" | "too_many_filters";

export interface ParseProblem {
  code: ParseProblemCode;
  raw: string;
}

export interface ParsedQuery {
  words: string[];
  filters: SearchFilter[];
  /** Set when the whole query is a task reference such as `ENG-42` (spec FR-007). */
  ref: TaskRef | null;
  problems: ParseProblem[];
}

const COMPARABLE: readonly SearchFilterKey[] = ["priority", "due", "created"];

/**
 * Splits on whitespace, keeping quoted runs together (quotes removed; an open quote runs to the
 * end). `leading` marks a token that began with a quote: `"a:b"` is text, not a filter.
 */
function tokens(text: string): { text: string; quoted: boolean; leading: boolean }[] {
  const out: { text: string; quoted: boolean; leading: boolean }[] = [];
  let current = "";
  let quoted = false;
  let leading = false;
  let inQuote = false;
  for (const ch of text) {
    if (ch === '"') {
      if (current === "" && !inQuote) leading = true;
      inQuote = !inQuote;
      quoted = true;
      continue;
    }
    if (!inQuote && /\s/.test(ch)) {
      if (current) out.push({ text: current, quoted, leading });
      current = "";
      quoted = false;
      leading = false;
      continue;
    }
    current += ch;
  }
  if (current) out.push({ text: current, quoted, leading });
  return out;
}

function parseValue(
  key: SearchFilterKey,
  value: string,
): Pick<SearchFilter, "op" | "value" | "to"> {
  if (!COMPARABLE.includes(key)) return { op: "=", value };
  const range = /^(.+?)\.\.(.+)$/.exec(value);
  if (range) return { op: "..", value: range[1] as string, to: range[2] as string };
  const cmp = /^(<=|>=|<|>)(.+)$/.exec(value);
  if (cmp) return { op: cmp[1] as FilterOp, value: cmp[2] as string };
  return { op: "=", value };
}

const isKey = (key: string): key is SearchFilterKey =>
  (SEARCH_FILTER_KEYS as readonly string[]).includes(key);

/** Parses what the person typed (research R2). Never throws. */
export function parseQuery(input: string): ParsedQuery {
  const text = input.trim();
  const words: string[] = [];
  const filters: SearchFilter[] = [];
  const problems: ParseProblem[] = [];
  const parts = tokens(text);
  const only = parts.length === 1 ? parts[0] : undefined;
  const ref = only && !only.quoted ? parseTaskRef(only.text) : null;
  if (ref) return { words: [], filters: [], ref, problems };

  for (const part of parts) {
    const match = /^(-?)([a-zA-Z]+):(.*)$/s.exec(part.text);
    if (match && !part.leading) {
      const [, minus, rawKey, rawValue] = match as unknown as [string, string, string, string];
      const key = rawKey.toLowerCase();
      if (!isKey(key)) {
        problems.push({ code: "unknown_filter", raw: part.text });
        continue;
      }
      if (rawValue === "") continue;
      let value = rawValue;
      if (key === "is") value = value.toLowerCase().replace("-", "_");
      filters.push({
        key,
        negated: minus === "-",
        raw: part.text,
        ...parseValue(key, value),
      });
      continue;
    }
    for (const word of part.text.split(/[^\p{L}\p{N}_]+/u)) {
      if (word) words.push(word);
    }
  }
  if (filters.length > MAX_QUERY_FILTERS) {
    problems.push({
      code: "too_many_filters",
      raw: filters
        .slice(MAX_QUERY_FILTERS)
        .map((f) => f.raw)
        .join(" "),
    });
    filters.length = MAX_QUERY_FILTERS;
  }
  if (words.length > MAX_QUERY_WORDS) {
    problems.push({ code: "too_many_words", raw: words.slice(MAX_QUERY_WORDS).join(" ") });
    words.length = MAX_QUERY_WORDS;
  }
  return { words, filters, ref: null, problems };
}

function quote(value: string): string {
  return /[\s"]/.test(value) ? `"${value.replaceAll('"', "")}"` : value;
}

/** One filter as text, e.g. `-status:"In review"` or `due:<2026-12-01`. */
export function filterText(filter: Omit<SearchFilter, "raw">): string {
  const value =
    filter.op === ".."
      ? `${filter.value}..${filter.to ?? ""}`
      : filter.op === "="
        ? filter.value
        : `${filter.op}${filter.value}`;
  return `${filter.negated ? "-" : ""}${filter.key}:${quote(value)}`;
}

/** The query back as text: words first, then filters (spec FR-009 keeps chips and text in step). */
export function serializeQuery(query: Pick<ParsedQuery, "words" | "filters">): string {
  return [...query.words, ...query.filters.map(filterText)].join(" ");
}

/** The plain (not negated, `=`) values of one filter: what its chip shows as chosen. */
export function chipValues(query: ParsedQuery, key: SearchFilterKey): string[] {
  return query.filters
    .filter((f) => f.key === key && !f.negated && f.op === "=")
    .map((f) => f.value);
}

/**
 * The text with `key`'s plain values replaced by `values` (a chip's choice). Negated and compared
 * filters of that key, and everything else typed, stay as they were.
 */
export function withChipValues(text: string, key: SearchFilterKey, values: string[]): string {
  const query = parseQuery(text);
  if (query.ref)
    return values.length > 0
      ? `${text} ${values.map((v) => `${key}:${quote(v)}`).join(" ")}`
      : text;
  const kept = query.filters.filter((f) => !(f.key === key && !f.negated && f.op === "="));
  const added = values.map((value) => ({ key, op: "=" as const, value, negated: false, raw: "" }));
  return serializeQuery({ words: query.words, filters: [...kept, ...added] });
}
