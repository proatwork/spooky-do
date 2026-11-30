import { describe, expect, it } from "vitest";
import { compareRanked, freshRanks, MAX_RANK_LENGTH, needsRenumbering, rankBetween } from "../src";

describe("rank keys (research R3)", () => {
  it("makes a key strictly between its neighbours", () => {
    const a = rankBetween(null, null) as string;
    const b = rankBetween(a, null) as string;
    const mid = rankBetween(a, b) as string;
    expect(a < mid && mid < b).toBe(true);
    const first = rankBetween(null, a) as string;
    expect(first < a).toBe(true);
  });

  it("has no key between equal or reversed neighbours, so the column is renumbered", () => {
    const a = rankBetween(null, null) as string;
    expect(rankBetween(a, a)).toBeNull();
    const b = rankBetween(a, null) as string;
    expect(rankBetween(b, a)).toBeNull();
    expect(needsRenumbering(null)).toBe(true);
  });

  it("keeps working when everyone inserts into the same gap", () => {
    let low = rankBetween(null, null) as string;
    const high = rankBetween(low, null) as string;
    for (let i = 0; i < 200; i++) {
      const next = rankBetween(low, high) as string;
      expect(low < next && next < high).toBe(true);
      low = next;
    }
    // Keys grow only slowly; past the limit the column gets fresh keys.
    expect(needsRenumbering("x".repeat(MAX_RANK_LENGTH + 1))).toBe(true);
  });

  it("renumbers a column into ordered, distinct keys", () => {
    const keys = freshRanks(500);
    expect(new Set(keys).size).toBe(500);
    expect([...keys].sort()).toEqual(keys);
  });

  it("orders equal ranks by id, the same for everyone", () => {
    const items = [
      { rank: "a1", id: "z" },
      { rank: "a0", id: "m" },
      { rank: "a1", id: "b" },
    ];
    expect(items.sort(compareRanked).map((i) => i.id)).toEqual(["m", "b", "z"]);
  });
});

describe("ranksAfter (feature 009 research R5)", () => {
  it("appends keys after the last one, in order", async () => {
    const { ranksAfter } = await import("../src/rank");
    const keys = ranksAfter("a5", 3);
    expect(keys).toHaveLength(3);
    expect([...keys].sort()).toEqual(keys);
    expect((keys[0] as string) > "a5").toBe(true);
    expect(ranksAfter(null, 2)).toHaveLength(2);
  });
});
