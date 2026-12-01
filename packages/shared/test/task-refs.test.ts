import { describe, expect, it } from "vitest";
import { MAX_TASK_REFS } from "../src/attachments";
import { findTaskRefs, taskRefFromLink } from "../src/task-refs";

describe("findTaskRefs (FR-017)", () => {
  it("finds references once each, in order", () => {
    expect(findTaskRefs("Blocked by ONB-7 and WEB-12; see ONB-7 again.")).toEqual([
      "ONB-7",
      "WEB-12",
    ]);
  });

  it("ignores lowercase keys, leading zeros and longer words", () => {
    expect(findTaskRefs("onb-7 ONB-07 XONB7 ONB-7a A-1 TOOLONGK-1 UTF-8")).toEqual(["UTF-8"]);
  });

  it("leaves code alone", () => {
    const text = "Run `ONB-1` first.\n```\nONB-2\n```\n    ONB-3\nThen ONB-4.";
    expect(findTaskRefs(text)).toEqual(["ONB-4"]);
  });

  it("pairs inline code by equal backtick runs", () => {
    expect(findTaskRefs("`` a ` b ONB-1 `` then ONB-2")).toEqual(["ONB-2"]);
  });

  it("closes a fence only with the same marker, at least as long", () => {
    const text = "```\n~~~\nONB-1\n````\nONB-2\n~~~~\nONB-3\n~~~\nONB-4";
    // The ~~~~ fence is never closed by the shorter ~~~, so it runs to the end.
    expect(findTaskRefs(text)).toEqual(["ONB-2"]);
  });

  it("reads indented lines that continue a paragraph or list item", () => {
    expect(findTaskRefs("- item\n    see ONB-5\n\n    ONB-6 in code")).toEqual(["ONB-5"]);
  });

  it(`stops at ${MAX_TASK_REFS}`, () => {
    const text = Array.from({ length: 60 }, (_, i) => `ONB-${i + 1}`).join(" ");
    expect(findTaskRefs(text)).toHaveLength(MAX_TASK_REFS);
  });
});

describe("taskRefFromLink", () => {
  const origin = "https://pm.acme.com";

  it("reads a task link of this deployment", () => {
    expect(taskRefFromLink("https://pm.acme.com/workspace/w1/t/ONB-7?highlight=x", origin)).toEqual(
      {
        workspaceId: "w1",
        ref: "ONB-7",
      },
    );
    expect(taskRefFromLink("/workspace/w1/t/ONB-7", origin)).toEqual({
      workspaceId: "w1",
      ref: "ONB-7",
    });
  });

  it("ignores other sites and other pages", () => {
    expect(taskRefFromLink("https://evil.example/workspace/w1/t/ONB-7", origin)).toBeNull();
    expect(taskRefFromLink("https://pm.acme.com/workspace/w1/projects", origin)).toBeNull();
    expect(taskRefFromLink("https://pm.acme.com/workspace/w1/t/nope", origin)).toBeNull();
    expect(taskRefFromLink("/workspace/w1/t/%E0%A4%A", origin)).toBeNull();
    expect(taskRefFromLink("/workspace/%E0%A4%A/t/ONB-1", origin)).toBeNull();
  });
});
