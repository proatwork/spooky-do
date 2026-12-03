/**
 * Feature 009 User Stories 6 and 7 (contracts/ui-contract.md "New project form", "Project
 * settings → Workflow"; FR-019–FR-022): choosing a workflow for a new project, the settings line
 * everyone sees, detaching with its confirmation and lock, the mapping dialog for switching and
 * linking, a detached project's inline editor, and Members seeing no actions.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, type Handlers, json, mockFetch, renderApp } from "./helpers";
import { COLUMNS, PROJECT, PROJECT_TEMPLATE, projectHandlers } from "./support/projects";
import { SETTINGS, STARTER, TEAM } from "./support/workflows";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const TEMPLATES = "/api/workspaces/eng/templates";
const PROJECT_PATH = "/api/workspaces/eng/projects/ONB";
const PREVIEW = `${PROJECT_PATH}/workflow/preview`;
const CHANGE = `${PROJECT_PATH}/workflow`;
const OWN = {
  ...STARTER,
  id: "wft_own",
  scope: "project",
  isCompanyDefault: false,
  usage: { projects: 1 },
};

function handlers(
  role: string,
  {
    settings = SETTINGS,
    template = PROJECT_TEMPLATE,
    extra = {},
  }: { settings?: typeof SETTINGS; template?: unknown; extra?: Handlers } = {},
): Handlers {
  return projectHandlers([], {
    role,
    extra: {
      [`GET ${TEMPLATES}`]: () => json({ templates: [TEAM, STARTER], settings }),
      [`GET ${TEMPLATES}/wft_own`]: () => json({ template: OWN }),
      [`GET ${PROJECT_PATH}`]: () =>
        json({ project: PROJECT, columns: COLUMNS, movingColumns: [], template, taskCount: 4 }),
      ...extra,
    },
  });
}

/** The project's columns with their counts, and the server's default mapping onto Team flow. */
const PREVIEW_BODY = {
  columns: [
    { ...COLUMNS[0], tasks: 3 },
    { ...COLUMNS[1], tasks: 1 },
    { ...COLUMNS[2], tasks: 0 },
  ],
  target: TEAM,
  mapping: { wfc_todo: "c_todo", wfc_in_progress: "c_review", wfc_done: "c_done" },
};

const section = async () =>
  (await screen.findByRole("heading", { level: 2, name: "Workflow" })).closest(
    "section",
  ) as HTMLElement;

describe("New project form → Workflow", () => {
  it("preselects the workspace default, previews the chosen columns and sends templateId", async () => {
    const calls = mockFetch(
      handlers("member", {
        extra: {
          "POST /api/workspaces/eng/projects": (body) =>
            json({ project: { ...PROJECT, ...(body as object) }, columns: COLUMNS }, 201),
        },
      }),
    );
    renderApp("/workspace/eng");
    fireEvent.click(await screen.findByRole("button", { name: "Add project" }));
    const dialog = await screen.findByRole("dialog");
    const select = (await within(dialog).findByLabelText("Workflow")) as HTMLSelectElement;
    expect(select.value).toBe("wft_team");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Team flow (default)", "Starter"]);
    const strip = within(dialog).getByRole("list", { name: "Columns of Team flow" });
    expect(
      within(strip)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Backlog", "To Do", "Review", "Done"]);

    fireEvent.change(select, { target: { value: "wft_starter" } });
    expect(within(dialog).getByRole("list", { name: "Columns of Starter" })).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Support" } });
    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "SUP" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create project" }));
    await waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/projects")[0]?.body).toEqual({
        name: "Support",
        key: "SUP",
        templateId: "wft_starter",
      }),
    );
  });

  it("doesn't ask for the templates until the form opens", async () => {
    const calls = mockFetch(handlers("member"));
    renderApp("/workspace/eng");
    await screen.findByRole("button", { name: "Add project" });
    expect(callsTo(calls, "GET", TEMPLATES)).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Add project" }));
    await waitFor(() => expect(callsTo(calls, "GET", TEMPLATES)).toHaveLength(1));
  });
});

describe("Project settings → Workflow", () => {
  it("tells Members which workflow the project uses, without actions", async () => {
    mockFetch(handlers("member"));
    renderApp("/workspace/eng/p/ONB/settings");
    const s = await section();
    expect(s.querySelector("p.text-ink")?.textContent).toBe("Uses the Starter workflow.");
    expect(within(s).getByRole("link", { name: "Starter" }).getAttribute("href")).toBe(
      "/settings/workspace/eng/workflows/wft_starter",
    );
    expect(within(s).queryByRole("button")).toBeNull();
  });

  it("tells Members a detached project has its own columns, without the editor", async () => {
    mockFetch(
      handlers("member", { template: { id: "wft_own", name: "Starter", scope: "project" } }),
    );
    renderApp("/workspace/eng/p/ONB/settings");
    const s = await section();
    expect(within(s).getByText("Has its own columns.")).toBeTruthy();
    expect(within(s).queryByRole("button")).toBeNull();
    expect(within(s).queryByRole("link")).toBeNull();
  });

  it("detaches after the confirmation, then reloads the project", async () => {
    const calls = mockFetch(
      handlers("admin", {
        extra: {
          [`POST ${CHANGE}`]: () => json({ project: PROJECT, columns: COLUMNS, movingColumns: [] }),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/settings");
    const s = await section();
    const detach = within(s).getByRole("button", { name: "Use its own columns" });
    await waitFor(() => expect((detach as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(detach);
    const dialog = await screen.findByRole("dialog", { name: "Use its own columns" });
    expect(
      within(dialog).getByText(
        "This project gets its own copy of the Starter columns. Changes to Starter won't apply to it any more.",
      ),
    ).toBeTruthy();
    const reads = callsTo(calls, "GET", PROJECT_PATH).length;
    fireEvent.click(within(dialog).getByRole("button", { name: "Use its own columns" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(callsTo(calls, "POST", CHANGE).map((c) => c.body)).toEqual([{ action: "detach" }]);
    expect(callsTo(calls, "GET", PROJECT_PATH).length).toBeGreaterThan(reads);
  });

  it("keeps the server's reason in the confirmation when detaching fails", async () => {
    mockFetch(
      handlers("admin", {
        extra: {
          [`POST ${CHANGE}`]: () =>
            json(
              {
                code: "WORKFLOW_CHANGE_RUNNING",
                message:
                  "Another change to this workflow is still running. Try again when it finishes.",
              },
              409,
            ),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/settings");
    const s = await section();
    const detach = within(s).getByRole("button", { name: "Use its own columns" });
    await waitFor(() => expect((detach as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(detach);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Use its own columns" }));
    expect(
      await within(dialog).findByText(
        "Another change to this workflow is still running. Try again when it finishes.",
      ),
    ).toBeTruthy();
  });

  it("disables detaching with the reason while the workspace locks it", async () => {
    mockFetch(handlers("admin", { settings: { ...SETTINGS, allowDetach: false } }));
    renderApp("/workspace/eng/p/ONB/settings");
    const s = await section();
    const lock =
      "This workspace doesn't let projects have their own columns. A workspace admin can change that in Settings → Workflows.";
    expect(await within(s).findByText(lock)).toBeTruthy();
    const detach = within(s).getByRole("button", { name: "Use its own columns" });
    expect((detach as HTMLButtonElement).disabled).toBe(true);
    expect(
      document.getElementById(detach.getAttribute("aria-describedby") ?? "")?.textContent,
    ).toBe(lock);
    expect(within(s).getByRole("button", { name: "Switch workflow…" })).toBeTruthy();
  });

  it("switches with a mapping prefilled from the default, sending every column", async () => {
    const calls = mockFetch(
      handlers("admin", {
        extra: {
          [`GET ${PREVIEW}`]: () => json(PREVIEW_BODY),
          [`POST ${CHANGE}`]: () => json({ project: PROJECT, columns: COLUMNS, movingColumns: [] }),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/settings");
    const s = await section();
    fireEvent.click(within(s).getByRole("button", { name: "Switch workflow…" }));
    const dialog = await screen.findByRole("dialog", { name: "Switch workflow" });
    // The current template isn't offered.
    const choice = (await within(dialog).findByLabelText("Workflow")) as HTMLSelectElement;
    expect(
      within(choice)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Team flow"]);
    expect(await within(dialog).findByText("Choose where tasks in each column go.")).toBeTruthy();
    expect(callsTo(calls, "GET", PREVIEW)[0]?.search).toBe("?templateId=wft_team");

    const todo = within(dialog).getByLabelText("To Do (3 tasks)") as HTMLSelectElement;
    const doing = within(dialog).getByLabelText("In Progress (1 task)") as HTMLSelectElement;
    const done = within(dialog).getByLabelText("Done (0 tasks)") as HTMLSelectElement;
    expect([todo.value, doing.value, done.value]).toEqual(["c_todo", "c_review", "c_done"]);
    expect(
      within(todo)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Backlog", "To Do", "Review", "Done"]);
    fireEvent.change(doing, { target: { value: "c_todo" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Switch" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(callsTo(calls, "POST", CHANGE).map((c) => c.body)).toEqual([
      {
        action: "link",
        templateId: "wft_team",
        mapping: { wfc_todo: "c_todo", wfc_in_progress: "c_todo", wfc_done: "c_done" },
      },
    ]);
  });

  it("maps the project's current columns on every opening, not a cached preview's", async () => {
    let preview: unknown = PREVIEW_BODY;
    mockFetch(handlers("admin", { extra: { [`GET ${PREVIEW}`]: () => json(preview) } }));
    renderApp("/workspace/eng/p/ONB/settings");
    const s = await section();
    fireEvent.click(within(s).getByRole("button", { name: "Switch workflow…" }));
    let dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByLabelText("To Do (3 tasks)")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Meanwhile the project gained a column.
    const review = { id: "wfc_review", name: "Review", category: "in_progress", color: "neutral" };
    preview = {
      ...PREVIEW_BODY,
      columns: [...PREVIEW_BODY.columns, { ...review, icon: "eye", tasks: 2 }],
      mapping: { ...PREVIEW_BODY.mapping, wfc_review: "c_review" },
    };
    fireEvent.click(within(s).getByRole("button", { name: "Switch workflow…" }));
    dialog = await screen.findByRole("dialog");
    const row = (await within(dialog).findByLabelText("Review (2 tasks)")) as HTMLSelectElement;
    expect(row.value).toBe("c_review");
  });

  it("still offers detaching when the workspace's settings can't be read", async () => {
    mockFetch(
      handlers("admin", {
        extra: { [`GET ${TEMPLATES}`]: () => json({ code: "INTERNAL", message: "Oops" }, 500) },
      }),
    );
    renderApp("/workspace/eng/p/ONB/settings");
    const s = await section();
    const detach = within(s).getByRole("button", { name: "Use its own columns" });
    expect((detach as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the server's sentence in the mapping dialog when the change is refused", async () => {
    mockFetch(
      handlers("admin", {
        extra: {
          [`GET ${PREVIEW}`]: () => json(PREVIEW_BODY),
          [`POST ${CHANGE}`]: () =>
            json(
              {
                code: "PROJECT_ARCHIVED",
                message: "This project is archived, so it's read-only.",
              },
              409,
            ),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/settings");
    fireEvent.click(within(await section()).getByRole("button", { name: "Switch workflow…" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Switch" }));
    expect(
      await within(dialog).findByText("This project is archived, so it's read-only."),
    ).toBeTruthy();
  });

  it("gives a detached project's Admins its editor inline and Link to a workflow", async () => {
    const calls = mockFetch(
      handlers("admin", {
        template: { id: "wft_own", name: "Starter", scope: "project" },
        extra: {
          [`GET ${PREVIEW}`]: (_, url) =>
            json(
              url.searchParams.get("templateId") === "wft_starter"
                ? { ...PREVIEW_BODY, target: STARTER, mapping: {} }
                : PREVIEW_BODY,
            ),
          [`POST ${CHANGE}`]: () => json({ project: PROJECT, columns: COLUMNS, movingColumns: [] }),
        },
      }),
    );
    renderApp("/workspace/eng/p/ONB/settings");
    const s = await section();
    expect(within(s).getByText("Has its own columns.")).toBeTruthy();
    expect(await within(s).findByRole("heading", { level: 3, name: "Starter" })).toBeTruthy();
    expect(within(s).getByRole("button", { name: "Reorder To Do" })).toBeTruthy();
    expect(within(s).getByRole("button", { name: "Add column" })).toBeTruthy();
    // Its own columns can't be renamed or deleted, only linked away.
    expect(within(s).queryByRole("button", { name: "Rename" })).toBeNull();
    expect(within(s).queryByRole("button", { name: "Delete template" })).toBeNull();
    expect(within(s).queryByRole("button", { name: "Use its own columns" })).toBeNull();

    fireEvent.click(within(s).getByRole("button", { name: "Link to a workflow…" }));
    const dialog = await screen.findByRole("dialog", { name: "Link to a workflow" });
    const choice = (await within(dialog).findByLabelText("Workflow")) as HTMLSelectElement;
    expect(
      within(choice)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Team flow", "Starter"]);
    fireEvent.change(choice, { target: { value: "wft_starter" } });
    // A mapping the server left out falls back to the target's first column.
    const todo = (await within(dialog).findByLabelText("To Do (3 tasks)")) as HTMLSelectElement;
    expect(todo.value).toBe("wfc_todo");
    expect(callsTo(calls, "GET", PREVIEW).map((c) => c.search)).toContain(
      "?templateId=wft_starter",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Link" }));
    await waitFor(() => expect(callsTo(calls, "POST", CHANGE)).toHaveLength(1));
    expect(callsTo(calls, "POST", CHANGE)[0]?.body).toEqual({
      action: "link",
      templateId: "wft_starter",
      mapping: { wfc_todo: "wfc_todo", wfc_in_progress: "wfc_todo", wfc_done: "wfc_todo" },
    });
  });
});
