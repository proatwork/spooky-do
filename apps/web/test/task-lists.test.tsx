/**
 * Task lists in Markdown (`- [ ]` and `- [x]`): which items become boxes, how a click changes the
 * source, and ticking from a task's description.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderMarkdown } from "../src/components/ui/inline-markdown";
import { toggleTaskLine } from "../src/components/ui/task-list";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
});

const boxes = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = html;
  return [...root.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
};

describe("rendering task lists", () => {
  it("shows a box per item, ticked for [x] and [X], with the item's text as its name", () => {
    const found = boxes(renderMarkdown("- [ ] Call the forester\n- [x] Get the number\n- [X] Pay"));
    expect(found.map((b) => b.checked)).toEqual([false, true, true]);
    expect(found.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Call the forester",
      "Get the number",
      "Pay",
    ]);
    expect(found.map((b) => b.dataset.taskLine)).toEqual(["0", "1", "2"]);
  });

  it("disables the boxes unless the view can save them", () => {
    expect(boxes(renderMarkdown("- [ ] a"))[0]?.disabled).toBe(true);
    expect(boxes(renderMarkdown("- [ ] a", undefined, null, undefined, true))[0]?.disabled).toBe(
      false,
    );
  });

  it("strikes through a ticked item's own text, not its nested items", () => {
    const html = renderMarkdown("- [x] Done\n  - [ ] Still open");
    expect(html).toContain('<span class="text-muted line-through">Done</span>');
    expect(html).not.toContain('line-through">Still open');
    expect(boxes(html).map((b) => [b.checked, b.dataset.taskLine])).toEqual([
      [true, "0"],
      [false, "1"],
    ]);
  });

  it("leaves code, mid-text boxes, plain lists and malformed boxes as text", () => {
    const source = [
      "```",
      "- [ ] in a fence",
      "```",
      "    - [ ] indented code",
      "- a [ ] in the middle",
      "- `[ ]` in code",
      "- [ ]no space",
      "- [y] not a box",
      "[ ] not in a list",
    ].join("\n");
    expect(boxes(renderMarkdown(source))).toHaveLength(0);
  });

  it("works in ordered lists and blockquotes, and with an empty item", () => {
    expect(boxes(renderMarkdown("1. [ ] first\n2) [x] second"))).toHaveLength(2);
    expect(boxes(renderMarkdown("> - [ ] quoted"))[0]?.dataset.taskLine).toBe("0");
    const empty = boxes(renderMarkdown("- [ ]"))[0];
    expect(empty?.hasAttribute("aria-label")).toBe(false);
  });

  it("escapes the item's text in the box's name", () => {
    const html = renderMarkdown('- [ ] "><img src=x onerror=alert(1)>');
    expect(html).not.toContain("<img");
    expect(boxes(html)[0]?.getAttribute("aria-label")).toBe('"><img src=x onerror=alert(1)>');
  });

  it("keeps a task chip after the box", () => {
    const html = renderMarkdown("- [ ] ONB-7", undefined, null, {
      workspaceId: "eng",
      tasks: { "ONB-7": { title: "Order hardware", status: { name: "To Do" } } },
      origin: "http://localhost",
    });
    expect(boxes(html)).toHaveLength(1);
    expect(html).toContain('data-task-ref="ONB-7"');
  });
});

describe("a box's line and the line a click changes", () => {
  /** Ticks each rendered box by its own line; each must change exactly that box, or nothing. */
  function roundTrip(source: string): (string | null)[] {
    return boxes(renderMarkdown(source)).map((b) =>
      toggleTaskLine(source, Number(b.dataset.taskLine), !b.checked),
    );
  }

  it.each([
    [
      "CRLF",
      "Steps\r\n\r\n- [ ] a\r\n- [x] b",
      ["Steps\r\n\r\n- [x] a\r\n- [x] b", "Steps\r\n\r\n- [ ] a\r\n- [ ] b"],
    ],
    [
      "blank lines between items",
      "- [ ] a\n\n- [ ] b",
      ["- [x] a\n\n- [ ] b", "- [ ] a\n\n- [x] b"],
    ],
    [
      "quotes with * and + and tabs",
      "> *\t[ ] a\n>\t+ [ ] b",
      ["> *\t[x] a\n>\t+ [ ] b", "> *\t[ ] a\n>\t+ [x] b"],
    ],
    ["a heading before the list", "Steps\n===\n- [ ] a", ["Steps\n===\n- [x] a"]],
  ])("ticks the right box with %s", (_name, source, expected) => {
    expect(roundTrip(source)).toEqual(expected);
  });

  it("does nothing for a box whose text starts on a later line", () => {
    expect(roundTrip("- [ ] a\n-\n  [ ] b")).toEqual(["- [x] a\n-\n  [ ] b", null]);
  });

  it("doesn't make a box when no space follows it", () => {
    expect(boxes(renderMarkdown("- [ ]*a*\n- [ ]\\*a\n- [ ]![i](http://x/y.png)"))).toHaveLength(0);
  });

  it("makes a box when the box ends its line", () => {
    const found = boxes(renderMarkdown("- [ ]\n  Call the forester"));
    expect(found.map((b) => b.getAttribute("aria-label"))).toEqual(["Call the forester"]);
  });

  it("names a box by the item's text, line breaks as spaces and images by their alt", () => {
    expect(boxes(renderMarkdown("- [ ] foo\n  bar"))[0]?.getAttribute("aria-label")).toBe(
      "foo bar",
    );
    expect(
      boxes(renderMarkdown("- [ ] ![Site plan](http://x/y.png)"))[0]?.getAttribute("aria-label"),
    ).toBe("Site plan");
    const long = boxes(renderMarkdown(`- [ ] ${"a".repeat(300)}`))[0]?.getAttribute("aria-label");
    expect(long).toHaveLength(200);
  });
});

describe("toggleTaskLine", () => {
  it("ticks and unticks the box on the given line only", () => {
    const source = "Steps\n- [ ] one\n- [x] two";
    expect(toggleTaskLine(source, 1, true)).toBe("Steps\n- [x] one\n- [x] two");
    expect(toggleTaskLine(source, 2, false)).toBe("Steps\n- [ ] one\n- [ ] two");
  });

  it("handles nested, ordered, quoted and [X] items", () => {
    expect(toggleTaskLine("- a\n  - [ ] b", 1, true)).toBe("- a\n  - [x] b");
    expect(toggleTaskLine("12. [ ] b", 0, true)).toBe("12. [x] b");
    expect(toggleTaskLine("> > * [X] b", 0, false)).toBe("> > * [ ] b");
  });

  it("keeps the source's line breaks as written", () => {
    expect(toggleTaskLine("a\r\n- [ ] b\r\n- [ ] c", 2, true)).toBe("a\r\n- [ ] b\r\n- [x] c");
    expect(toggleTaskLine("a\r- [ ] b\n- [ ] c", 1, true)).toBe("a\r- [x] b\n- [ ] c");
  });

  it("answers null when the line holds no box", () => {
    expect(toggleTaskLine("- [ ] a", 3, true)).toBeNull();
    expect(toggleTaskLine("plain [ ] text", 0, true)).toBeNull();
    expect(toggleTaskLine("- a [ ] b", 0, true)).toBeNull();
  });
});

describe("ticking a box in a task's description", () => {
  const description = "Steps\n\n- [ ] Call the forester\n- [x] Get the number";

  function open(patch: (body: unknown) => Response, role = "member") {
    const t = task({ number: 1, title: "Permit", description });
    const calls = mockFetch(
      projectHandlers([t], {
        role,
        extra: {
          "GET /api/workspaces/eng/tasks/ONB-1": () => json({ task: t, projectArchived: false }),
          "PATCH /api/workspaces/eng/tasks/ONB-1": patch,
        },
      }),
    );
    renderApp("/workspace/eng/t/ONB-1");
    return calls;
  }

  it("saves the description with the box ticked, and shows it ticked", async () => {
    const calls = open((body) => json({ task: task({ number: 1, ...(body as object) }) }));
    const box = await screen.findByRole("checkbox", { name: "Call the forester" });
    fireEvent.click(box);
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", "/api/workspaces/eng/tasks/ONB-1")[0]?.body).toEqual({
        description: "Steps\n\n- [x] Call the forester\n- [x] Get the number",
      }),
    );
    expect(
      (screen.getByRole("checkbox", { name: "Call the forester" }) as HTMLInputElement).checked,
    ).toBe(true);
  });

  it("unticks a ticked box", async () => {
    const calls = open((body) => json({ task: task({ number: 1, ...(body as object) }) }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Get the number" }));
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", "/api/workspaces/eng/tasks/ONB-1")[0]?.body).toEqual({
        description: "Steps\n\n- [ ] Call the forester\n- [ ] Get the number",
      }),
    );
  });

  it("puts the box back and says so when the save fails", async () => {
    open(() => json({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, 500));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Call the forester" }));
    expect(await screen.findByText("Something went wrong on our side.")).toBeTruthy();
    expect(
      (screen.getByRole("checkbox", { name: "Call the forester" }) as HTMLInputElement).checked,
    ).toBe(false);
  });

  it("keeps both ticks when two boxes are ticked before the first save ends", async () => {
    const calls = open((body) => json({ task: task({ number: 1, ...(body as object) }) }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Call the forester" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Get the number" }));
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", "/api/workspaces/eng/tasks/ONB-1").map((c) => c.body)).toEqual(
        [
          { description: "Steps\n\n- [x] Call the forester\n- [x] Get the number" },
          { description: "Steps\n\n- [x] Call the forester\n- [ ] Get the number" },
        ],
      ),
    );
    const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
    await waitFor(() => expect(box("Get the number").checked).toBe(false));
    expect(box("Call the forester").checked).toBe(true);
  });

  it("when a later tick fails, keeps the earlier saved one and puts the failed one back", async () => {
    let saves = 0;
    open((body) =>
      ++saves === 1
        ? json({ task: task({ number: 1, ...(body as object) }) })
        : json({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, 500),
    );
    fireEvent.click(await screen.findByRole("checkbox", { name: "Call the forester" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Get the number" }));
    expect(await screen.findByText("Something went wrong on our side.")).toBeTruthy();
    const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
    expect(box("Call the forester").checked).toBe(true);
    expect(box("Get the number").checked).toBe(true);
  });

  it("keeps focus on the box after it is drawn again", async () => {
    open((body) => json({ task: task({ number: 1, ...(body as object) }) }));
    const box = await screen.findByRole("checkbox", { name: "Call the forester" });
    box.focus();
    fireEvent.click(box);
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("aria-label")).toBe("Call the forester"),
    );
    expect(document.activeElement).not.toBe(box);
  });

  it("shows Viewers the boxes disabled, and a click saves nothing", async () => {
    const calls = open(() => json({}), "viewer");
    const box = (await screen.findByRole("checkbox", {
      name: "Call the forester",
    })) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    fireEvent.click(box);
    expect(box.checked).toBe(false);
    expect(callsTo(calls, "PATCH", "/api/workspaces/eng/tasks/ONB-1")).toHaveLength(0);
  });
});
