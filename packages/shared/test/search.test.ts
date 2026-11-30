import { describe, expect, it } from "vitest";
import {
  chipValues,
  MAX_QUERY_WORDS,
  parseQuery,
  serializeQuery,
  withChipValues,
} from "../src/search";

describe("parseQuery (feature 010 research R2)", () => {
  it("splits free text into words, ignoring punctuation and FTS syntax", () => {
    expect(parseQuery('  Laptop  setup, "for Ana" (NEAR*) ').words).toEqual([
      "Laptop",
      "setup",
      "for",
      "Ana",
      "NEAR",
    ]);
    expect(parseQuery('"unclosed quote AND OR').words).toEqual(["unclosed", "quote", "AND", "OR"]);
    expect(parseQuery("café ünïcode").words).toEqual(["café", "ünïcode"]);
  });

  it("reads filters, quoted values, negation and letter case of keys", () => {
    const q = parseQuery('assignee:me -label:bug Status:"In review" is:In-Progress');
    expect(q.filters.map((f) => [f.key, f.value, f.negated])).toEqual([
      ["assignee", "me", false],
      ["label", "bug", true],
      ["status", "In review", false],
      ["is", "in_progress", false],
    ]);
    expect(q.words).toEqual([]);
  });

  it("reads comparisons and ranges for priority and dates only", () => {
    const q = parseQuery("priority:>=high due:<2026-12-01 created:2026-01-01..2026-02-01 label:<x");
    expect(q.filters.map((f) => [f.key, f.op, f.value, f.to])).toEqual([
      ["priority", ">=", "high", undefined],
      ["due", "<", "2026-12-01", undefined],
      ["created", "..", "2026-01-01", "2026-02-01"],
      ["label", "=", "<x", undefined],
    ]);
  });

  it("treats a query that is only a task reference as a jump", () => {
    expect(parseQuery(" onb-42 ").ref).toEqual({ key: "ONB", number: 42 });
    expect(parseQuery("ONB-42 laptop").ref).toBeNull();
    expect(parseQuery('"ONB-42"').ref).toBeNull();
  });

  it("explains unknown filters and keeps going", () => {
    const q = parseQuery("labl:bug laptop");
    expect(q.problems).toEqual([{ code: "unknown_filter", raw: "labl:bug" }]);
    expect(q.words).toEqual(["laptop"]);
  });

  it("keeps a quoted key:value as text", () => {
    const q = parseQuery('"label:bug"');
    expect(q.filters).toEqual([]);
    expect(q.words).toEqual(["label", "bug"]);
  });

  it("searches only the first 20 words, and says so", () => {
    const q = parseQuery(Array.from({ length: MAX_QUERY_WORDS + 3 }, (_, i) => `w${i}`).join(" "));
    expect(q.words).toHaveLength(MAX_QUERY_WORDS);
    expect(q.problems[0]?.code).toBe("too_many_words");
  });

  it("uses only the first 20 filters, and says so", () => {
    const q = parseQuery(Array.from({ length: 25 }, (_, i) => `label:l${i}`).join(" "));
    expect(q.filters).toHaveLength(20);
    expect(q.problems[0]).toEqual({
      code: "too_many_filters",
      raw: "label:l20 label:l21 label:l22 label:l23 label:l24",
    });
  });

  it("ignores an empty filter value", () => {
    expect(parseQuery("label: laptop").filters).toEqual([]);
  });
});

describe("serializeQuery and chips (spec FR-009)", () => {
  it("round-trips, quoting values with spaces", () => {
    const text = 'laptop -label:bug status:"In review" due:<2026-12-01 priority:high..urgent';
    expect(serializeQuery(parseQuery(text))).toBe(text);
  });

  it("replaces a chip's plain values and keeps negated and compared ones", () => {
    const text = "laptop label:bug -label:ui due:<2026-12-01 due:today";
    expect(chipValues(parseQuery(text), "label")).toEqual(["bug"]);
    expect(withChipValues(text, "label", ["Design", "In review"])).toBe(
      'laptop -label:ui due:<2026-12-01 due:today label:Design label:"In review"',
    );
    expect(withChipValues(text, "due", [])).toBe("laptop label:bug -label:ui due:<2026-12-01");
  });
});
