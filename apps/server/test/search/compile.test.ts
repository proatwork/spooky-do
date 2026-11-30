/** Feature 010 research R3, R7: FTS expressions and date words, without the database. */
import { describe, expect, it } from "vitest";
import { dateRange, matchExpression } from "../../src/repositories/search-compile";

describe("matchExpression", () => {
  it("quotes every word as a prefix term, so nothing typed is FTS syntax", () => {
    expect(matchExpression(["lapt", "NEAR", 'a"b'])).toBe('"lapt"* "NEAR"* "ab"*');
    expect(matchExpression([])).toBeNull();
    expect(matchExpression(['"'])).toBeNull();
  });
});

describe("dateRange (research R7)", () => {
  // Wednesday 2 December 2026.
  const today = "2026-12-02";
  it("reads absolute dates and the relative words", () => {
    expect(dateRange("2026-01-10", today)).toEqual({ from: "2026-01-10", to: "2026-01-10" });
    expect(dateRange("TODAY", today)).toEqual({ from: today, to: today });
    expect(dateRange("tomorrow", today)).toEqual({ from: "2026-12-03", to: "2026-12-03" });
    expect(dateRange("yesterday", today)).toEqual({ from: "2026-12-01", to: "2026-12-01" });
    expect(dateRange("this-week", today)).toEqual({ from: "2026-11-30", to: "2026-12-06" });
    expect(dateRange("next-week", today)).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(dateRange("last-week", today)).toEqual({ from: "2026-11-23", to: "2026-11-29" });
    expect(dateRange("-7d", today)).toEqual({ from: "2026-11-25", to: today });
    expect(dateRange("+30d", today)).toEqual({ from: today, to: "2027-01-01" });
  });

  it("crosses month and year ends, and rejects what it doesn't understand", () => {
    expect(dateRange("this-week", "2027-01-01")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    for (const bad of ["someday", "2026-13", "2026-02-31", "2026-13-01", "+7", "7d", ""])
      expect(dateRange(bad, today), bad).toBeNull();
  });
});
