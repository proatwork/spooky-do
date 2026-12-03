/**
 * Feature 009 User Story 2 (contracts/ui-contract.md "Workspace → Labels"; FR-003, FR-007): the
 * labels table with task counts, creating, renaming inline, recolouring, the Admin-only delete
 * with its count, the name-taken and limit sentences, the empty state, and Viewers reading only.
 */
import "../src/i18n";
import { MAX_LABELS_PER_WORKSPACE } from "@ppm/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, type Handlers, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const LABELS_PATH = "/api/workspaces/eng/labels";
const BUG = { id: "l_bug", name: "Bug", color: "rose", taskCount: 37 };
const UX = { id: "l_ux", name: "UX", color: "neutral", taskCount: 1 };

function handlers(role: string, labels: unknown[] = [BUG, UX], extra: Handlers = {}): Handlers {
  return projectHandlers([], {
    role,
    extra: { [`GET ${LABELS_PATH}`]: () => json({ labels }), ...extra },
  });
}

const table = () => screen.findByRole("table", { name: "Labels" });

describe("Workspace → Labels", () => {
  it("lists every label with its chip and task count, from Settings", async () => {
    mockFetch(handlers("member"));
    renderApp("/workspace/eng");
    // Feature 016: Settings at the bottom of the sidebar, then Labels under the workspace heading.
    fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
    const nav = await screen.findByRole("navigation", { name: "Main" });
    fireEvent.click(await within(nav).findByRole("link", { name: "Labels" }));
    const rows = within(await table()).getAllByRole("row");
    expect(rows.map((r) => within(r).queryAllByRole("cell")[0]?.textContent ?? null)).toEqual([
      null,
      "Bug",
      "UX",
    ]);
    expect(within(rows[1] as HTMLElement).getByRole("cell", { name: "37" })).toBeTruthy();
    expect(
      within(rows[1] as HTMLElement)
        .getByText("Bug")
        .closest("[data-accent]")
        ?.getAttribute("data-accent"),
    ).toBe("rose");
  });

  it("renames inline: Enter saves, Escape cancels", async () => {
    const calls = mockFetch(
      handlers("member", [BUG, UX], {
        [`PATCH ${LABELS_PATH}/l_bug`]: (body) => json({ label: { ...BUG, ...(body as object) } }),
      }),
    );
    renderApp("/settings/workspace/eng/labels");
    await table();
    fireEvent.click(screen.getByRole("button", { name: "Rename UX" }));
    const ux = screen.getByRole("textbox", { name: "New name for UX" });
    fireEvent.change(ux, { target: { value: "Design" } });
    fireEvent.keyDown(ux, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "New name for UX" })).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rename UX" })),
    );

    fireEvent.click(screen.getByRole("button", { name: "Rename Bug" }));
    const bug = screen.getByRole("textbox", { name: "New name for Bug" });
    fireEvent.change(bug, { target: { value: "  Bugs " } });
    fireEvent.keyDown(bug, { key: "Enter" });
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: "New name for Bug" })).toBeNull(),
    );
    expect(callsTo(calls, "PATCH", `${LABELS_PATH}/l_bug`).map((c) => c.body)).toEqual([
      { name: "Bugs" },
    ]);
    expect(callsTo(calls, "PATCH", `${LABELS_PATH}/l_ux`)).toHaveLength(0);
    // The list is fetched again for the new name.
    expect(callsTo(calls, "GET", LABELS_PATH).length).toBeGreaterThan(1);
  });

  it("cancels the rename when focus leaves the field, saving nothing", async () => {
    const calls = mockFetch(handlers("member"));
    renderApp("/settings/workspace/eng/labels");
    await table();
    fireEvent.click(screen.getByRole("button", { name: "Rename Bug" }));
    const field = screen.getByRole("textbox", { name: "New name for Bug" });
    fireEvent.change(field, { target: { value: "Bugs" } });
    fireEvent.blur(field);
    expect(screen.queryByRole("textbox", { name: "New name for Bug" })).toBeNull();
    expect(screen.getByText("Bug")).toBeTruthy();
    expect(callsTo(calls, "PATCH", `${LABELS_PATH}/l_bug`)).toHaveLength(0);
  });

  it("says the name is taken, naming it, and keeps the field open", async () => {
    mockFetch(
      handlers("member", [BUG, UX], {
        [`PATCH ${LABELS_PATH}/l_bug`]: () =>
          json(
            { code: "LABEL_NAME_TAKEN", message: "There's already a label with that name." },
            409,
          ),
      }),
    );
    renderApp("/settings/workspace/eng/labels");
    await table();
    fireEvent.click(screen.getByRole("button", { name: "Rename Bug" }));
    const field = screen.getByRole("textbox", { name: "New name for Bug" });
    fireEvent.change(field, { target: { value: "ux" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toBe(
      "There's already a label called ux.",
    );
    expect(screen.getByRole("textbox", { name: "New name for Bug" })).toBeTruthy();
  });

  it("recolours from the preset swatches", async () => {
    const calls = mockFetch(
      handlers("member", [BUG, UX], {
        [`PATCH ${LABELS_PATH}/l_bug`]: (body) => json({ label: { ...BUG, ...(body as object) } }),
      }),
    );
    renderApp("/settings/workspace/eng/labels");
    await table();
    fireEvent.click(screen.getByRole("button", { name: "Colour of Bug: Rose" }));
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitemradio")
        .map((i) => i.textContent),
    ).toEqual([
      "Neutral",
      "Blue",
      "Indigo",
      "Violet",
      "Rose",
      "Orange",
      "Green",
      "Teal",
      "Graphite",
    ]);
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Teal" }));
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", `${LABELS_PATH}/l_bug`).map((c) => c.body)).toEqual([
        { color: "teal" },
      ]),
    );
  });

  it("lets Admins delete after confirming how many tasks lose the label", async () => {
    let labels = [BUG, UX];
    const calls = mockFetch(
      projectHandlers([], {
        role: "admin",
        extra: {
          [`GET ${LABELS_PATH}`]: () => json({ labels }),
          [`DELETE ${LABELS_PATH}/l_bug`]: () => {
            labels = [UX];
            return json({ removedFrom: 37 });
          },
        },
      }),
    );
    renderApp("/settings/workspace/eng/labels");
    await table();
    fireEvent.click(screen.getByRole("button", { name: "Delete Bug" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete Bug?" });
    expect(
      within(dialog).getByText(
        "Delete the label Bug? It's removed from 37 tasks. This can't be undone.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete label" }));
    await waitFor(() => expect(screen.queryByText("Bug")).toBeNull());
    expect(callsTo(calls, "DELETE", `${LABELS_PATH}/l_bug`)).toHaveLength(1);
  });

  it("says one task in the singular", async () => {
    mockFetch(handlers("admin"));
    renderApp("/settings/workspace/eng/labels");
    await table();
    fireEvent.click(screen.getByRole("button", { name: "Delete UX" }));
    expect(
      await screen.findByText(
        "Delete the label UX? It's removed from 1 task. This can't be undone.",
      ),
    ).toBeTruthy();
  });

  it("gives Members rename and colour, but not Delete", async () => {
    mockFetch(handlers("member"));
    renderApp("/settings/workspace/eng/labels");
    await table();
    expect(screen.getByRole("button", { name: "Rename Bug" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Colour of Bug: Rose" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New label" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete Bug" })).toBeNull();
  });

  it("lets Viewers read only", async () => {
    mockFetch(handlers("viewer"));
    renderApp("/settings/workspace/eng/labels");
    const rows = within(await table()).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "New label" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Rename / })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Colour of / })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Delete / })).toBeNull();
    expect(within(rows[0] as HTMLElement).getAllByRole("columnheader")).toHaveLength(2);
  });

  it("shows the empty state", async () => {
    mockFetch(handlers("viewer", []));
    renderApp("/settings/workspace/eng/labels");
    expect(
      await screen.findByText("No labels yet. Add them from any task, or create one here."),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("creates a label with a name and colour", async () => {
    let labels: unknown[] = [];
    const calls = mockFetch(
      projectHandlers([], {
        role: "member",
        extra: {
          [`GET ${LABELS_PATH}`]: () => json({ labels }),
          [`POST ${LABELS_PATH}`]: (body) => {
            const label = { id: "l_new", ...(body as object), taskCount: 0 };
            labels = [label];
            return json({ label }, 201);
          },
        },
      }),
    );
    renderApp("/settings/workspace/eng/labels");
    fireEvent.click(await screen.findByRole("button", { name: "New label" }));
    const dialog = await screen.findByRole("dialog", { name: "New label" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create label" }));
    expect(
      await within(dialog).findByText("Enter a label name, up to 40 characters."),
    ).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: " Docs " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Colour: Neutral" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Green" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Create label" }));
    expect(await screen.findByRole("table", { name: "Labels" })).toBeTruthy();
    expect(callsTo(calls, "POST", LABELS_PATH).map((c) => c.body)).toEqual([
      { name: "Docs", color: "green" },
    ]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows the server's limit sentence when creating fails", async () => {
    const limit =
      "This workspace has 200 labels, the most it can have. An admin can delete unused ones.";
    mockFetch(
      handlers("member", [BUG], {
        [`POST ${LABELS_PATH}`]: () => json({ code: "LABEL_LIMIT", message: limit }, 409),
      }),
    );
    renderApp("/settings/workspace/eng/labels");
    fireEvent.click(await screen.findByRole("button", { name: "New label" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Docs" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create label" }));
    expect(await within(dialog).findByText(limit)).toBeTruthy();
  });

  it("explains the limit beside a disabled New label at 200 labels", async () => {
    const many = Array.from({ length: MAX_LABELS_PER_WORKSPACE }, (_, i) => ({
      id: `l${i}`,
      name: `L${String(i).padStart(3, "0")}`,
      color: "neutral",
      taskCount: 0,
    }));
    mockFetch(handlers("member", many));
    renderApp("/settings/workspace/eng/labels");
    await table();
    const button = screen.getByRole("button", { name: "New label" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    const hint = document.getElementById(button.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe(
      "This workspace has 200 labels, the most it can have. An admin can delete unused ones.",
    );
  });
});
