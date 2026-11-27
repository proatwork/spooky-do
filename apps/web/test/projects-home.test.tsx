/** Feature 003 FR-001–FR-006, US4 1–2: the workspace home's projects and the sidebar's list. */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { suggestKey } from "../src/components/projects/CreateProjectDialog";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { COLUMNS, PROJECT, projectHandlers } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
});

function home(projects: unknown[], role = "member", extra = {}) {
  return mockFetch({
    ...projectHandlers([], { role }),
    "GET /api/workspaces/eng/projects": () => json(projects),
    ...extra,
  });
}

describe("workspace home", () => {
  it("lists projects with their key and open tasks, and the sidebar lists them too", async () => {
    home([
      { ...PROJECT, openTaskCount: 1 },
      { ...PROJECT, id: "p2", key: "HIR", name: "Hiring", openTaskCount: 12 },
    ]);
    renderApp("/workspace/eng");
    const link = await screen.findByRole("link", { name: /Onboarding.*ONB.*1 open task/ });
    expect(link.getAttribute("href")).toBe("/workspace/eng/p/ONB");
    expect(screen.getByRole("link", { name: /Hiring.*HIR.*12 open tasks/ })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(await within(nav).findByRole("link", { name: "Hiring" })).toBeTruthy();
  });

  it("offers Members the first project when there's none", async () => {
    home([]);
    renderApp("/workspace/eng");
    expect(await screen.findByRole("heading", { name: "No projects yet." })).toBeTruthy();
    expect(screen.getByText("Create the first project to start tracking work.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create project" })).toBeTruthy();
  });

  it("tells Viewers there are none, without offering to create one", async () => {
    home([], "viewer");
    renderApp("/workspace/eng");
    expect(await screen.findByRole("heading", { name: "No projects yet." })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create project" })).toBeNull();
    expect(screen.queryByText("Create the first project to start tracking work.")).toBeNull();
  });
});

describe("creating a project", () => {
  it("suggests a key from the name", () => {
    expect(suggestKey("Customer Onboarding")).toBe("CO");
    expect(suggestKey("Onboarding")).toBe("ONBO");
    expect(suggestKey("2026 Plan Q1")).toBe("PQ");
    expect(suggestKey("2026 Plan")).toBe("");
    expect(suggestKey("x")).toBe("");
  });

  it("creates it and opens its board", async () => {
    const calls = home([], "member", {
      "POST /api/workspaces/eng/projects": (body: unknown) =>
        json({ project: { ...PROJECT, ...(body as object) }, columns: COLUMNS }, 201),
    });
    const { router } = renderApp("/workspace/eng");
    fireEvent.click(await screen.findByRole("button", { name: "Create project" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Onboarding" } });
    expect((within(dialog).getByLabelText("Key") as HTMLInputElement).value).toBe("ONBO");
    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "onb" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create project" }));

    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/workspace/eng/p/ONB/board"),
    );
    expect(callsTo(calls, "POST", "/api/workspaces/eng/projects")[0]?.body).toEqual({
      name: "Onboarding",
      key: "ONB",
    });
  });

  it("shows a taken key under the key field, and an invalid one", async () => {
    home([], "member", {
      "POST /api/workspaces/eng/projects": () =>
        json(
          {
            code: "PROJECT_KEY_TAKEN",
            message: "ONB is already used by Hiring in this workspace.",
            details: { key: "ONB", projectName: "Hiring" },
          },
          409,
        ),
    });
    renderApp("/workspace/eng");
    fireEvent.click(await screen.findByRole("button", { name: "Create project" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Onboarding" } });
    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "1AB" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(
      await within(dialog).findByText(
        "Use 2 to 6 capital letters or digits, starting with a letter.",
      ),
    ).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText("Key"), { target: { value: "ONB" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(
      await within(dialog).findByText("ONB is already used by Hiring in this workspace."),
    ).toBeTruthy();
  });
});
