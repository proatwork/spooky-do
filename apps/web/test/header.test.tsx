import "../src/i18n";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserMenu } from "../src/components/UserMenu";
import { WorkspaceSwitcher } from "../src/components/WorkspaceSwitcher";
import { callsTo, type Handlers, json, mockFetch, newQueryClient, renderRoutes } from "./helpers";

const ME = {
  user: {
    id: "u1",
    name: "Ana Pop",
    email: "ana@example.com",
    image: null,
    position: null,
    isDeploymentAdmin: false,
    mustChangePassword: false,
  },
  workspaces: [
    { id: "eng", name: "Engineering", role: "admin", archived: false },
    { id: "hr", name: "HR", role: "member", archived: false },
    { id: "old", name: "Old Projects", role: "member", archived: true },
  ],
};

function renderSwitcher(handlers: Handlers = {}) {
  const calls = mockFetch({ "GET /api/me": () => json(ME), ...handlers });
  const { router, queryClient } = renderRoutes(
    { "/workspace/$id": WorkspaceSwitcher },
    "/workspace/eng",
  );
  return { calls, router, queryClient };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("workspace switcher", () => {
  it("names the open workspace and lists the active ones", async () => {
    renderSwitcher();
    const trigger = await screen.findByRole("button", { name: "Switch workspace" });
    expect(trigger.textContent).toBe("Engineering");

    fireEvent.click(trigger);

    expect(await screen.findByRole("menuitem", { name: "HR" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Old Projects" })).toBeNull();
  });

  it("shows archived workspaces only under Show archived", async () => {
    renderSwitcher();
    fireEvent.click(await screen.findByRole("button", { name: "Switch workspace" }));

    fireEvent.click(await screen.findByRole("menuitem", { name: "Show archived" }));

    expect(await screen.findByRole("menuitem", { name: "Old Projects" })).toBeTruthy();
    expect(screen.getByText("Archived")).toBeTruthy();
  });

  it("remembers the chosen workspace, then opens it", async () => {
    const { calls, router, queryClient } = renderSwitcher({
      "POST /api/me/last-workspace": () => json(null, 204),
    });
    queryClient.setQueryData(["session"], { user: { id: "u1", lastWorkspaceId: "eng" } });
    fireEvent.click(await screen.findByRole("button", { name: "Switch workspace" }));

    fireEvent.click(await screen.findByRole("menuitem", { name: "HR" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/workspace/hr"));
    expect(callsTo(calls, "POST", "/api/me/last-workspace")[0]?.body).toEqual({
      workspaceId: "hr",
    });
    // "/" reads the cached session, so it must already point at the new workspace.
    expect(queryClient.getQueryData(["session"])).toEqual({
      user: { id: "u1", lastWorkspaceId: "hr" },
    });
  });

  it("still opens the workspace when remembering it fails", async () => {
    const { router } = renderSwitcher({
      "POST /api/me/last-workspace": () => json({ code: "INTERNAL_ERROR", message: "x" }, 500),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Switch workspace" }));

    fireEvent.click(await screen.findByRole("menuitem", { name: "HR" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/workspace/hr"));
  });
});

describe("user menu", () => {
  function renderMenu(user: Partial<typeof ME.user> = {}) {
    const calls = mockFetch({
      "GET /api/me": () => json({ ...ME, user: { ...ME.user, ...user } }),
      "POST /api/auth/sign-out": () => json({ success: true }),
    });
    const queryClient = newQueryClient();
    const { router } = renderRoutes({ "/": UserMenu }, "/", {
      stubs: ["/sign-in", "/profile", "/admin/workspaces"],
      queryClient,
    });
    return { calls, router, queryClient };
  }

  it("signs out, clears every cached query and goes to sign-in", async () => {
    const { calls, router, queryClient } = renderMenu();
    queryClient.setQueryData(["session"], { user: ME.user });
    fireEvent.click(await screen.findByRole("button", { name: "Account menu" }));

    fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/sign-in"));
    expect(callsTo(calls, "POST", "/api/auth/sign-out")).toHaveLength(1);
    expect(queryClient.getQueryData(["session"])).toBeUndefined();
    expect(queryClient.getQueryData(["me"])).toBeUndefined();
  });

  it("links to the profile", async () => {
    const { router } = renderMenu();
    fireEvent.click(await screen.findByRole("button", { name: "Account menu" }));

    fireEvent.click(await screen.findByRole("menuitem", { name: "Profile" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/profile"));
  });

  it("offers administration to deployment admins only", async () => {
    renderMenu();
    fireEvent.click(await screen.findByRole("button", { name: "Account menu" }));
    await screen.findByRole("menuitem", { name: "Profile" });
    expect(screen.queryByRole("menuitem", { name: "Administration" })).toBeNull();
  });

  it("opens administration for a deployment admin", async () => {
    const { router } = renderMenu({ isDeploymentAdmin: true });
    fireEvent.click(await screen.findByRole("button", { name: "Account menu" }));

    fireEvent.click(await screen.findByRole("menuitem", { name: "Administration" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/admin/workspaces"));
  });
});
