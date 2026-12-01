/**
 * Feature 008 User Story 3 on the task page (FR-013, FR-014, FR-018): replies indented under
 * their comment, "Reply" and "Quote", the reply box, the placeholder heading a thread, and a
 * reply's link.
 */
import "../src/i18n";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { quoteMarkdown } from "../src/lib/comments";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";
import { commentEntry, page } from "./support/timeline";
import { fakeXhr } from "./support/uploads";

afterEach(() => vi.unstubAllGlobals());

const TIMELINE = "/api/workspaces/eng/tasks/ONB-1/timeline";
const COMMENTS = "/api/workspaces/eng/tasks/ONB-1/comments";

function open(entries: unknown[], { role = "member", extra = {} } = {}) {
  const t = task({ number: 1, title: "Prepare laptop" });
  const calls = mockFetch(
    projectHandlers([t], {
      role,
      extra: {
        "GET /api/workspaces/eng/tasks/ONB-1": () => json({ task: t, projectArchived: false }),
        [`GET ${TIMELINE}`]: () => json(page(entries)),
        ...extra,
      },
    }),
  );
  renderApp("/workspace/eng/t/ONB-1");
  return calls;
}

/** A thread: Ana's question with Bo's answer under it. */
function thread(over: { deletedAt?: number | null } = {}) {
  const top = commentEntry(
    {
      id: "top",
      authorId: "u1",
      body: over.deletedAt ? null : "Which laptop?\nThe big one?",
      deletedAt: over.deletedAt ?? null,
    },
    { sequence: 5 },
  );
  const reply = commentEntry(
    { id: "r1", authorId: "u2", body: "The 14 inch one", parentId: "top" },
    { sequence: 9 },
  );
  return { ...top, replies: [reply] };
}

describe("threads (US3 scenarios 1, 2, 5)", () => {
  it("shows replies indented under their comment", async () => {
    open([thread()]);
    const replies = await screen.findByRole("list", { name: "Replies to Ana Pop" });
    expect(within(replies).getByText("The 14 inch one")).toBeTruthy();
    // Replies aren't entries of their own in the activity list.
    const activity = screen.getByRole("list", { name: "Activity" });
    expect(within(activity).getAllByText(/Which laptop\?/)).toHaveLength(1);
  });

  it("posts a reply under the thread, from the comment and from a reply", async () => {
    const calls = open([thread()], {
      extra: {
        [`POST ${COMMENTS}`]: () =>
          json(
            {
              comment: commentEntry({ id: "r2", parentId: "top", body: "Thanks" }).comment,
              task: { commentCount: 3 },
            },
            201,
          ),
      },
    });
    await screen.findByText("The 14 inch one");
    // "Reply" on the reply opens the thread's box too.
    const buttons = screen.getAllByRole("button", { name: "Reply" });
    fireEvent.click(buttons[1] as HTMLElement);
    const box = (await screen.findByRole("combobox", {
      name: "Reply to Ana Pop",
    })) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Thanks" } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    await waitFor(() =>
      expect(callsTo(calls, "POST", COMMENTS)[0]?.body).toEqual({
        body: "Thanks",
        parentId: "top",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("combobox", { name: "Reply to Ana Pop" })).toBeNull(),
    );
  });

  it("keeps a deleted comment's placeholder at the head of its replies, with no Reply", async () => {
    open([thread({ deletedAt: 1 })]);
    expect(await screen.findByText("Comment deleted")).toBeTruthy();
    expect(screen.getByText("The 14 inch one")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
  });

  it("offers no Reply to Viewers", async () => {
    open([thread()], { role: "viewer" });
    await screen.findByText("The 14 inch one");
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
  });
});

describe("the reply box", () => {
  it("keeps its uploads through Cancel, claims them on send, and gives focus back", async () => {
    const sent = fakeXhr();
    const calls = open([thread()], {
      extra: {
        "GET /api/workspaces/eng/tasks/ONB-1/attachments": () =>
          json({ files: [], maxFileBytes: 25_000_000, usage: null }),
        [`POST ${COMMENTS}`]: () =>
          json(
            {
              comment: commentEntry({ id: "r2", parentId: "top", body: "See" }).comment,
              task: { commentCount: 3 },
            },
            201,
          ),
      },
    });
    await screen.findByText("The 14 inch one");
    const [reply] = screen.getAllByRole("button", { name: "Reply" });
    fireEvent.click(reply as HTMLElement);
    const box = (await screen.findByRole("combobox", {
      name: "Reply to Ana Pop",
    })) as HTMLTextAreaElement;
    await waitFor(() => expect(document.activeElement).toBe(box));
    const pdf = new File(["%PDF"], "spec.pdf", { type: "application/pdf" });
    fireEvent.drop(box, { dataTransfer: { files: [pdf], types: ["Files"] } });
    await waitFor(() => expect(sent).toHaveLength(1));
    act(() =>
      sent[0]?.respond(201, {
        attachment: {
          id: "f".repeat(32),
          kind: "file",
          name: "spec.pdf",
          type: "application/pdf",
          previewType: null,
          size: 4,
          commentId: null,
          createdBy: "u1",
          createdAt: 1,
          url: null,
        },
      }),
    );
    expect(await screen.findByText("spec.pdf")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(reply));
    fireEvent.click(reply as HTMLElement);
    fireEvent.change(box, { target: { value: "See" } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    await waitFor(() =>
      expect(callsTo(calls, "POST", COMMENTS)[0]?.body).toEqual({
        body: "See",
        attachmentIds: ["f".repeat(32)],
        parentId: "top",
      }),
    );
  });
});

describe("quoting (US3 scenario 3, FR-014)", () => {
  it("quotes the whole comment from its menu", async () => {
    open([thread()]);
    await screen.findByText("The 14 inch one");
    const [first] = screen.getAllByRole("button", { name: /Comment actions/ });
    fireEvent.click(first as HTMLElement);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Quote" }));
    const box = (await screen.findByRole("combobox", {
      name: "Reply to Ana Pop",
    })) as HTMLTextAreaElement;
    expect(box.value).toBe("> Which laptop?\n> The big one?\n\n");
  });

  it("quotes a selection inside a comment", async () => {
    open([thread()]);
    const text = await screen.findByText("The 14 inch one");
    const range = document.createRange();
    range.selectNodeContents(text.firstChild as Node);
    const selection = document.getSelection() as Selection;
    selection.removeAllRanges();
    selection.addRange(range);
    act(() => {
      document.dispatchEvent(new Event("selectionchange"));
    });
    fireEvent.click(await screen.findByRole("button", { name: "Quote" }));
    const box = (await screen.findByRole("combobox", {
      name: "Reply to Ana Pop",
    })) as HTMLTextAreaElement;
    expect(box.value).toBe("> The 14 inch one\n\n");
  });

  it("writes Markdown quotes line by line", () => {
    expect(quoteMarkdown("one\n\ntwo")).toBe("> one\n>\n> two\n\n");
  });
});

describe("a reply's link (feature 014, research R6)", () => {
  it("highlights the reply and loads down to its thread", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const entry = thread();
    open([entry]);
    await screen.findByText("The 14 inch one");
    const [, ofReply] = screen.getAllByRole("button", { name: /Comment actions/ });
    fireEvent.click(ofReply as HTMLElement);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const url = new URL(writeText.mock.calls[0]?.[0] as string);
    expect(url.searchParams.get("highlight")).toBe(entry.replies[0]?.id);
    expect(url.searchParams.get("through")).toBe("5");
  });
});
