import { describe, expect, it } from "vitest";
import { isValidCron, matchesCron } from "../src/cron";

const at = (iso: string) => Date.parse(iso);

describe("matchesCron (feature 011 research R8)", () => {
  it("matches every minute with all stars", () => {
    expect(matchesCron("* * * * *", at("2026-11-30T13:47:00Z"))).toBe(true);
  });

  it("matches a daily time in UTC, any second of that minute", () => {
    expect(matchesCron("0 6 * * *", at("2026-11-30T06:00:00Z"))).toBe(true);
    expect(matchesCron("0 6 * * *", at("2026-11-30T06:00:59Z"))).toBe(true);
    expect(matchesCron("0 6 * * *", at("2026-11-30T06:01:00Z"))).toBe(false);
    expect(matchesCron("0 6 * * *", at("2026-11-30T07:00:00Z"))).toBe(false);
  });

  it("supports lists, ranges and steps", () => {
    expect(matchesCron("15,45 * * * *", at("2026-11-30T10:45:00Z"))).toBe(true);
    expect(matchesCron("15,45 * * * *", at("2026-11-30T10:30:00Z"))).toBe(false);
    expect(matchesCron("0 9-17 * * *", at("2026-11-30T17:00:00Z"))).toBe(true);
    expect(matchesCron("0 9-17 * * *", at("2026-11-30T18:00:00Z"))).toBe(false);
    expect(matchesCron("*/15 * * * *", at("2026-11-30T10:30:00Z"))).toBe(true);
    expect(matchesCron("*/15 * * * *", at("2026-11-30T10:31:00Z"))).toBe(false);
    expect(matchesCron("0-30/10 * * * *", at("2026-11-30T10:20:00Z"))).toBe(true);
    expect(matchesCron("0-30/10 * * * *", at("2026-11-30T10:40:00Z"))).toBe(false);
    expect(matchesCron("5/20 * * * *", at("2026-11-30T10:45:00Z"))).toBe(true);
  });

  it("matches months and days of the month", () => {
    expect(matchesCron("0 0 1 1 *", at("2027-01-01T00:00:00Z"))).toBe(true);
    expect(matchesCron("0 0 1 1 *", at("2027-02-01T00:00:00Z"))).toBe(false);
  });

  it("matches days of the week from Sunday, with 7 as Sunday too", () => {
    // 2026-11-30 is a Monday; 2026-11-29 a Sunday.
    expect(matchesCron("0 6 * * 1-5", at("2026-11-30T06:00:00Z"))).toBe(true);
    expect(matchesCron("0 6 * * 1-5", at("2026-11-29T06:00:00Z"))).toBe(false);
    expect(matchesCron("0 6 * * 0", at("2026-11-29T06:00:00Z"))).toBe(true);
    expect(matchesCron("0 6 * * 7", at("2026-11-29T06:00:00Z"))).toBe(true);
  });

  it("matches either day field when both are restricted, as cron does", () => {
    // The 15th, or any Monday.
    expect(matchesCron("0 0 15 * 1", at("2026-11-30T00:00:00Z"))).toBe(true);
    expect(matchesCron("0 0 15 * 1", at("2026-12-15T00:00:00Z"))).toBe(true);
    expect(matchesCron("0 0 15 * 1", at("2026-12-16T00:00:00Z"))).toBe(false);
  });

  it("rejects invalid expressions", () => {
    for (const bad of [
      "",
      "* * * *",
      "* * * * * *",
      "60 * * * *",
      "* 24 * * *",
      "* * 0 * *",
      "* * * 13 *",
      "* * * * 8",
      "5-1 * * * *",
      "*/0 * * * *",
      "a * * * *",
      "1-2-3 * * * *",
      "*/5/2 * * * *",
      "MON * * * *",
    ]) {
      expect(isValidCron(bad), bad).toBe(false);
      expect(matchesCron(bad, at("2026-11-30T00:00:00Z")), bad).toBe(false);
    }
    expect(isValidCron("0 6 * * *")).toBe(true);
  });
});
