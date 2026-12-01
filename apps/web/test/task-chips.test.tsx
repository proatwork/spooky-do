/**
 * Feature 008 User Story 4 (FR-017, research R8): task references and task links show as chips
 * with number, title and status; a reference the reader can't see, and anything in code, stays
 * as written; a chip opens the task inside the app.
 */
import "../src/i18n";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AttachmentImagesContext,
  MarkdownView,
  renderMarkdown,
} from "../src/components/ui/inline-markdown";
import type { TaskRefContext } from "../src/components/ui/markdown-rules";
import { callsTo, json, mockFetch, newQueryClient } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const ORIGIN = window.location.origin;
const CTX: TaskRefContext = {
  workspaceId: "w1",
  origin: ORIGIN,
  tasks: { "ONB-7": { title: "Set up SSO", status: { name: "In progress" } } },
};

const box = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return div;
};

describe("the chip rule", () => {
  it("shows a visible task's number, title and status, linking inside the app", () => {
    const html = box(renderMarkdown("blocked by ONB-7.", undefined, undefined, CTX));
    const chip = html.querySelector("a[data-task-ref]");
    expect(chip?.getAttribute("href")).toBe("/workspace/w1/t/ONB-7");
    expect(chip?.textContent).toBe("ONB-7Set up SSOIn progress");
    expect(html.textContent).toBe("blocked by ONB-7Set up SSOIn progress.\n");
  });

  it("leaves unknown references, code and other words alone", () => {
    const html = box(
      renderMarkdown(
        "ONB-9 and `ONB-7`\n\n```\nONB-7\n```\n\nXONB-7 ONB-7x",
        undefined,
        undefined,
        CTX,
      ),
    );
    expect(html.querySelectorAll("a[data-task-ref]")).toHaveLength(0);
    expect(html.textContent).toContain("ONB-9 and ONB-7");
  });

  it("turns a link to this workspace's task into a chip, and keeps other links", () => {
    const own = box(
      renderMarkdown(`see [this](${ORIGIN}/workspace/w1/t/ONB-7)`, undefined, undefined, CTX),
    );
    expect(own.querySelector("a[data-task-ref]")?.getAttribute("data-task-ref")).toBe("ONB-7");
    const other = box(
      renderMarkdown(`see [that](${ORIGIN}/workspace/w2/t/ONB-7)`, undefined, undefined, CTX),
    );
    expect(other.querySelector("a[data-task-ref]")).toBeNull();
    expect(other.querySelector("a")?.textContent).toBe("that");
    const hidden = box(
      renderMarkdown(`see [gone](${ORIGIN}/workspace/w1/t/ONB-9)`, undefined, undefined, CTX),
    );
    expect(hidden.querySelector("a")?.textContent).toBe("gone");
  });

  it("keeps a task link that holds more than text as it was written", () => {
    const html = box(
      renderMarkdown(`[**bold** link](${ORIGIN}/workspace/w1/t/ONB-7)`, undefined, undefined, CTX),
    );
    expect(html.querySelector("a[data-task-ref]")).toBeNull();
    expect(html.querySelector("a strong")?.textContent).toBe("bold");
  });

  it("escapes a task's title", () => {
    const html = renderMarkdown("ONB-7", undefined, undefined, {
      ...CTX,
      tasks: { "ONB-7": { title: "<img src=x onerror=1>", status: { name: "Done" } } },
    });
    expect(html).not.toContain("<img");
  });

  it("shows plain text while the tasks load, and without a workspace", () => {
    expect(
      box(renderMarkdown("ONB-7", undefined, undefined, { ...CTX, tasks: null })).textContent,
    ).toBe("ONB-7\n");
    expect(box(renderMarkdown("ONB-7")).querySelector("a")).toBeNull();
  });
});

describe("chips in a task's texts (US4 scenario 1)", () => {
  it("looks up a text's references once and shows the chips", async () => {
    const calls = mockFetch({
      "GET /api/workspaces/w1/task-refs": () =>
        json({
          refs: [
            {
              ref: "ONB-7",
              title: "Set up SSO",
              status: { name: "Doing", category: "in_progress" },
            },
          ],
        }),
    });
    render(
      <QueryClientProvider client={newQueryClient()}>
        <AttachmentImagesContext.Provider value={{ workspaceId: "w1", files: {}, removed: "x" }}>
          <MarkdownView source="blocked by ONB-7 and ONB-7, not ONB-9" />
        </AttachmentImagesContext.Provider>
      </QueryClientProvider>,
    );
    expect(await screen.findAllByText("Set up SSO")).toHaveLength(2);
    const lookups = callsTo(calls, "GET", "/api/workspaces/w1/task-refs");
    expect(lookups).toHaveLength(1);
    await waitFor(() =>
      expect(new URLSearchParams(lookups[0]?.search).get("refs")).toBe("ONB-7,ONB-9"),
    );
  });
});
