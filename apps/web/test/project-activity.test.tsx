/** Feature 004 User Story 4: a project's Activity view (FR-017–FR-019, contracts/ui-contract.md). */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { EMPTY_TIMELINE, projectHandlers, task } from "./support/projects";
import { changeEntry, PEOPLE } from "./support/timeline";

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
});

const ACTIVITY = "/api/workspaces/eng/projects/ONB/activity";
const BO = "bobobobobobobobobobobobobobobo02";
const onTask = (ref: string, title: string) => ({ task: { id: `t-${ref}`, ref, title } });

function open(handler: (body: unknown, url: URL) => Response) {
  const calls = mockFetch(
    projectHandlers([task({ number: 1 })], { extra: { [`GET ${ACTIVITY}`]: handler } }),
  );
  renderApp("/workspace/eng/p/ONB/activity");
  return calls;
}

describe("project activity", () => {
  it("lists entries newest first, each naming and linking to its task", async () => {
    const people = {
      ...PEOPLE,
      [BO]: { id: BO, name: "Bo Ionescu", image: null, inWorkspace: true },
    };
    const items = [
      {
        ...changeEntry("comment.created", { commentId: "c1" }, { kind: "comment", actorId: "u2" }),
        ...onTask("ONB-2", "Set up accounts"),
        excerpt: `Done, @[Bo](mention:${BO}) can log in`,
      },
      {
        ...changeEntry("task.moved", { columnId: "wfc_done", fromColumnId: "wfc_todo" }),
        ...onTask("ONB-1", "Prepare laptop"),
      },
      { ...changeEntry("project.updated", { name: "Onboarding" }), task: null },
    ];
    open(() => json({ items, nextCursor: null, people, tasks: {} }));
    expect(await screen.findByRole("heading", { level: 1, name: "Onboarding" })).toBeTruthy();
    const list = await screen.findByRole("list", { name: "Project activity" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(
      within(rows[0] as HTMLElement)
        .getByRole("link", { name: "ONB-2 Set up accounts" })
        .getAttribute("href"),
    ).toBe("/workspace/eng/p/ONB/activity?task=ONB-2");
    expect(rows[0]?.textContent).toContain("Bo Li commented");
    expect(rows[0]?.textContent).toContain("Done, @Bo Ionescu can log in");
    expect(rows[1]?.textContent).toContain("Ana Pop moved this from To Do to Done");
    expect(rows[2]?.textContent).toContain('Ana Pop renamed the project to "Onboarding"');
    expect(within(rows[2] as HTMLElement).queryByRole("link")).toBeNull();
  });

  it("cuts a long comment short", async () => {
    const excerpt = `${"word ".repeat(55)}@[Bo Li](mention:${BO.slice(0, 10)}`.slice(0, 280);
    open(() =>
      json({
        items: [
          {
            ...changeEntry("comment.created", { commentId: "c1" }, { kind: "comment" }),
            ...onTask("ONB-1", "Prepare laptop"),
            excerpt,
          },
        ],
        nextCursor: null,
        people: PEOPLE,
        tasks: {},
      }),
    );
    const list = await screen.findByRole("list", { name: "Project activity" });
    const text = within(list).getByText(/^word word/).textContent ?? "";
    expect(text.endsWith("…")).toBe(true);
    expect(text).not.toContain("@[");
  });

  it("loads older entries, and filters to comments", async () => {
    const calls = open((_b, url) => {
      if (url.searchParams.get("filter") === "comments") {
        return json({
          ...EMPTY_TIMELINE,
          people: PEOPLE,
          items: [
            {
              ...changeEntry("comment.created", { commentId: "c1" }, { kind: "comment" }),
              ...onTask("ONB-1", "Prepare laptop"),
              excerpt: "Only the talk",
            },
          ],
        });
      }
      if (url.searchParams.get("cursor") === "next") {
        return json({
          ...EMPTY_TIMELINE,
          items: [{ ...changeEntry("project.created"), task: null }],
        });
      }
      return json({
        ...EMPTY_TIMELINE,
        people: PEOPLE,
        items: [{ ...changeEntry("task.created"), ...onTask("ONB-1", "Prepare laptop") }],
        nextCursor: "next",
      });
    });
    const list = await screen.findByRole("list", { name: "Project activity" });
    fireEvent.click(screen.getByRole("button", { name: "Show older activity" }));
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(2));
    fireEvent.click(screen.getByRole("radio", { name: "Comments only" }));
    await waitFor(() =>
      expect(callsTo(calls, "GET", ACTIVITY).some((c) => c.search === "?filter=comments")).toBe(
        true,
      ),
    );
    const filtered = await screen.findByRole("list", { name: "Project activity" });
    expect(await within(filtered).findByText("Only the talk")).toBeTruthy();
    expect(within(filtered).getAllByRole("listitem")).toHaveLength(1);
  });

  it("says when nothing has happened yet", async () => {
    open(() => json(EMPTY_TIMELINE));
    expect(await screen.findByText("Nothing has happened in this project yet.")).toBeTruthy();
  });

  it("is one of the project's views", async () => {
    open(() => json(EMPTY_TIMELINE));
    const link = await screen.findByRole("link", { name: "Activity" });
    expect(link.getAttribute("href")).toBe("/workspace/eng/p/ONB/activity");
  });
});
