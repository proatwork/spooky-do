import { describe, expect, it } from "vitest";
import { localDate, nextDigestDue, periodFor, periodKey, zonedTime } from "../src/digest-schedule";

const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());
const at = (s: string) => Date.parse(s);
const HOUR = 3_600_000;

describe("nextDigestDue", () => {
  it("is null when digests are off", () => {
    expect(nextDigestDue("off", "Europe/Bucharest", at("2026-11-30T00:00:00Z"))).toBeNull();
  });

  it("gives today's 08:00 before it, tomorrow's after it, and the next one exactly at it", () => {
    expect(iso(nextDigestDue("daily", "UTC", at("2026-11-30T07:59:00Z")))).toBe(
      "2026-11-30T08:00:00.000Z",
    );
    expect(iso(nextDigestDue("daily", "UTC", at("2026-11-30T08:00:00Z")))).toBe(
      "2026-12-01T08:00:00.000Z",
    );
    expect(iso(nextDigestDue("daily", "UTC", at("2026-11-30T09:00:00Z")))).toBe(
      "2026-12-01T08:00:00.000Z",
    );
  });

  it("treats a missing time zone as UTC (FR-010)", () => {
    expect(nextDigestDue("daily", null, at("2026-11-30T01:00:00Z"))).toBe(
      at("2026-11-30T08:00:00Z"),
    );
  });

  it.each([
    ["Europe/Bucharest", "2026-11-30T06:00:00.000Z"], // UTC+2 in winter
    ["America/New_York", "2026-11-30T13:00:00.000Z"], // UTC−5
    ["Australia/Sydney", "2026-11-30T21:00:00.000Z"], // UTC+11 in summer, 08:00 on 1 Dec
    ["Asia/Kolkata", "2026-11-30T02:30:00.000Z"], // UTC+5:30
  ])("finds 08:00 local in %s", (zone, expected) => {
    expect(iso(nextDigestDue("daily", zone, at("2026-11-30T00:00:00Z")))).toBe(expected);
  });

  it("sends weekly digests on Monday at 08:00 only", () => {
    // 2026-11-30 is a Monday.
    expect(iso(nextDigestDue("weekly", "UTC", at("2026-11-30T09:00:00Z")))).toBe(
      "2026-12-07T08:00:00.000Z",
    );
    expect(iso(nextDigestDue("weekly", "UTC", at("2026-12-02T09:00:00Z")))).toBe(
      "2026-12-07T08:00:00.000Z",
    );
    expect(iso(nextDigestDue("weekly", "UTC", at("2026-11-30T07:00:00Z")))).toBe(
      "2026-11-30T08:00:00.000Z",
    );
  });

  it("uses the local Monday, not the UTC one", () => {
    // Sunday 22:00 UTC is already Monday 09:00 in Sydney, past 08:00: next Monday.
    expect(iso(nextDigestDue("weekly", "Australia/Sydney", at("2026-11-29T22:00:00Z")))).toBe(
      "2026-12-06T21:00:00.000Z",
    );
  });

  it("sends exactly once at local 08:00 across clock changes", () => {
    // Europe moves forward on 2027-03-28 and back on 2026-10-25.
    const springStart = at("2027-03-27T00:00:00Z");
    const s1 = nextDigestDue("daily", "Europe/Bucharest", springStart) as number;
    const s2 = nextDigestDue("daily", "Europe/Bucharest", s1) as number;
    const s3 = nextDigestDue("daily", "Europe/Bucharest", s2) as number;
    expect([s1, s2, s3].map(iso)).toEqual([
      "2027-03-27T06:00:00.000Z",
      "2027-03-28T05:00:00.000Z",
      "2027-03-29T05:00:00.000Z",
    ]);
    const fallStart = at("2026-10-24T00:00:00Z");
    const f1 = nextDigestDue("daily", "America/New_York", fallStart) as number;
    const f2 = nextDigestDue("daily", "America/New_York", f1) as number;
    expect([f1, f2].map(iso)).toEqual(["2026-10-24T12:00:00.000Z", "2026-10-25T12:00:00.000Z"]);
    const usFall = nextDigestDue("daily", "America/New_York", at("2026-11-01T00:00:00Z"));
    expect(iso(usFall)).toBe("2026-11-01T13:00:00.000Z");
  });
});

describe("zonedTime", () => {
  it("moves a time the clock skips forward by the jump", () => {
    // Bucharest jumps from 03:00 to 04:00 on 2027-03-28; 03:30 doesn't exist.
    expect(iso(zonedTime(2027, 3, 28, 3, "Europe/Bucharest"))).toBe("2027-03-28T01:00:00.000Z");
    expect(localDate(zonedTime(2027, 3, 28, 3, "Europe/Bucharest"), "Europe/Bucharest")).toBe(
      "2027-03-28",
    );
  });

  it("takes the first of a time that happens twice", () => {
    // New York repeats 01:00–02:00 on 2026-11-01; the first 01:00 is EDT (UTC−4).
    expect(iso(zonedTime(2026, 11, 1, 1, "America/New_York"))).toBe("2026-11-01T05:00:00.000Z");
  });

  it("handles zones whose offset isn't whole hours", () => {
    expect(zonedTime(2026, 11, 30, 8, "Asia/Kolkata")).toBe(at("2026-11-30T02:30:00Z"));
  });
});

describe("periods", () => {
  it("covers the 24 hours or 7 days before the scheduled time", () => {
    const due = at("2026-11-30T06:00:00Z");
    expect(periodFor("daily", due, "UTC")).toEqual({ start: due - 24 * HOUR, end: due });
    expect(periodFor("weekly", due, null)).toEqual({ start: due - 7 * 24 * HOUR, end: due });
  });

  it("meet exactly across clock changes, so nothing is missed or listed twice", () => {
    const zone = "America/New_York";
    // 08:00 on Sat 31 Oct (EDT) and Sun 1 Nov (EST) are 25 hours apart.
    const sat = nextDigestDue("daily", zone, Date.parse("2026-10-31T00:00:00Z")) as number;
    const sun = nextDigestDue("daily", zone, sat) as number;
    expect(sun - sat).toBe(25 * HOUR);
    expect(periodFor("daily", sun, zone)).toEqual({ start: sat, end: sun });
    // Spring: a 23-hour day.
    const before = nextDigestDue("daily", zone, Date.parse("2027-03-13T00:00:00Z")) as number;
    const after = nextDigestDue("daily", zone, before) as number;
    expect(periodFor("daily", after, zone)).toEqual({ start: before, end: after });
    // Weekly across the change.
    const mon1 = nextDigestDue("weekly", zone, Date.parse("2026-10-27T00:00:00Z")) as number;
    const mon2 = nextDigestDue("weekly", zone, mon1) as number;
    expect(periodFor("weekly", mon2, zone).start).toBe(mon1);
  });

  it("keys a period by frequency and the local date", () => {
    const due = at("2026-11-30T21:00:00Z"); // 08:00 on 1 Dec in Sydney
    expect(periodKey("daily", due, "Australia/Sydney")).toBe("daily:2026-12-01");
    expect(periodKey("weekly", due, null)).toBe("weekly:2026-11-30");
  });
});
