import { describe, expect, it } from "vitest";
import {
  CHANGE_ACTIONS,
  commentBodyProblem,
  commentBodySchema,
  MAX_COMMENT_LENGTH,
  MENTION_PATTERN,
  mentionToken,
  parseMentions,
  TIMELINE_PAGE_SIZE,
} from "../src";

const ANA = `${"a".repeat(16)}${"B".repeat(8)}0123456Z`;
const BO = "Bo0000000000000000000000000000zz";

describe("comment bodies (spec FR-002, data-model.md comment.body)", () => {
  it("trims, and keeps up to 10,000 characters", () => {
    expect(MAX_COMMENT_LENGTH).toBe(10_000);
    expect(commentBodySchema.parse("  Ordered the laptop \n")).toBe("Ordered the laptop");
    expect(commentBodySchema.safeParse("x".repeat(10_000)).success).toBe(true);
    // Padding outside the limit doesn't count once trimmed.
    expect(commentBodySchema.safeParse(` ${"x".repeat(10_000)} `).success).toBe(true);
  });

  it("refuses empty text, saying why", () => {
    for (const body of ["", "   ", "\n\t"]) {
      expect(commentBodyProblem(body)).toEqual({ reason: "empty", count: 0 });
      const result = commentBodySchema.safeParse(body);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe("empty");
    }
  });

  it("refuses more than 10,000 characters, with the count", () => {
    expect(commentBodyProblem("x".repeat(10_001))).toEqual({ reason: "tooLong", count: 10_001 });
    expect(commentBodySchema.safeParse("x".repeat(10_001)).error?.issues[0]?.message).toBe(
      "tooLong",
    );
  });

  it("counts characters, not UTF-16 units", () => {
    expect(commentBodyProblem("😀".repeat(10_000))).toBeNull();
    expect(commentBodyProblem("😀".repeat(10_001))?.count).toBe(10_001);
  });
});

describe("mentions (research R6)", () => {
  it("finds each mentioned person once, in order", () => {
    const text = `Hi @[Ana Pop](mention:${ANA}) and @[Bo](mention:${BO}), again @[Ana](mention:${ANA})`;
    expect(parseMentions(text)).toEqual([ANA, BO]);
  });

  it("ignores malformed tokens and IDs outside newId()'s alphabet", () => {
    const bad = [
      "@Ana",
      `@[Ana](mention:${ANA.slice(1)})`,
      `@[Ana](mention:${ANA}x)`.replace(ANA, `${ANA.slice(0, 31)}-`),
      `@[](mention:${ANA})`,
      `[Ana](mention:${ANA})`,
      `@[Ana\nPop](mention:${ANA})`,
      `@[Ana](mention:${"é".repeat(32)})`,
      `@[Ana](javascript:${ANA})`,
    ];
    for (const text of bad) expect(parseMentions(text), text).toEqual([]);
  });

  it("builds tokens that parse back, whatever the name", () => {
    for (const name of ["Ana Pop", "Weird ] name", "Line\nbreak", ""]) {
      const token = mentionToken(ANA, name);
      expect(parseMentions(token)).toEqual([ANA]);
      expect(token.match(MENTION_PATTERN)?.[0]).toBe(token);
    }
  });
});

describe("feature 004 constants", () => {
  it("adds the three comment actions to the change list", () => {
    expect(CHANGE_ACTIONS).toEqual(
      expect.arrayContaining(["comment.created", "comment.edited", "comment.deleted"]),
    );
  });

  it("pages timelines by 50", () => {
    expect(TIMELINE_PAGE_SIZE).toBe(50);
  });
});
