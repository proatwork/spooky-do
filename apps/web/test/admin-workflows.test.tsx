/**
 * Feature 009 User Story 5 (contracts/ui-contract.md "Admin → Workflows"): the company templates,
 * the default first, the company default, and the same editor with workspace counts.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, type Handlers, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, USER, WS } from "./support/projects";
import { STARTER } from "./support/workflows";

afterEach(() => {
  vi.unstubAllGlobals();
});

const SUPPORT = {
  ...STARTER,
  id: "wft_support",
  name: "Alpha support",
  isCompanyDefault: false,
  version: 2,
  usage: { projects: 4, workspaces: 2 },
};
const SETTINGS = {
  defaultTemplateId: "wft_starter",
  inheritsCompanyDefault: true,
  allowDetach: true,
};

function handlers(extra: Handlers = {}): Handlers {
  return projectHandlers([], {
    extra: {
      "GET /api/me": () =>
        json({
          user: { ...USER, isDeploymentAdmin: true },
          workspaces: [{ ...WS, role: "admin" }],
        }),
      // By name, as the server sends them: the default isn't first.
      "GET /api/admin/templates": () => json({ templates: [SUPPORT, STARTER], settings: SETTINGS }),
      "GET /api/admin/templates/wft_support": () => json({ template: SUPPORT }),
      ...extra,
    },
  });
}

describe("Admin → Workflows", () => {
  it("lists the company templates, the default first and marked", async () => {
    mockFetch(handlers());
    renderApp("/settings/deployment/workflows");
    expect(await screen.findByRole("heading", { level: 1, name: "Workflows" })).toBeTruthy();
    // Settings → Deployment → Workflows; the workspace heading has a Workflows link too.
    expect(
      screen.getAllByRole("link", { name: "Workflows" }).map((l) => l.getAttribute("href")),
    ).toContain("/settings/deployment/workflows");
    const list = await screen.findByRole("list", { name: "Templates" });
    expect(
      within(list)
        .getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(["StarterDefaultCompany", "Alpha supportCompany"]);
    expect(within(list).getByText("Used by 4 projects in 2 workspaces")).toBeTruthy();
    expect(within(list).getAllByRole("button", { name: "Make company default" })).toHaveLength(1);
  });

  it("makes another template the company default", async () => {
    const calls = mockFetch(
      handlers({
        "PUT /api/admin/workflow-settings": () => json({ defaultTemplateId: "wft_support" }),
      }),
    );
    renderApp("/settings/deployment/workflows");
    fireEvent.click(await screen.findByRole("button", { name: "Make company default" }));
    await waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/admin/workflow-settings")[0]?.body).toEqual({
        defaultTemplateId: "wft_support",
      }),
    );
  });

  it("creates a company template from the company default", async () => {
    const created = {
      ...SUPPORT,
      id: "wft_new",
      name: "Ops",
      usage: { projects: 0, workspaces: 0 },
    };
    const calls = mockFetch(
      handlers({
        "POST /api/admin/templates": () => json({ template: created }, 201),
        "GET /api/admin/templates/wft_new": () => json({ template: created }),
      }),
    );
    renderApp("/settings/deployment/workflows");
    fireEvent.click(await screen.findByRole("button", { name: "New template" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Start from") as HTMLSelectElement).value).toBe(
      "wft_starter",
    );
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Ops" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create template" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Ops" })).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/admin/templates")[0]?.body).toEqual({
      name: "Ops",
      fromTemplateId: "wft_starter",
    });
  });

  it("edits a company template with the same editor, through the admin routes", async () => {
    const calls = mockFetch(
      handlers({
        "PATCH /api/admin/templates/wft_support/columns/wfc_done": () =>
          json({ template: { ...SUPPORT, version: 3 } }),
      }),
    );
    renderApp("/settings/deployment/workflows/wft_support");
    expect(await screen.findByRole("heading", { level: 1, name: "Alpha support" })).toBeTruthy();
    expect(screen.getByText("Used by 4 projects in 2 workspaces")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Actions for Done" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move up" }));
    await waitFor(() =>
      expect(
        callsTo(calls, "PATCH", "/api/admin/templates/wft_support/columns/wfc_done")[0]?.body,
      ).toEqual({ after: "wfc_todo", version: 2 }),
    );
  });

  it("refuses to delete a template in use with counts only", async () => {
    mockFetch(
      handlers({
        "DELETE /api/admin/templates/wft_support": () =>
          json(
            {
              code: "TEMPLATE_IN_USE",
              message: "This workflow can't be deleted while projects use it or it's a default.",
              details: { projects: 4, workspaces: 2, isDefault: false },
            },
            409,
          ),
      }),
    );
    renderApp("/settings/deployment/workflows/wft_support");
    fireEvent.click(await screen.findByRole("button", { name: "Delete template" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete template" }));
    expect(
      await within(dialog).findByText(
        "Alpha support can't be deleted while 4 projects use it or it's a default.",
      ),
    ).toBeTruthy();
    expect(within(dialog).getByText("Used by 4 projects in 2 workspaces")).toBeTruthy();
    expect(within(dialog).queryByRole("listitem")).toBeNull();
  });
});
