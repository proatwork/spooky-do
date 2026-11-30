import { describe, expect, it } from "vitest";
import { ACCENTS } from "../src/appearance";
import { STATUS_CATEGORIES } from "../src/projects";
import {
  COLOR_PRESETS,
  COLUMN_ICONS,
  columnInputSchema,
  DEFAULT_ICON,
  defaultMapping,
  labelInputSchema,
  labelNameKey,
  MAX_LABEL_NAME_LENGTH,
  templateNameSchema,
} from "../src/workflows";

describe("presets", () => {
  it("are neutral plus the tested accent presets, with no red", () => {
    expect(COLOR_PRESETS).toEqual(["neutral", ...ACCENTS]);
    expect(COLOR_PRESETS).not.toContain("red");
  });

  it("give every category a default icon from the icon list", () => {
    for (const category of STATUS_CATEGORIES) {
      expect(COLUMN_ICONS).toContain(DEFAULT_ICON[category]);
    }
  });
});

describe("labelNameKey", () => {
  it("ignores letter case and surrounding spaces", () => {
    expect(labelNameKey("  Bug ")).toBe(labelNameKey("bug"));
    expect(labelNameKey("ÉTÉ")).toBe(labelNameKey("été"));
  });

  it("treats compatibility forms as the same name", () => {
    // U+FB01 "ﬁ" ligature and full-width letters fold to plain ones under NFKC.
    expect(labelNameKey("ﬁx")).toBe(labelNameKey("fix"));
    expect(labelNameKey("ＢＵＧ")).toBe(labelNameKey("bug"));
  });

  it("keeps different names apart", () => {
    expect(labelNameKey("Bug")).not.toBe(labelNameKey("Bugs"));
  });
});

describe("input schemas", () => {
  it("trims label names and checks their length and colour", () => {
    expect(labelInputSchema.parse({ name: "  Bug " })).toEqual({ name: "Bug" });
    expect(labelInputSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(
      labelInputSchema.safeParse({ name: "x".repeat(MAX_LABEL_NAME_LENGTH + 1) }).success,
    ).toBe(false);
    expect(labelInputSchema.safeParse({ name: "Bug", color: "red" }).success).toBe(false);
    expect(labelInputSchema.parse({ name: "Bug", color: "teal" }).color).toBe("teal");
  });

  it("checks columns' category, colour and icon", () => {
    expect(columnInputSchema.safeParse({ name: "Review", category: "in_progress" }).success).toBe(
      true,
    );
    expect(columnInputSchema.safeParse({ name: "Review", category: "doing" }).success).toBe(false);
    expect(
      columnInputSchema.safeParse({ name: "Review", category: "done", icon: "skull" }).success,
    ).toBe(false);
    expect(templateNameSchema.safeParse("").success).toBe(false);
  });
});

describe("defaultMapping (FR-021)", () => {
  const to = [
    { id: "t1", name: "Backlog", category: "backlog" as const },
    { id: "t2", name: "Doing", category: "in_progress" as const },
    { id: "t3", name: "Done", category: "done" as const },
  ];

  it("maps by name first, ignoring letter case", () => {
    expect(defaultMapping([{ id: "f1", name: "done", category: "cancelled" }], to)).toEqual({
      f1: "t3",
    });
  });

  it("then by category", () => {
    expect(
      defaultMapping([{ id: "f1", name: "In Progress", category: "in_progress" }], to),
    ).toEqual({ f1: "t2" });
  });

  it("then to the first column", () => {
    expect(defaultMapping([{ id: "f1", name: "Waiting", category: "todo" }], to)).toEqual({
      f1: "t1",
    });
  });

  it("picks the first column of a category when several share it", () => {
    const two = [...to, { id: "t4", name: "Review", category: "in_progress" as const }];
    expect(defaultMapping([{ id: "f1", name: "QA", category: "in_progress" }], two)).toEqual({
      f1: "t2",
    });
  });
});
