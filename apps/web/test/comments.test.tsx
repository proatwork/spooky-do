/** Feature 004 User Story 1 on the task page: comments (FR-001–FR-007, contracts/ui-contract.md). */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";
import { changeEntry, commentEntry, PEOPLE, page } from "./support/timeline";

afterEach(() => {
  vi.unstubAllGlobals();
});

const TIMELINE = "/api/workspaces/eng/tasks/ONB-1/timeline";
const COMMENTS = "/api/workspaces/eng/tasks/ONB-1/comments";

function open(
  entries: unknown[],
  {
    role = "member",
    extra = {},
    t = task({ number: 1, title: "Prepare laptop" }),
    archived = false,
  } = {},
) {
  const calls = mockFetch(
    projectHandlers([t], {
      role,
      extra: {
        "GET /api/workspaces/eng/tasks/ONB-1": () => json({ task: t, projectArchived: archived }),
        [`GET ${TIMELINE}`]: () => json(page(entries)),
        ...extra,
      },
    }),
  );
  renderApp("/workspace/eng/t/ONB-1");
  return calls;
}

const region = () => screen.findByRole("region", { name: "Activity" });
const composer = () => screen.findByRole("combobox", { name: "Add a comment" });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("posting", () => {
  it("shows the comment at once, keeps it when the server answers, and counts it", async () => {
    const answer = deferred<Response>();
    const entries: unknown[] = [changeEntry("task.created")];
    const saved = commentEntry({ body: "Ordered the **laptop**" });
    const calls = open(entries, {
      extra: {
        // The server's timeline includes the comment once it's saved.
        [`GET ${TIMELINE}`]: () => json(page(entries)),
        [`POST ${COMMENTS}`]: async () => {
          const res = await answer.promise;
          entries.push(saved);
          return res;
        },
      },
    });
    const box = (await composer()) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Ordered the **laptop**" } });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });

    const list = await screen.findByRole("list", { name: "Activity" });
    expect((await within(list).findByText("laptop")).tagName).toBe("STRONG");
    expect(box.value).toBe("");
    expect(callsTo(calls, "POST", COMMENTS)[0]?.body).toEqual({ body: "Ordered the **laptop**" });

    answer.resolve(json({ comment: saved.comment, task: { commentCount: 1 } }, 201));
    await waitFor(() => expect(screen.queryByText("Posting…")).toBeNull());
    await waitFor(() => expect(callsTo(calls, "GET", TIMELINE).length).toBeGreaterThan(1));
    expect(await within(list).findByText("laptop")).toBeTruthy();
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
  });

  it("puts the text back with the reason when the comment can't be posted", async () => {
    open([changeEntry("task.created")], {
      extra: {
        [`POST ${COMMENTS}`]: () => json({ code: "INTERNAL_ERROR", message: "x" }, 500),
      },
    });
    const box = (await composer()) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Lost?" } });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    expect(
      await screen.findByText("We couldn't post your comment. It's still here; try again."),
    ).toBeTruthy();
    expect(box.value).toBe("Lost?");
    expect(screen.queryByText("Lost?", { selector: "p" })).toBeNull();
  });

  it("explains empty and too-long comments without sending them", async () => {
    const calls = open([changeEntry("task.created")]);
    const box = (await composer()) as HTMLTextAreaElement;
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    expect(await screen.findByText("Write something before sending.")).toBeTruthy();
    fireEvent.change(box, { target: { value: "x".repeat(10_001) } });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    expect(
      await screen.findByText("Comments can be up to 10,000 characters. This one has 10,001."),
    ).toBeTruthy();
    expect(box.value).toHaveLength(10_001);
    expect(callsTo(calls, "POST", COMMENTS)).toHaveLength(0);
  });

  it("invites the first comment", async () => {
    open([changeEntry("task.created")]);
    expect(
      await screen.findByText("No comments yet. Ask a question or share an update."),
    ).toBeTruthy();
  });
});

describe("moving between tasks", () => {
  it("doesn't carry an unsent draft to another task", async () => {
    const parent = task({ number: 1, title: "Prepare laptop" });
    const sub = task({
      number: 2,
      title: "Order hardware",
      parentId: "t1",
      depth: 2,
      ancestors: [{ id: "t1", ref: "ONB-1", number: 1, title: "Prepare laptop" }],
    });
    mockFetch(
      projectHandlers([parent, sub], {
        extra: {
          "GET /api/workspaces/eng/tasks/ONB-1": () =>
            json({ task: parent, projectArchived: false }),
          "GET /api/workspaces/eng/tasks/ONB-2": () => json({ task: sub, projectArchived: false }),
        },
      }),
    );
    const { queryClient } = renderApp("/workspace/eng/t/ONB-2");
    // The parent is already cached, so the page switches without a loading state in between.
    queryClient.setQueryData(["task", "eng", "ONB-1"], { task: parent, projectArchived: false });
    await screen.findByRole("heading", { level: 1, name: "Order hardware" });
    fireEvent.change(await composer(), { target: { value: "For the subtask only" } });
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Task path" })).getByRole("link", {
        name: "Prepare laptop",
      }),
    );
    await screen.findByRole("heading", { level: 1, name: "Prepare laptop" });
    expect(((await composer()) as HTMLTextAreaElement).value).toBe("");
  });
});

describe("editing and deleting", () => {
  it("edits in place, and Cancel leaves the comment as it was", async () => {
    const mine = commentEntry({ id: "c1", body: "Odered it" });
    const calls = open([mine], {
      extra: {
        "PATCH /api/workspaces/eng/comments/c1": (body: unknown) =>
          json({
            comment: { ...mine.comment, body: (body as { body: string }).body, editedAt: 99 },
          }),
      },
    });
    await screen.findByText("Odered it");
    fireEvent.click(screen.getByRole("button", { name: /Comment actions/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const edit = (await screen.findByRole("combobox", {
      name: "Edit comment",
    })) as HTMLTextAreaElement;
    fireEvent.change(edit, { target: { value: "Changed my mind" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("combobox", { name: "Edit comment" })).toBeNull();
    expect(await screen.findByText("Odered it")).toBeTruthy();
    expect(callsTo(calls, "PATCH", "/api/workspaces/eng/comments/c1")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: /Comment actions/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const again = (await screen.findByRole("combobox", {
      name: "Edit comment",
    })) as HTMLTextAreaElement;
    fireEvent.change(again, { target: { value: "Ordered it" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("edited")).toBeTruthy();
    expect(screen.getByText("Ordered it")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Edit comment" })).toBeNull();
  });

  it("keeps the edit open with its text when the comment was deleted meanwhile", async () => {
    const mine = commentEntry({ id: "c1", body: "Original" });
    open([mine], {
      extra: {
        "PATCH /api/workspaces/eng/comments/c1": () =>
          json({ code: "COMMENT_DELETED", message: "This comment was deleted." }, 409),
      },
    });
    await screen.findByText("Original");
    fireEvent.click(screen.getByRole("button", { name: /Comment actions/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }));
    const edit = (await screen.findByRole("combobox", {
      name: "Edit comment",
    })) as HTMLTextAreaElement;
    fireEvent.change(edit, { target: { value: "My careful rewrite" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText(
        "This comment was deleted, so your changes weren't saved. Copy your text if you need it.",
      ),
    ).toBeTruthy();
    expect(edit.value).toBe("My careful rewrite");
  });

  it("deletes after a confirmation and leaves the placeholder", async () => {
    const mine = commentEntry({ id: "c1", body: "Delete me" });
    open([mine], {
      extra: {
        "DELETE /api/workspaces/eng/comments/c1": () =>
          json({
            comment: { ...mine.comment, body: null, deletedAt: 5, deletedBy: "u1" },
            task: { commentCount: 0 },
          }),
      },
    });
    await screen.findByText("Delete me");
    fireEvent.click(screen.getByRole("button", { name: /Comment actions/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Delete this comment? Nobody will be able to read it afterwards."),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Comment deleted")).toBeTruthy();
    expect(screen.queryByText("Delete me")).toBeNull();
    // Still named and timed, and its link can be copied (feature 014), but nothing more.
    expect(screen.getAllByText("Ana Pop").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Comment actions/ }));
    expect(await screen.findByRole("menuitem", { name: "Copy link" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
  });

  it("offers each person only the actions they may take", async () => {
    const entries = [
      commentEntry({ id: "mine", body: "Mine", authorId: "u1" }),
      commentEntry({ id: "theirs", body: "Theirs", authorId: "u2" }),
    ];
    open(entries);
    await screen.findByText("Theirs");
    // A Member: edit and delete their own comment; every comment's link can be copied.
    const [mine, theirs] = screen.getAllByRole("button", { name: /Comment actions/ });
    fireEvent.click(mine as HTMLElement);
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Copy link" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull());
    fireEvent.click(theirs as HTMLElement);
    expect(await screen.findByRole("menuitem", { name: "Copy link" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
  });

  it("lets an Admin delete someone else's comment but not edit it", async () => {
    open([commentEntry({ id: "theirs", body: "Theirs", authorId: "u2" })], { role: "admin" });
    await screen.findByText("Theirs");
    fireEvent.click(screen.getByRole("button", { name: /Comment actions/ }));
    expect(await screen.findByRole("menuitem", { name: "Delete" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull();
  });
});

describe("comment links (feature 014 User Story 2)", () => {
  it("copies a link that opens the task with the comment highlighted", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const entry = commentEntry(
      { id: "theirs", body: "Look here", authorId: "u2" },
      { sequence: 7 },
    );
    open([entry], { role: "viewer" });
    await screen.findByText("Look here");
    fireEvent.click(screen.getByRole("button", { name: /Comment actions/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const url = new URL(writeText.mock.calls[0]?.[0] as string);
    expect(url.pathname).toBe("/workspace/eng/t/ONB-1");
    expect(url.searchParams.get("highlight")).toBe(entry.id);
    expect(url.searchParams.get("through")).toBe("7");
    expect(await screen.findByText("Link copied")).toBeTruthy();
  });
});

describe("read-only threads", () => {
  it("tells Viewers why they can't comment, and offers only Copy link", async () => {
    open([commentEntry({ body: "Hello", authorId: "u1" })], { role: "viewer" });
    await screen.findByText("Hello");
    expect(
      screen.getByText("You're a Viewer here, so you can read comments but not write them."),
    ).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Add a comment" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Comment actions/ }));
    expect(await screen.findByRole("menuitem", { name: "Copy link" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
  });

  it("closes comments on an archived task or project", async () => {
    open([changeEntry("task.created")], {
      t: task({ number: 1, archivedAt: 5, archivedBy: "u2" }),
    });
    expect(await screen.findByText("This task is archived, so comments are closed.")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Add a comment" })).toBeNull();
  });

  it("closes comments in an archived project, which the page's banner explains once", async () => {
    open([changeEntry("task.created")], { archived: true });
    await region();
    expect(
      await screen.findAllByText(
        "This project is archived, so it's read-only. A workspace admin can restore it.",
      ),
    ).toHaveLength(1);
    expect(screen.queryByRole("combobox", { name: "Add a comment" })).toBeNull();
  });
});

describe("comment counts", () => {
  it("show on cards and list rows as '{count} comments', and not at zero", async () => {
    mockFetch(
      projectHandlers([task({ number: 1, commentCount: 2 }), task({ number: 2, commentCount: 0 })]),
    );
    renderApp("/workspace/eng/p/ONB/board");
    expect(await screen.findByRole("img", { name: "2 comments" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: /0 comments/ })).toBeNull();
  });

  it("show in the list view", async () => {
    const t1 = task({ number: 1, commentCount: 1 });
    mockFetch(
      projectHandlers([t1], {
        extra: {
          "GET /api/workspaces/eng/projects/ONB/tasks": () =>
            json({ items: [t1], nextCursor: null }),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/list");
    expect(await screen.findByRole("img", { name: "1 comment" })).toBeTruthy();
  });
});

describe("plugins on the timeline (feature 011)", () => {
  const ROBOT = { id: "r1", name: "Sample", image: null, inWorkspace: true };

  it("credits a plugin's change to it, via a plugin", async () => {
    open([changeEntry("task.updated", { priority: "high" }, { actorId: "r1", via: "plugin" })], {
      extra: {
        [`GET ${TIMELINE}`]: () =>
          json(
            page(
              [changeEntry("task.updated", { priority: "high" }, { actorId: "r1", via: "plugin" })],
              {
                people: { ...PEOPLE, r1: ROBOT },
              },
            ),
          ),
      },
    });
    const activity = await region();
    expect(await within(activity).findByText("via a plugin")).toBeTruthy();
    expect(within(activity).getByText(/^Sample /)).toBeTruthy();
  });

  it("leaves plugins' members out of mention suggestions", async () => {
    open([changeEntry("task.created")], {
      extra: {
        "GET /api/workspaces/eng/members": () =>
          json([
            {
              userId: "u2",
              name: "Bo Li",
              email: "bo@example.com",
              image: null,
              position: null,
              role: "member",
              robot: false,
            },
            {
              userId: "r1",
              name: "Sample",
              email: "r1@robots.invalid",
              image: null,
              position: null,
              role: "member",
              robot: true,
            },
          ]),
      },
    });
    const box = (await composer()) as HTMLTextAreaElement;
    // The members list loads after the composer.
    await waitFor(() => {
      fireEvent.change(box, { target: { value: "@", selectionStart: 1 } });
      expect(screen.getByRole("option", { name: "Bo Li" })).toBeTruthy();
    });
    expect(screen.queryByRole("option", { name: "Sample" })).toBeNull();
  });
});
