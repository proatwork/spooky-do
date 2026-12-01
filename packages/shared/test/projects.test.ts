import { describe, expect, it } from "vitest";
import {
  CHANGE_ACTIONS,
  dueDateSchema,
  formatTaskRef,
  isDoneCategory,
  MAX_DEPTH,
  PRIORITIES,
  parseTaskRef,
  projectKeySchema,
  projectNameSchema,
  STATUS_CATEGORIES,
  taskTitleSchema,
} from "../src";

describe("project keys (data-model.md project.key)", () => {
  it.each(["AB", "ONB", "ENG2", "ABCDEF", " ONB "])("accepts %j", (key) => {
    expect(projectKeySchema.safeParse(key).success).toBe(true);
  });

  it.each(["A", "1AB", "onb", "TOOLONG", "ON-B", "", "ÄB"])("refuses %j", (key) => {
    expect(projectKeySchema.safeParse(key).success).toBe(false);
  });
});

describe("task refs", () => {
  it("parses case-insensitively and returns the key upper-case", () => {
    expect(parseTaskRef("eng-42")).toEqual({ key: "ENG", number: 42 });
    expect(parseTaskRef(" ONB-1 ")).toEqual({ key: "ONB", number: 1 });
  });

  it.each(["ENG42", "ENG-0", "ENG-01", "E-1", "ENG-", "-1", "ENG-1-2"])("refuses %j", (ref) => {
    expect(parseTaskRef(ref)).toBeNull();
  });

  it("formats", () => {
    expect(formatTaskRef("ENG", 42)).toBe("ENG-42");
  });
});

describe("fixed lists", () => {
  it("has the spec's categories, priorities and depth", () => {
    expect([...STATUS_CATEGORIES]).toEqual(["backlog", "todo", "in_progress", "done", "cancelled"]);
    expect([...PRIORITIES]).toEqual(["none", "low", "medium", "high", "urgent"]);
    expect(MAX_DEPTH).toBe(5);
  });

  it("counts done and cancelled as finished", () => {
    expect(STATUS_CATEGORIES.filter(isDoneCategory)).toEqual(["done", "cancelled"]);
  });

  it("names every change action subject.verb", () => {
    for (const action of CHANGE_ACTIONS)
      expect(action).toMatch(/^(project|task|comment|label|attachment)\.[a-z_]+$/);
  });
});

describe("text limits", () => {
  it("trims and bounds titles and names", () => {
    expect(taskTitleSchema.parse("  Fix it ")).toBe("Fix it");
    expect(taskTitleSchema.safeParse(" ").success).toBe(false);
    expect(taskTitleSchema.safeParse("x".repeat(301)).success).toBe(false);
    expect(projectNameSchema.safeParse("x".repeat(81)).success).toBe(false);
  });

  it("accepts only real calendar dates", () => {
    expect(dueDateSchema.safeParse("2026-12-01").success).toBe(true);
    expect(dueDateSchema.safeParse("2026-02-30").success).toBe(false);
    expect(dueDateSchema.safeParse("2026-12-01T10:00").success).toBe(false);
  });
});
