/**
 * The workspace switcher (001 FR-009, FR-016; feature 002 FR-002, Edge Cases "Many workspaces").
 * The behaviour tests come from 001's header.test.tsx; only the roles changed, because the list
 * is now a filterable combobox (options, not menu items).
 */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspaceSwitcher } from "../src/components/WorkspaceSwitcher";
import { callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

const USER = {
  id: "u1",
  name: "Ana Pop",
  email: "ana@example.com",
  image: null,
  position: null,
  isDeploymentAdmin: false,
  mustChangePassword: false,
  appearance: { theme: "auto", accent: "blue" },
};
const WORKSPACES = [
  { id: "eng", name: "Engineering", role: "admin", archived: false },
  { id: "hr", name: "HR", role: "member", archived: false },
  { id: "old", name: "Old Projects", role: "member", archived: true },
];

function Switcher() {
  return <WorkspaceSwitcher currentId="eng" />;
}

function renderSwitcher(handlers: Handlers = {}, workspaces = WORKSPACES) {
  const calls = mockFetch({ "GET /api/me": () => json({ user: USER, workspaces }), ...handlers });
  const { router, queryClient } = renderRoutes({ "/workspace/$id": Switcher }, "/workspace/eng");
  return { calls, router, queryClient };
}

async function openList() {
  fireEvent.click(await screen.findByRole("button", { name: /Switch workspace$/ }));
  return screen.findByRole("listbox");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("workspace switcher", () => {
  it("is named Switch workspace and shows the open workspace", async () => {
    renderSwitcher();
    const trigger = await screen.findByRole("button", { name: /Switch workspace$/ });
    expect(trigger.textContent).toBe("Engineering");
    // WCAG 2.5.3: the name starts with the visible text.
    expect(screen.getByRole("button", { name: "Engineering Switch workspace" })).toBe(trigger);
  });

  it("lists the active workspaces and hides archived ones", async () => {
    renderSwitcher();
    const list = await openList();
    expect(within(list).getByRole("option", { name: "HR" })).toBeTruthy();
    expect(within(list).getByRole("option", { name: "Engineering" })).toBeTruthy();
    expect(within(list).queryByRole("option", { name: "Old Projects" })).toBeNull();
  });

  it("shows archived workspaces only under Show archived", async () => {
    renderSwitcher();
    await openList();

    fireEvent.click(screen.getByRole("button", { name: "Show archived" }));

    expect(await screen.findByRole("option", { name: "Old Projects" })).toBeTruthy();
    expect(screen.getByText("Archived")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide archived" })).toBeTruthy();
  });

  it("narrows the list as the person types", async () => {
    renderSwitcher();
    await openList();

    fireEvent.change(screen.getByRole("combobox", { name: "Find a workspace" }), {
      target: { value: "eng" },
    });

    await vi.waitFor(() => expect(screen.queryByRole("option", { name: "HR" })).toBeNull());
    expect(screen.getByRole("option", { name: "Engineering" })).toBeTruthy();
  });

  it("handles 200 workspaces, narrowed by typing", async () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      id: `w${i}`,
      name: `Team ${String(i).padStart(3, "0")}`,
      role: "member",
      archived: false,
    }));
    renderSwitcher({}, [{ ...WORKSPACES[0], id: "eng" }, ...many] as typeof WORKSPACES);
    await openList();
    expect(screen.getAllByRole("option")).toHaveLength(201);

    fireEvent.change(screen.getByRole("combobox", { name: "Find a workspace" }), {
      target: { value: "Team 150" },
    });

    await vi.waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    expect(screen.getByRole("option", { name: "Team 150" })).toBeTruthy();
  });

  it("remembers the chosen workspace, then opens its Home", async () => {
    const { calls, router, queryClient } = renderSwitcher({
      "POST /api/me/last-workspace": () => json(null, 204),
    });
    queryClient.setQueryData(["session"], { user: { id: "u1", lastWorkspaceId: "eng" } });
    await openList();

    fireEvent.click(screen.getByRole("option", { name: "HR" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/workspace/hr"));
    expect(callsTo(calls, "POST", "/api/me/last-workspace")[0]?.body).toEqual({
      workspaceId: "hr",
    });
    // "/" reads the cached session, so it must point at the new workspace once remembered.
    await vi.waitFor(() =>
      expect(queryClient.getQueryData(["session"])).toEqual({
        user: { id: "u1", lastWorkspaceId: "hr" },
      }),
    );
  });

  it("sends saves one after another and remembers the newest pick", async () => {
    const releases: (() => void)[] = [];
    const { calls, queryClient } = renderSwitcher({
      "POST /api/me/last-workspace": () =>
        new Promise<Response>((r) => releases.push(() => r(json(null, 204)))),
    });
    queryClient.setQueryData(["session"], { user: { id: "u1", lastWorkspaceId: "eng" } });
    await openList();
    fireEvent.click(screen.getByRole("option", { name: "HR" }));
    await openList();
    fireEvent.click(screen.getByRole("option", { name: "Engineering" }));

    // The second save waits for the first, so the server sees them in order.
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(callsTo(calls, "POST", "/api/me/last-workspace")).toHaveLength(1);
    releases[0]?.();
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[1]?.();

    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/me/last-workspace").map((c) => c.body)).toEqual([
        { workspaceId: "hr" },
        { workspaceId: "eng" },
      ]),
    );
    await vi.waitFor(() =>
      expect(queryClient.getQueryData(["session"])).toEqual({
        user: { id: "u1", lastWorkspaceId: "eng" },
      }),
    );
  });

  it("still opens the workspace when remembering it fails", async () => {
    const { router } = renderSwitcher({
      "POST /api/me/last-workspace": () => json({ code: "INTERNAL_ERROR", message: "x" }, 500),
    });
    await openList();

    fireEvent.click(screen.getByRole("option", { name: "HR" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/workspace/hr"));
  });
});

describe("the switcher in Settings (feature 016 FR-013, FR-019)", () => {
  function renderAt(path: string) {
    const calls = mockFetch({
      "GET /api/me": () => json({ user: USER, workspaces: WORKSPACES }),
      "POST /api/me/last-workspace": () => json(null, 204),
    });
    const { router } = renderRoutes(
      {
        "/settings/account": Switcher,
        "/settings/workspace/$id/$page": Switcher,
        "/settings/workspace/$id/workflows/$templateId": Switcher,
      },
      path,
      { stubs: ["/workspace/$id"] },
    );
    return { calls, router };
  }

  async function pick(name: string) {
    await openList();
    fireEvent.click(screen.getByRole("option", { name }));
  }

  it("keeps the same page for the new workspace", async () => {
    const { router } = renderAt("/settings/workspace/eng/labels");
    await pick("HR");
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/settings/workspace/hr/labels"),
    );
  });

  it("opens Members where the new role can't use the page", async () => {
    const { router } = renderAt("/settings/workspace/eng/audit");
    await pick("HR");
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/settings/workspace/hr/members"),
    );
  });

  it("goes from a workflow's own page to the new workspace's Workflows", async () => {
    const { router } = renderAt("/settings/workspace/eng/workflows/wft_1");
    await pick("HR");
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/settings/workspace/hr/workflows"),
    );
  });

  it("stays on the account page and still remembers the workspace", async () => {
    const { router, calls } = renderAt("/settings/account");
    await pick("HR");
    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/me/last-workspace")[0]?.body).toEqual({
        workspaceId: "hr",
      }),
    );
    expect(router.state.location.pathname).toBe("/settings/account");
  });

  it("offers Workspace settings, opening the first page for the role", async () => {
    const { router } = renderAt("/settings/account");
    await openList();
    fireEvent.click(screen.getByRole("button", { name: "Workspace settings" }));
    // Ana is an Admin of Engineering, the current workspace.
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/settings/workspace/eng/general"),
    );
    await vi.waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });
});
