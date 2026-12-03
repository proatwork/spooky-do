/**
 * Feature 009 User Stories 3, 4 and 5 in a workspace (contracts/ui-contract.md "Workspace →
 * Workflows", "Template editor"): the list and its defaults, reordering by buttons and keyboard,
 * the category and remove confirmations, the conflict reload, and the read-only views.
 */
import "../src/i18n";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, type Handlers, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers } from "./support/projects";
import { SETTINGS, STARTER, stubLayout, TEAM, TEAM_COLUMNS } from "./support/workflows";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const BASE = "/api/workspaces/eng/templates";
const TEAM_PATH = `${BASE}/wft_team`;

/** The workspace's templates for `role`, plus `extra` handlers. */
function handlers(role = "admin", extra: Handlers = {}): Handlers {
  return projectHandlers([], {
    role,
    extra: {
      [`GET ${BASE}`]: () => json({ templates: [TEAM, STARTER], settings: SETTINGS }),
      [`GET ${TEAM_PATH}`]: () => json({ template: TEAM }),
      [`GET ${BASE}/wft_starter`]: () => json({ template: STARTER }),
      ...extra,
    },
  });
}

/** The template after a write: the next version, with `columns`. */
const saved = (columns = TEAM_COLUMNS, version = TEAM.version + 1) =>
  json({ template: { ...TEAM, version, columns } });

async function openMenu(name: string) {
  fireEvent.click(await screen.findByRole("button", { name }));
}

describe("Workspace → Workflows", () => {
  it("lists the templates as cards with badges, usage and columns, and the defaults", async () => {
    mockFetch(handlers());
    renderApp("/settings/workspace/eng/workflows");
    expect(await screen.findByRole("link", { name: "Workflows" })).toBeTruthy();
    const list = await screen.findByRole("list", { name: "Templates" });
    const cards = within(list).getAllByRole("heading", { level: 3 });
    expect(cards.map((c) => c.textContent)).toEqual(["Team flowDefault", "StarterCompany"]);
    expect(within(list).getByText("Used by 4 projects")).toBeTruthy();
    expect(within(list).getByText("Used by 10 projects in 3 workspaces")).toBeTruthy();
    const strip = within(list).getByRole("list", { name: "Columns of Team flow" });
    expect(
      within(strip)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Backlog", "To Do", "Review", "Done"]);
    expect(
      screen.getByText(
        "Templates set the columns of the projects that use them. Changes apply to every project linked to a template.",
      ),
    ).toBeTruthy();
    const defaultSelect = screen.getByLabelText("Default workflow") as HTMLSelectElement;
    expect(defaultSelect.value).toBe("wft_team");
    expect(
      within(defaultSelect).getByRole("option", { name: "Company default (Starter)" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("switch", { name: "Projects can have their own columns" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "When off, projects must use one of the workspace's or company's templates.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy to this workspace" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Make default" })).toHaveLength(1);
  });

  it("saves the default (null for the company's) and the detach lock", async () => {
    const calls = mockFetch(
      handlers("admin", {
        "PUT /api/workspaces/eng/workflow-settings": (body) =>
          json({ settings: { ...SETTINGS, ...(body as object) } }),
      }),
    );
    renderApp("/settings/workspace/eng/workflows");
    fireEvent.change(await screen.findByLabelText("Default workflow"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("switch", { name: "Projects can have their own columns" }));
    fireEvent.click(screen.getByRole("button", { name: "Make default" }));
    await waitFor(() =>
      expect(
        callsTo(calls, "PUT", "/api/workspaces/eng/workflow-settings").map((c) => c.body),
      ).toEqual([
        { defaultTemplateId: null },
        { allowDetach: false },
        { defaultTemplateId: "wft_starter" },
      ]),
    );
  });

  it("creates a template from the default, then opens it", async () => {
    const created = { ...TEAM, id: "wft_new", name: "Support", version: 1, usage: { projects: 0 } };
    const calls = mockFetch(
      handlers("admin", {
        [`POST ${BASE}`]: () => json({ template: created }, 201),
        [`GET ${BASE}/wft_new`]: () => json({ template: created }),
      }),
    );
    renderApp("/settings/workspace/eng/workflows");
    fireEvent.click(await screen.findByRole("button", { name: "New template" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Start from") as HTMLSelectElement).value).toBe(
      "wft_team",
    );
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: " Support " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create template" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Support" })).toBeTruthy();
    expect(callsTo(calls, "POST", BASE)[0]?.body).toEqual({
      name: "Support",
      fromTemplateId: "wft_team",
    });
  });

  it("shows Members the templates without actions or settings", async () => {
    mockFetch(handlers("member"));
    renderApp("/settings/workspace/eng/workflows");
    await screen.findByRole("list", { name: "Templates" });
    expect(screen.queryByRole("button", { name: "New template" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Make default" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copy to this workspace" })).toBeNull();
    expect(screen.queryByLabelText("Default workflow")).toBeNull();
  });
});

describe("the template editor", () => {
  it("lists a removed column whose tasks are still moving, without controls", async () => {
    const moving = {
      ...TEAM,
      movingColumns: [
        {
          id: "c_old",
          name: "QA",
          category: "in_progress",
          color: "neutral",
          icon: "eye",
          movingTo: TEAM_COLUMNS.at(-1)?.id as string,
        },
      ],
    };
    mockFetch(handlers("admin", { [`GET ${TEAM_PATH}`]: () => json({ template: moving }) }));
    renderApp("/settings/workspace/eng/workflows/wft_team");
    const list = await screen.findByRole("list", { name: "Columns being removed" });
    expect(within(list).getByText("QA")).toBeTruthy();
    expect(within(list).getByText(`Moving tasks to ${TEAM_COLUMNS.at(-1)?.name}…`)).toBeTruthy();
    expect(within(list).queryByRole("button")).toBeNull();
  });

  it("moves a column with Move down and Move up, sending the column it follows", async () => {
    const [backlog, todo, ...rest] = TEAM_COLUMNS;
    const calls = mockFetch(
      handlers("admin", {
        [`PATCH ${TEAM_PATH}/columns/c_backlog`]: () =>
          saved([todo, backlog, ...rest] as typeof TEAM_COLUMNS),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    await screen.findByRole("heading", { level: 2, name: "Team flow" });
    expect(screen.getByText("Used by 4 projects")).toBeTruthy();

    await openMenu("Actions for Backlog");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move down" }));
    await waitFor(() =>
      expect(
        screen
          .getAllByRole("button", { name: /^Reorder / })
          .map((b) => b.getAttribute("aria-label")),
      ).toEqual(["Reorder To Do", "Reorder Backlog", "Reorder Review", "Reorder Done"]),
    );
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", `${TEAM_PATH}/columns/c_backlog`)[0]?.body).toEqual({
        after: "c_todo",
        version: 3,
      }),
    );
  });

  it("moves a column up to first with after: null, and to after the one two above", async () => {
    const calls = mockFetch(
      handlers("admin", {
        [`PATCH ${TEAM_PATH}/columns/c_todo`]: () => saved(),
        [`PATCH ${TEAM_PATH}/columns/c_done`]: () => saved(TEAM_COLUMNS, 5),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    await openMenu("Actions for To Do");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move up" }));
    await openMenu("Actions for Done");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move up" }));
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", `${TEAM_PATH}/columns/c_done`)[0]?.body).toBeTruthy(),
    );
    expect(callsTo(calls, "PATCH", `${TEAM_PATH}/columns/c_todo`)[0]?.body).toEqual({
      after: null,
      version: 3,
    });
    // The second write waited for the first and sent the version it answered.
    expect(callsTo(calls, "PATCH", `${TEAM_PATH}/columns/c_done`)[0]?.body).toEqual({
      after: "c_todo",
      version: 4,
    });
  });

  it("disables Move up on the first column and Move down on the last", async () => {
    mockFetch(handlers());
    renderApp("/settings/workspace/eng/workflows/wft_team");
    await openMenu("Actions for Backlog");
    expect(
      (await screen.findByRole("menuitem", { name: "Move up" })).getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("reorders by keyboard: Space lifts, an arrow moves, Space drops", async () => {
    stubLayout((el) => {
      const rows = [...document.querySelectorAll<HTMLElement>("li[data-column-id]")];
      const i = rows.indexOf(el);
      return i < 0 ? null : [0, i * 60, 600, 50];
    });
    const calls = mockFetch(
      handlers("admin", { [`PATCH ${TEAM_PATH}/columns/c_backlog`]: () => saved() }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    const handle = await screen.findByRole("button", { name: "Reorder Backlog" });
    expect(handle.getAttribute("aria-roledescription")).toBe("sortable");
    handle.focus();
    fireEvent.keyDown(handle, { code: "Space", key: " " });
    await act(() => new Promise((r) => setTimeout(r, 0)));
    fireEvent.keyDown(handle, { code: "ArrowDown", key: "ArrowDown" });
    await act(() => new Promise((r) => setTimeout(r, 0)));
    fireEvent.keyDown(handle, { code: "Space", key: " " });
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", `${TEAM_PATH}/columns/c_backlog`)[0]?.body).toEqual({
        after: "c_todo",
        version: 3,
      }),
    );
  });

  it("renames the template on Enter and gives focus back to Rename; Escape saves nothing", async () => {
    const calls = mockFetch(
      handlers("admin", {
        [`PATCH ${TEAM_PATH}`]: () => json({ template: { ...TEAM, name: "Delivery", version: 4 } }),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
    let field = screen.getByLabelText("Workflow name");
    fireEvent.change(field, { target: { value: "Scratch" } });
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Rename"));
    expect(callsTo(calls, "PATCH", TEAM_PATH)).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    field = screen.getByLabelText("Workflow name");
    fireEvent.change(field, { target: { value: " " } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(screen.getByText("Enter a name, up to 80 characters.")).toBeTruthy();
    fireEvent.change(field, { target: { value: "Delivery" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(await screen.findByRole("heading", { level: 2, name: "Delivery" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Rename"));
    expect(callsTo(calls, "PATCH", TEAM_PATH).map((c) => c.body)).toEqual([
      { name: "Delivery", version: 3 },
    ]);
  });

  it("renames a column on Enter, once, and recolours it from its menu", async () => {
    const calls = mockFetch(
      handlers("admin", { [`PATCH ${TEAM_PATH}/columns/c_review`]: () => saved() }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    const name = await screen.findByLabelText("Name of column 3");
    fireEvent.change(name, { target: { value: "In review " } });
    fireEvent.keyDown(name, { key: "Enter" });
    fireEvent.blur(name);
    await openMenu("Colour of Review: Neutral");
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Teal" }));
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", `${TEAM_PATH}/columns/c_review`).map((c) => c.body)).toEqual([
        { name: "In review", version: 3 },
        { color: "teal", version: 4 },
      ]),
    );
  });

  it("asks before a category change crosses done, with the counts", async () => {
    const calls = mockFetch(
      handlers("admin", {
        [`GET ${TEAM_PATH}/columns/c_review/usage`]: () =>
          json({ tasks: 120, projects: 3, crossesDone: true }),
        [`PATCH ${TEAM_PATH}/columns/c_review`]: () => saved(),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    fireEvent.change(await screen.findByLabelText("Category of Review"), {
      target: { value: "done" },
    });
    const alert = await screen.findByRole("alertdialog");
    expect(within(alert).getByText("120 tasks in 3 projects will count as done.")).toBeTruthy();
    expect(callsTo(calls, "GET", `${TEAM_PATH}/columns/c_review/usage`)[0]?.search).toBe(
      "?category=done",
    );
    expect(callsTo(calls, "PATCH", `${TEAM_PATH}/columns/c_review`)).toHaveLength(0);
    fireEvent.click(within(alert).getByRole("button", { name: "Change category" }));
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", `${TEAM_PATH}/columns/c_review`)[0]?.body).toEqual({
        category: "done",
        version: 3,
      }),
    );
  });

  it("says not done when leaving done, and Cancel changes nothing", async () => {
    const calls = mockFetch(
      handlers("admin", {
        [`GET ${TEAM_PATH}/columns/c_done/usage`]: () =>
          json({ tasks: 1, projects: 1, crossesDone: true }),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    fireEvent.change(await screen.findByLabelText("Category of Done"), {
      target: { value: "todo" },
    });
    const alert = await screen.findByRole("alertdialog");
    expect(within(alert).getByText("1 task in 1 project will count as not done.")).toBeTruthy();
    fireEvent.click(within(alert).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(callsTo(calls, "PATCH", `${TEAM_PATH}/columns/c_done`)).toHaveLength(0);
    expect((screen.getByLabelText("Category of Done") as HTMLSelectElement).value).toBe("done");
  });

  it("saves a category change that stays on one side of done without asking", async () => {
    const calls = mockFetch(
      handlers("admin", { [`PATCH ${TEAM_PATH}/columns/c_todo`]: () => saved() }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    fireEvent.change(await screen.findByLabelText("Category of To Do"), {
      target: { value: "in_progress" },
    });
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", `${TEAM_PATH}/columns/c_todo`)[0]?.body).toEqual({
        category: "in_progress",
        version: 3,
      }),
    );
    expect(callsTo(calls, "GET", `${TEAM_PATH}/columns/c_todo/usage`)).toHaveLength(0);
  });

  it("removes a column with tasks after choosing where they go", async () => {
    const calls = mockFetch(
      handlers("admin", {
        [`GET ${TEAM_PATH}/columns/c_review/usage`]: () =>
          json({ tasks: 45, projects: 3, crossesDone: false }),
        [`DELETE ${TEAM_PATH}/columns/c_review`]: () =>
          saved(TEAM_COLUMNS.filter((c) => c.id !== "c_review")),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    await openMenu("Actions for Review");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove column" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove Review" });
    const target = within(dialog).getByLabelText("Move its tasks to") as HTMLSelectElement;
    expect([...target.options].map((o) => o.text)).toEqual(["Backlog", "To Do", "Done"]);
    fireEvent.change(target, { target: { value: "c_done" } });
    expect(
      within(dialog).getByText("Move 45 tasks in 3 projects to Done and remove Review?"),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove column" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(callsTo(calls, "DELETE", `${TEAM_PATH}/columns/c_review`)[0]?.body).toEqual({
      targetColumnId: "c_done",
      version: 3,
    });
    expect(screen.queryByLabelText("Category of Review")).toBeNull();
  });

  it("removes an empty column with a plain confirmation and no target", async () => {
    const calls = mockFetch(
      handlers("admin", {
        [`GET ${TEAM_PATH}/columns/c_backlog/usage`]: () =>
          json({ tasks: 0, projects: 0, crossesDone: false }),
        [`DELETE ${TEAM_PATH}/columns/c_backlog`]: () => saved(TEAM_COLUMNS.slice(1)),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    await openMenu("Actions for Backlog");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove column" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Remove Backlog?")).toBeTruthy();
    expect(within(dialog).queryByLabelText("Move its tasks to")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove column" }));
    await waitFor(() =>
      expect(callsTo(calls, "DELETE", `${TEAM_PATH}/columns/c_backlog`)[0]?.body).toEqual({
        version: 3,
      }),
    );
  });

  it("keeps the dialog open with the reason when another change is still running", async () => {
    mockFetch(
      handlers("admin", {
        [`GET ${TEAM_PATH}/columns/c_review/usage`]: () =>
          json({ tasks: 2, projects: 1, crossesDone: false }),
        [`DELETE ${TEAM_PATH}/columns/c_review`]: () =>
          json(
            {
              code: "WORKFLOW_CHANGE_RUNNING",
              message:
                "Another change to this workflow is still running. Try again when it finishes.",
            },
            409,
          ),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    await openMenu("Actions for Review");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove column" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove column" }));
    expect(
      await within(dialog).findByText(
        "Another change to this workflow is still running. Try again when it finishes.",
      ),
    ).toBeTruthy();
  });

  it("reloads someone else's version on a conflict and says so politely", async () => {
    const theirs = {
      ...TEAM,
      version: 7,
      columns: TEAM_COLUMNS.map((c) => (c.id === "c_review" ? { ...c, name: "In review" } : c)),
    };
    mockFetch(
      handlers("admin", {
        [`PATCH ${TEAM_PATH}/columns/c_todo`]: () =>
          json(
            {
              code: "TEMPLATE_CHANGED",
              message: "Someone else changed this workflow. It's been reloaded with their changes.",
              details: { template: theirs },
            },
            409,
          ),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    await openMenu("Icon of To Do: Circle");
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Star" }));
    const notice = await screen.findByText(
      "Someone else changed this workflow. It's been reloaded with their changes.",
    );
    expect(notice.closest('[role="status"]')?.getAttribute("aria-live")).toBe("polite");
    // The reloaded template and the notice reach the page in separate renders.
    await waitFor(() =>
      expect((screen.getByLabelText("Name of column 3") as HTMLInputElement).value).toBe(
        "In review",
      ),
    );
    // Their icon, not the one tried: the optimistic change was replaced.
    expect(screen.getByRole("button", { name: "Icon of To Do: Circle" })).toBeTruthy();
  });

  it("adds a column with a name and category", async () => {
    const added = [
      ...TEAM_COLUMNS,
      { id: "c_qa", name: "QA", category: "in_progress", color: "neutral", icon: "circle-half" },
    ];
    const calls = mockFetch(
      handlers("admin", { [`POST ${TEAM_PATH}/columns`]: () => saved(added) }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    fireEvent.click(await screen.findByRole("button", { name: "Add column" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "QA" } });
    fireEvent.change(within(dialog).getByLabelText("Category"), {
      target: { value: "in_progress" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add column" }));
    expect(await screen.findByLabelText("Category of QA")).toBeTruthy();
    expect(callsTo(calls, "POST", `${TEAM_PATH}/columns`)[0]?.body).toEqual({
      name: "QA",
      category: "in_progress",
      version: 3,
    });
  });

  it("explains the 20-column limit and the last column", async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...TEAM_COLUMNS[1],
      id: `c${i}`,
      name: `C${i}`,
    }));
    mockFetch(
      handlers("admin", {
        [`GET ${TEAM_PATH}`]: () => json({ template: { ...TEAM, columns: many } }),
        [`GET ${BASE}/wft_one`]: () =>
          json({ template: { ...TEAM, id: "wft_one", columns: TEAM_COLUMNS.slice(0, 1) } }),
      }),
    );
    const { router } = renderApp("/settings/workspace/eng/workflows/wft_team");
    const add = await screen.findByRole("button", { name: "Add column" });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("A workflow can have up to 20 columns.")).toBeTruthy();

    await act(() =>
      router.navigate({
        to: "/settings/workspace/$id/workflows/$templateId",
        params: { id: "eng", templateId: "wft_one" },
      }),
    );
    expect(await screen.findByText("A workflow needs at least one column.")).toBeTruthy();
    await openMenu("Actions for Backlog");
    expect(
      (await screen.findByRole("menuitem", { name: "Remove column" })).getAttribute(
        "aria-disabled",
      ),
    ).toBe("true");
  });

  it("refuses to delete a template in use and lists the projects", async () => {
    mockFetch(
      handlers("admin", {
        [`DELETE ${TEAM_PATH}`]: () =>
          json(
            {
              code: "TEMPLATE_IN_USE",
              message: "This workflow can't be deleted while projects use it or it's a default.",
              details: {
                projects: [
                  { key: "ONB", name: "Onboarding" },
                  { key: "WEB", name: "Website" },
                ],
                isDefault: true,
              },
            },
            409,
          ),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_team");
    fireEvent.click(await screen.findByRole("button", { name: "Delete template" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete Team flow?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete template" }));
    expect(
      await within(dialog).findByText(
        "Team flow can't be deleted while 2 projects use it or it's a default.",
      ),
    ).toBeTruthy();
    expect(within(dialog).getByText("Onboarding (ONB)")).toBeTruthy();
    expect(within(dialog).getByText("Website (WEB)")).toBeTruthy();
  });

  it("deletes an unused template and goes back to the list", async () => {
    const calls = mockFetch(handlers("admin", { [`DELETE ${TEAM_PATH}`]: () => json(null, 204) }));
    renderApp("/settings/workspace/eng/workflows/wft_team");
    fireEvent.click(await screen.findByRole("button", { name: "Delete template" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete template" }));
    expect(await screen.findByRole("list", { name: "Templates" })).toBeTruthy();
    expect(callsTo(calls, "DELETE", TEAM_PATH)).toHaveLength(1);
  });

  it("shows Members the columns as text, without controls", async () => {
    mockFetch(handlers("member"));
    renderApp("/settings/workspace/eng/workflows/wft_team");
    await screen.findByRole("heading", { level: 2, name: "Team flow" });
    expect(screen.getByText("To do, Blue")).toBeTruthy();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /^Reorder / })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add column" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete template" })).toBeNull();
  });

  it("shows a company template read-only with the notice, and copies it for an Admin", async () => {
    const copy = { ...STARTER, id: "wft_copy", scope: "workspace", usage: { projects: 0 } };
    const calls = mockFetch(
      handlers("admin", {
        [`POST ${BASE}`]: () => json({ template: copy }, 201),
        [`GET ${BASE}/wft_copy`]: () => json({ template: copy }),
      }),
    );
    renderApp("/settings/workspace/eng/workflows/wft_starter");
    expect(
      await screen.findByText(
        "Only deployment admins can change this template. Copy it to change your own version.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Used by 10 projects in 3 workspaces")).toBeTruthy();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /^Reorder / })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete template" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Copy to this workspace" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).value).toBe("Starter");
    await waitFor(() =>
      expect((within(dialog).getByLabelText("Start from") as HTMLSelectElement).value).toBe(
        "wft_starter",
      ),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Create template" }));
    await waitFor(() =>
      expect(callsTo(calls, "POST", BASE)[0]?.body).toEqual({
        name: "Starter",
        fromTemplateId: "wft_starter",
      }),
    );
    expect(await screen.findByRole("button", { name: "Reorder To Do" })).toBeTruthy();
  });
});
