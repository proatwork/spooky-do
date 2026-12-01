import { describe, expect, it } from "vitest";
import {
  BRANCH_NAME_MAX_LENGTH,
  branchName,
  REDACTED_MENTION,
  redactImages,
  redactMentions,
  type TaskMarkdownInput,
  taskMarkdown,
} from "../src/sharing";

describe("branchName (014 research R1)", () => {
  it("lower-cases the ref and slugs the title", () => {
    expect(branchName("ONB-12", "Fix login")).toBe("onb-12-fix-login");
  });

  it("drops accents and turns punctuation runs into one hyphen", () => {
    expect(branchName("ONB-12", "Fix login: Café menu (iOS)!")).toBe(
      "onb-12-fix-login-cafe-menu-ios",
    );
    expect(branchName("ONB-3", "  --Ärger -- über  Ünïcödé__  ")).toBe("onb-3-arger-uber-unicode");
  });

  it("gives just the ref when nothing usable is left", () => {
    expect(branchName("ONB-12", "🚀🔥")).toBe("onb-12");
    expect(branchName("ONB-12", "Вход")).toBe("onb-12");
    expect(branchName("ONB-12", "")).toBe("onb-12");
  });

  it("cuts long names at a hyphen, within the limit", () => {
    const name = branchName(
      "PLAT-1234",
      "Investigate the intermittent failures in the nightly integration pipeline",
    );
    expect(name.length).toBeLessThanOrEqual(BRANCH_NAME_MAX_LENGTH);
    expect(name).toBe("plat-1234-investigate-the-intermittent-failures-in-the");
    expect(name.endsWith("-")).toBe(false);
  });

  it("keeps a name of exactly the limit whole", () => {
    const title = "a".repeat(BRANCH_NAME_MAX_LENGTH - "ab-1-".length);
    expect(branchName("AB-1", title)).toBe(`ab-1-${title}`);
  });

  it("falls back to the ref when the first word alone is too long", () => {
    expect(branchName("AB-1", "x".repeat(100))).toBe("ab-1");
  });

  it("is stable for the same task", () => {
    expect(branchName("ONB-7", "Same title")).toBe(branchName("ONB-7", "Same title"));
  });
});

describe("redactMentions (014 FR-011)", () => {
  it("replaces every mention token with no name or ID left", () => {
    const id = "a".repeat(32);
    const text = `Ask @[Ana Pop](mention:${id}) and @[Bo](mention:${"b".repeat(32)}).`;
    const out = redactMentions(text);
    expect(out).toBe(`Ask ${REDACTED_MENTION} and ${REDACTED_MENTION}.`);
    expect(out).not.toContain("Ana");
    expect(out).not.toContain(id);
  });

  it("leaves other text alone", () => {
    expect(redactMentions("email me@acme.com, see [docs](https://x.test)")).toBe(
      "email me@acme.com, see [docs](https://x.test)",
    );
  });
});

describe("redactImages (feature 008 FR-022, research R15)", () => {
  const id = "c".repeat(32);

  it("turns an attached image into the word, hiding the file and its name", () => {
    const out = redactImages(`Before ![secret plan.png](attachment:${id}) after`, "Image");
    expect(out).toBe("Before Image after");
    expect(out).not.toContain(id);
    expect(out).not.toContain("secret");
  });

  it("turns any other image into its alt text, or the word when it has none", () => {
    expect(redactImages("![a \\[chart\\]](https://x.test/p.png)", "Image")).toBe("a [chart]");
    expect(redactImages('![](<https://x.test/p q.png> "t")', "Image")).toBe("Image");
    expect(redactImages(`![x](<attachment:${id}>)`, "Image")).toBe("Image");
  });

  it("reaches brackets in the alt text, titles, references and nested images", () => {
    expect(redactImages(`![a [b] c](attachment:${id})`, "Image")).toBe("Image");
    expect(redactImages(`![a](attachment:${id} (title))`, "Image")).toBe("Image");
    const reference = redactImages(`![x][r]\n\n[r]: attachment:${id}`, "Image");
    expect(reference).not.toContain(id);
    expect(redactImages(`![a ![b](x) c](attachment:${id})`, "Image")).not.toContain(id);
  });

  it("leaves links and other text alone", () => {
    const text = "see [docs](https://x.test) and !important";
    expect(redactImages(text, "Image")).toBe(text);
  });
});

describe("taskMarkdown (014 research R2)", () => {
  const words = {
    status: "Status",
    priority: "Priority",
    due: "Due",
    labels: "Labels",
    assignees: "Assignees",
    subtasks: (done: number, total: number) => `Subtasks: ${done} of ${total} done`,
  };
  const full: TaskMarkdownInput = {
    ref: "ONB-12",
    title: "Fix login",
    url: "https://pm.acme.test/workspace/w1/t/ONB-12",
    status: "In progress",
    priority: "high",
    priorityName: "High",
    due: "2026-12-05",
    labels: ["Bug", "Backend"],
    assignees: ["Ana", "Bo"],
    progress: { done: 2, total: 5 },
    description: "Steps:\n\n1. Open the page",
  };

  it("writes the link, properties, subtask progress and description", () => {
    expect(taskMarkdown(full, words)).toBe(
      [
        "[ONB-12 Fix login](https://pm.acme.test/workspace/w1/t/ONB-12)",
        "",
        "**Status:** In progress · **Priority:** High · **Due:** 2026-12-05 · **Labels:** Bug, Backend · **Assignees:** Ana, Bo",
        "",
        "Subtasks: 2 of 5 done",
        "",
        "Steps:",
        "",
        "1. Open the page",
        "",
      ].join("\n"),
    );
  });

  it("leaves out empty properties, priority none, no subtasks and no description", () => {
    const md = taskMarkdown(
      {
        ...full,
        status: null,
        priority: "none",
        due: null,
        labels: [],
        assignees: [],
        progress: { done: 0, total: 0 },
        description: "   ",
      },
      words,
    );
    expect(md).toBe("[ONB-12 Fix login](https://pm.acme.test/workspace/w1/t/ONB-12)\n");
  });

  it("escapes brackets, backslashes and backticks in the title", () => {
    const md = taskMarkdown({ ...full, title: "Fix [WIP] `a\\b`" }, words);
    expect(md.split("\n")[0]).toBe(
      "[ONB-12 Fix \\[WIP\\] \\`a\\\\b\\`](https://pm.acme.test/workspace/w1/t/ONB-12)",
    );
  });
});
