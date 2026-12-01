/**
 * Feature 008 User Stories 5 and 6 on the task page (FR-015, FR-016): the reaction bar with
 * counts, who reacted and toggling; resolving folds a thread into one line with "Show" and
 * "Reopen".
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";
import { commentEntry, page } from "./support/timeline";

afterEach(() => vi.unstubAllGlobals());

const TIMELINE = "/api/workspaces/eng/tasks/ONB-1/timeline";
const reactionPath = (emoji: string) =>
  `/api/workspaces/eng/comments/c1/reactions/${encodeURIComponent(emoji)}`;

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

describe("reactions (US5)", () => {
  it("shows each reaction's count and who reacted, and toggles the person's own", async () => {
    const entry = commentEntry({ id: "c1", body: "Fixed it", authorId: "u2" }, {});
    entry.comment = {
      ...entry.comment,
      reactions: [{ emoji: "👍", userIds: ["u1", "u2"] }],
    };
    const calls = open([entry], {
      extra: {
        [`DELETE ${reactionPath("👍")}`]: () =>
          json({ reactions: [{ emoji: "👍", userIds: ["u2"] }] }),
      },
    });
    const reaction = await screen.findByRole("button", {
      name: "Ana Pop and Bo Li reacted with 👍",
    });
    expect(reaction.textContent).toBe("👍2");
    // u1 is the signed-in person in these fixtures.
    expect(reaction.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(reaction);
    await waitFor(() => expect(callsTo(calls, "DELETE", reactionPath("👍"))).toHaveLength(1));
    expect(await screen.findByRole("button", { name: "Bo Li reacted with 👍" })).toBeTruthy();
  });

  it("adds one of the six from Add reaction", async () => {
    const calls = open([commentEntry({ id: "c1", body: "Hi", authorId: "u2" })], {
      extra: {
        [`PUT ${reactionPath("🎉")}`]: () =>
          json({ reactions: [{ emoji: "🎉", userIds: ["u1"] }] }),
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Add reaction" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["👍", "👎", "😄", "🎉", "❤️", "👀"]);
    fireEvent.click(items[3] as HTMLElement);
    await waitFor(() => expect(callsTo(calls, "PUT", reactionPath("🎉"))).toHaveLength(1));
    expect(await screen.findByRole("button", { name: "Ana Pop reacted with 🎉" })).toBeTruthy();
  });

  it("lets Viewers see who reacted but not react", async () => {
    const entry = commentEntry({ id: "c1", body: "Hi", authorId: "u2" });
    entry.comment = { ...entry.comment, reactions: [{ emoji: "👀", userIds: ["u2"] }] };
    open([entry], { role: "viewer" });
    const reaction = await screen.findByRole("button", { name: "Bo Li reacted with 👀" });
    expect(reaction.getAttribute("aria-disabled")).toBe("true");
    expect(reaction.getAttribute("title")).toBe("Bo Li reacted with 👀");
    expect(screen.queryByRole("button", { name: "Add reaction" })).toBeNull();
  });
});

describe("resolving a thread (US6)", () => {
  it("resolves from the menu, and folds a resolved thread with Show and Reopen", async () => {
    const top = commentEntry({ id: "c1", body: "Is the button fixed?", authorId: "u2" });
    const reply = commentEntry({ id: "r1", body: "Yes", parentId: "c1" });
    const thread = { ...top, replies: [reply] };
    const calls = open([thread], {
      extra: {
        "PUT /api/workspaces/eng/comments/c1/resolved": () =>
          json({ comment: { ...top.comment, resolved: { by: "u1", at: 1 } } }),
        "DELETE /api/workspaces/eng/comments/c1/resolved": () =>
          json({ comment: { ...top.comment, resolved: null } }),
      },
    });
    await screen.findByText("Is the button fixed?");
    const [menu] = screen.getAllByRole("button", { name: /Comment actions/ });
    fireEvent.click(menu as HTMLElement);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Resolve" }));
    await waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/workspaces/eng/comments/c1/resolved")).toHaveLength(1),
    );
    const line = await screen.findByText(/Ana Pop resolved a thread by Bo Li · 1 reply/);
    expect(screen.queryByText("Is the button fixed?")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(await screen.findByText("Is the button fixed?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(screen.queryByText("Is the button fixed?")).toBeNull();
    expect(line).toBeTruthy();
    const folded = await screen.findByText(/Ana Pop resolved a thread by Bo Li · 1 reply/);
    const row = folded.closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Reopen" }));
    await waitFor(() =>
      expect(callsTo(calls, "DELETE", "/api/workspaces/eng/comments/c1/resolved")).toHaveLength(1),
    );
    expect(await screen.findByText("Is the button fixed?")).toBeTruthy();
  });

  it("says so when a reaction can't be saved", async () => {
    open([commentEntry({ id: "c1", body: "Hi", authorId: "u2" })], {
      extra: {
        [`PUT ${reactionPath("👀")}`]: () => json({ code: "INTERNAL_ERROR", message: "x" }, 500),
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Add reaction" }));
    const items = await screen.findAllByRole("menuitem");
    fireEvent.click(items[5] as HTMLElement);
    expect(await screen.findByText("We couldn't save your reaction. Try again.")).toBeTruthy();
  });

  it("opens a resolved thread that a link points into", async () => {
    const top = commentEntry({
      id: "c1",
      body: "Is it done?",
      authorId: "u2",
      resolved: { by: "u1", at: 1 },
    });
    const reply = commentEntry({ id: "r1", body: "Linked reply", parentId: "c1" });
    const t = task({ number: 1, title: "Prepare laptop" });
    mockFetch(
      projectHandlers([t], {
        role: "member",
        extra: {
          "GET /api/workspaces/eng/tasks/ONB-1": () => json({ task: t, projectArchived: false }),
          [`GET ${TIMELINE}`]: () => json(page([{ ...top, replies: [reply] }])),
        },
      }),
    );
    renderApp(`/workspace/eng/t/ONB-1?highlight=${reply.id}&through=${top.sequence}`);
    expect(await screen.findByText("Linked reply")).toBeTruthy();
  });

  it("offers Viewers Show but not Reopen", async () => {
    const top = commentEntry({
      id: "c1",
      body: "Done",
      authorId: "u2",
      resolved: { by: "u2", at: 1 },
    });
    open([top], { role: "viewer" });
    expect(await screen.findByText(/Bo Li resolved a thread by Bo Li · 0 replies/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reopen" })).toBeNull();
  });
});
