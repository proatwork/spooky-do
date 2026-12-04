/**
 * Feature 010 web: the palette (FR-001, US1), the board and list filters (FR-002, FR-016, US2),
 * chips kept in step with the text (FR-009) and the search page (US4).
 */
import "../src/i18n";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilterBar } from "../src/components/search/FilterBar";
import { buildTree } from "../src/components/search/FilteredTree";
import type { SearchResult } from "../src/lib/search";
import { callsTo, json, mockFetch, pageWidthClasses, renderApp } from "./helpers";
import { COLUMNS, projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
});

const seg = (text: string, match = false) => ({ text, match });

function result(over: {
  ref: string;
  title: string;
  id?: string;
  ancestors?: SearchResult["ancestors"];
}): SearchResult {
  const { ref, title, id, ...rest } = over;
  return {
    task: {
      id: id ?? `id-${ref}`,
      ref,
      title,
      columnId: "wfc_todo",
      statusCategory: "todo",
      priority: "none",
      dueDate: null,
      archivedAt: null,
    },
    workspace: { id: "eng", name: "Engineering" },
    project: { key: "ONB", name: "Onboarding" },
    column: { name: "To Do" },
    ancestors: [],
    title: [seg(title.slice(0, 3), true), seg(title.slice(3))],
    excerpt: null,
    comment: null,
    ...rest,
  } as SearchResult;
}

const page = (items: SearchResult[], extra: Record<string, unknown> = {}) =>
  json({ items, nextCursor: null, total: items.length, problems: [], jump: null, ...extra });

describe("the palette", () => {
  it("opens with mod+K and with / outside text fields, and opens a result by keyboard", async () => {
    const calls = mockFetch(
      projectHandlers([task({ number: 1 })], {
        extra: {
          "GET /api/search": () =>
            page([
              result({ ref: "ONB-1", title: "Laptop setup" }),
              result({ ref: "ONB-2", title: "Laptop bag" }),
            ]),
          "GET /api/workspaces/eng/tasks/ONB-2": () =>
            json({ task: task({ number: 2, title: "Laptop bag" }), projectArchived: false }),
        },
      }),
    );
    const { router } = renderApp("/workspace/eng/p/ONB/board");
    await screen.findByRole("heading", { level: 1, name: "Onboarding" });
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const input = await screen.findByRole("combobox", { name: "Search tasks" });
    fireEvent.change(input, { target: { value: "lap" } });
    const list = await screen.findByRole("listbox", { name: "Results" });
    await within(list).findAllByRole("option");
    expect(callsTo(calls, "GET", "/api/search")[0]?.search).toContain("q=lap");
    // Matched words are marked.
    expect(within(list).getAllByText("Lap")[0]?.tagName).toBe("MARK");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(within(list).getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/workspace/eng/t/ONB-2"));
  });

  it("ignores / typed into a text field", async () => {
    mockFetch(projectHandlers([]));
    renderApp("/workspace/eng/p/ONB/board");
    const box = await screen.findByRole("searchbox", { name: "Filter tasks" });
    fireEvent.keyDown(box, { key: "/" });
    expect(screen.queryByRole("combobox", { name: "Search tasks" })).toBeNull();
  });

  it("jumps straight to a task number, and explains what it didn't understand", async () => {
    mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/search": (_b, url) =>
            url.searchParams.get("q") === "ONB-7"
              ? page([], { jump: { ref: "ONB-7", workspaceId: "eng" } })
              : page([], { problems: [{ code: "unknown_label", raw: "label:vendor" }] }),
          "GET /api/workspaces/eng/tasks/ONB-7": () =>
            json({ task: task({ number: 7 }), projectArchived: false }),
        },
      }),
    );
    const { router } = renderApp("/workspace/eng/p/ONB/board");
    await screen.findByRole("heading", { level: 1, name: "Onboarding" });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByRole("combobox", { name: "Search tasks" });
    fireEvent.change(input, { target: { value: "label:vendor" } });
    expect(await screen.findByText("No label called vendor.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "ONB-7" } });
    await waitFor(() => expect(screen.queryByText("No label called vendor.")).toBeNull());
    // The jump is the first option, and Enter opens it.
    const option = await screen.findByRole("option", { name: "ONB-7" });
    expect(option.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/workspace/eng/t/ONB-7"));
  });
});

function Harness({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  return (
    <>
      <FilterBar
        value={text}
        onChange={setText}
        options={{
          priority: [
            { value: "high", label: "High" },
            { value: "low", label: "Low" },
          ],
        }}
      />
      <output data-testid="text">{text}</output>
    </>
  );
}

describe("the filter bar (FR-009)", () => {
  it("shows what the text says on the chips, and rewrites the text from a chip", async () => {
    render(<Harness initial="laptop priority:low" />);
    const chip = screen.getByRole("button", { name: "Priority: Low" });
    fireEvent.click(chip);
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "High" }));
    await waitFor(() =>
      expect(screen.getByTestId("text").textContent).toBe("laptop priority:high"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Priority: High" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Any" }));
    await waitFor(() => expect(screen.getByTestId("text").textContent).toBe("laptop"));
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(screen.getByTestId("text").textContent).toBe("");
  });
});

describe("the project filters (US2)", () => {
  it("filters each board column through the server, with match counts and the query in the address", async () => {
    const calls = mockFetch(
      projectHandlers([task({ number: 1, title: "Laptop" })], {
        extra: Object.fromEntries(
          COLUMNS.map((c) => [
            `GET /api/workspaces/eng/projects/ONB/columns/${c.id}/tasks`,
            (_b: unknown, url: URL) =>
              json(
                url.searchParams.get("q")
                  ? {
                      items: c.id === "wfc_todo" ? [task({ number: 1, title: "Laptop" })] : [],
                      nextCursor: null,
                      total: c.id === "wfc_todo" ? 1 : 0,
                    }
                  : { items: [], nextCursor: null, total: 0 },
              ),
          ]),
        ),
      }),
    );
    renderApp("/workspace/eng/p/ONB/board?q=lapt");
    expect(await screen.findByText("1 matching")).toBeTruthy();
    expect((await screen.findAllByText("No tasks match this filter.")).length).toBe(2);
    const filtered = callsTo(
      calls,
      "GET",
      "/api/workspaces/eng/projects/ONB/columns/wfc_todo/tasks",
    );
    expect(filtered.some((c) => c.search.includes("q=lapt"))).toBe(true);
    expect(
      (screen.getByRole("searchbox", { name: "Filter tasks" }) as HTMLInputElement).value,
    ).toBe("lapt");
  });

  it("shows list matches under their ancestors, the ancestors dimmed and marked", async () => {
    mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/search": () =>
            page([
              result({
                ref: "ONB-3",
                title: "Laptop child",
                ancestors: [{ id: "id-ONB-1", ref: "ONB-1", number: 1, title: "Parent" }],
              }),
            ]),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/list?q=lapt");
    const results = await screen.findByRole("list", { name: "Results" });
    expect(await within(results).findByText("Parent")).toBeTruthy();
    expect(within(results).getByText("(Doesn't match)", { exact: false })).toBeTruthy();
    expect(within(results).getByText("Lap").tagName).toBe("MARK");
  });

  it("builds one tree from many chains, sharing ancestors", () => {
    const tree = buildTree([
      result({
        ref: "ONB-3",
        title: "A",
        ancestors: [{ id: "p", ref: "ONB-1", number: 1, title: "P" }],
      }),
      result({
        ref: "ONB-4",
        title: "B",
        ancestors: [{ id: "p", ref: "ONB-1", number: 1, title: "P" }],
      }),
      result({ ref: "ONB-1", title: "P", id: "p" }),
    ]);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.match?.task.ref).toBe("ONB-1");
    expect(tree[0]?.children.map((c) => c.ref)).toEqual(["ONB-3", "ONB-4"]);
  });
});

describe("the search page (US4)", () => {
  it("runs the query from the address, groups by workspace, explains problems and shows more", async () => {
    let calls = 0;
    mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/search": (_b, url) => {
            calls++;
            return url.searchParams.get("cursor")
              ? page([result({ ref: "ONB-9", title: "Later one" })])
              : json({
                  items: [result({ ref: "ONB-1", title: "First one" })],
                  nextCursor: "25",
                  total: 26,
                  problems: [{ code: "bad_priority", raw: "priority:huge" }],
                  jump: null,
                });
          },
        },
      }),
    );
    renderApp("/search?q=one%20priority:huge");
    expect(await screen.findByText("26 results")).toBeTruthy();
    expect(pageWidthClasses(screen.getByRole("heading", { level: 1 }))).toEqual([]); // 017 FR-004
    expect(screen.getByText("huge isn't a priority.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Engineering" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("ONB-9")).toBeTruthy();
    expect(calls).toBe(2);
  });
});

describe("the query in the address (FR-004)", () => {
  it("follows a change made elsewhere instead of writing the old text back", async () => {
    const calls = mockFetch(
      projectHandlers([], {
        extra: {
          "GET /api/search": (_b, url) =>
            page([result({ ref: "ONB-1", title: `For ${url.searchParams.get("q")}` })]),
        },
      }),
    );
    const { router } = renderApp("/search?q=foo");
    const box = (await screen.findByRole("searchbox", {
      name: "Search tasks",
    })) as HTMLInputElement;
    expect(box.value).toBe("foo");
    await router.navigate({ to: "/search", search: { q: "bar" } });
    await waitFor(() => expect(box.value).toBe("bar"));
    await new Promise((r) => setTimeout(r, 300));
    expect(router.state.location.search).toMatchObject({ q: "bar" });
    expect(callsTo(calls, "GET", "/api/search").at(-1)?.search).toContain("q=bar");
  });
});
