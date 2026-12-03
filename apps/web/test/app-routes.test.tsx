/** The real route tree: guards, landing, the admin gate and per-role workspace pages. */
import "../src/i18n";
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { routeTree } from "../src/routeTree.gen";
import { type Call, callsTo, type Handlers, json, mockFetch, newQueryClient } from "./helpers";

type Role = "admin" | "member" | "viewer";
interface Ws {
  id: string;
  name: string;
  role: Role;
  archived: boolean;
}
const ENG: Ws = { id: "eng", name: "Engineering", role: "admin", archived: false };
const HR: Ws = { id: "hr", name: "HR", role: "member", archived: false };
const USER = {
  id: "u1",
  name: "Ana Pop",
  email: "ana@example.com",
  image: null,
  position: null,
  isDeploymentAdmin: false,
  mustChangePassword: false,
};

let calls: Call[] = [];

function renderApp(
  path: string,
  {
    workspaces = [ENG, HR],
    lastWorkspaceId = null,
    isDeploymentAdmin = false,
    mustChangePassword = false,
    handlers = {},
  }: {
    workspaces?: Ws[];
    lastWorkspaceId?: string | null;
    isDeploymentAdmin?: boolean;
    mustChangePassword?: boolean;
    handlers?: Handlers;
  } = {},
) {
  const user = { ...USER, isDeploymentAdmin, mustChangePassword };
  calls = mockFetch({
    "GET /api/setup/status": () => json({ state: "claimed" }),
    "GET /api/auth/get-session": () =>
      json({ user: { ...user, lastWorkspaceId }, session: { id: "s1" } }),
    "GET /api/me": () => json({ user, workspaces }),
    "GET /api/workspaces/eng/members": () => json([]),
    "GET /api/workspaces/hr/members": () => json([]),
    "GET /api/workspaces/eng/invitations": () => json([]),
    ...handlers,
  });
  const queryClient = newQueryClient();
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const heading = (name: string) => screen.findByRole("heading", { name, level: 1 });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("landing", () => {
  it("opens the last-used workspace", async () => {
    const router = renderApp("/", { lastWorkspaceId: "hr" });
    expect(await heading("HR")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/workspace/hr");
  });

  it("opens the first workspace when none was used", async () => {
    const router = renderApp("/");
    expect(await heading("Engineering")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/workspace/eng");
  });

  it("shows the empty state without a workspace", async () => {
    renderApp("/", { workspaces: [] });
    expect(await heading("You're not in a workspace yet")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Go to the admin area" })).toBeNull();
  });

  it("points a deployment admin without workspaces to the admin area", async () => {
    renderApp("/", { workspaces: [], isDeploymentAdmin: true });
    expect(await screen.findByRole("link", { name: "Go to the admin area" })).toBeTruthy();
  });

  it("sends a signed-in visitor of /sign-in to their workspace", async () => {
    const router = renderApp("/sign-in");
    expect(await heading("Engineering")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/workspace/eng");
  });
});

describe("admin section", () => {
  it("keeps people who aren't deployment admins out", async () => {
    const router = renderApp("/settings/deployment/workspaces");
    expect(await heading("Engineering")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/workspace/eng");
  });

  it("lists active and archived workspaces for a deployment admin", async () => {
    renderApp("/settings/deployment", {
      isDeploymentAdmin: true,
      handlers: {
        "GET /api/workspaces": (_, url) =>
          json(
            url.searchParams.get("archived") === "true"
              ? [{ id: "old", name: "Old", role: "admin", archived: true }]
              : [ENG],
          ),
      },
    });
    expect(await heading("Workspaces")).toBeTruthy();
    expect(await screen.findByText("Old")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Restore" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Archive" })).toBeTruthy();
    // Under Settings → Deployment; the workspace heading has its own Audit log link.
    for (const name of ["Workspaces", "Users", "Sign-in methods", "Company domains", "Audit log"]) {
      expect(
        screen
          .getAllByRole("link", { name })
          .some((l) => l.getAttribute("href")?.startsWith("/settings/deployment/")),
      ).toBe(true);
    }
  });
});

describe("admin workspaces page", () => {
  const listing: Handlers = {
    "GET /api/workspaces": (_, url) =>
      json(url.searchParams.get("archived") === "true" ? [] : [ENG]),
  };

  it("archives a workspace only after the confirmation", async () => {
    renderApp("/settings/deployment/workspaces", {
      isDeploymentAdmin: true,
      handlers: {
        ...listing,
        "POST /api/workspaces/eng/archive": () => json({ workspace: { ...ENG, archived: true } }),
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Archive Engineering? It becomes read-only for everyone in it and is hidden from the workspace switcher.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/workspaces/eng/archive")).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Archive" }));

    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/archive")).toHaveLength(1),
    );
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("renames a workspace", async () => {
    renderApp("/settings/deployment/workspaces", {
      isDeploymentAdmin: true,
      handlers: {
        ...listing,
        "PATCH /api/workspaces/eng": () => json({ workspace: { ...ENG, name: "Eng" } }),
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Workspace name"), {
      target: { value: "Eng" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));

    await vi.waitFor(() =>
      expect(callsTo(calls, "PATCH", "/api/workspaces/eng")[0]?.body).toEqual({ name: "Eng" }),
    );
  });
});

describe("profile and password", () => {
  it("saves the name and position", async () => {
    renderApp("/settings/account", {
      handlers: { "PATCH /api/me": (body) => json({ user: { ...USER, ...(body as object) } }) },
    });
    fireEvent.change(await screen.findByLabelText("Position (optional)"), {
      target: { value: "Designer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(callsTo(calls, "PATCH", "/api/me")[0]?.body).toEqual({
      name: "Ana Pop",
      position: "Designer",
    });
    expect(screen.getByText("ana@example.com")).toBeTruthy();
  });

  it("sends a forced change to /change-password, without the current password", async () => {
    const router = renderApp("/", { mustChangePassword: true });
    expect(await heading("Set a new password")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/change-password");
    expect(screen.queryByLabelText("Current password")).toBeNull();
  });

  it("sends a voluntary visit of /change-password to the profile", async () => {
    const router = renderApp("/change-password");
    expect(await heading("Profile")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/settings/account");
  });
});

describe("workspace pages", () => {
  it("gives the same not-found to a workspace the person can't see", async () => {
    renderApp("/workspace/secret");
    expect(
      await screen.findByText(
        "We couldn't find that. It may not exist, or you may not have access to it.",
      ),
    ).toBeTruthy();
  });

  it("shows admins the invite button and pending invitations", async () => {
    renderApp("/settings/workspace/eng/members");
    expect(await screen.findByRole("button", { name: "Invite people" })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Pending invitations" })).toBeTruthy();
  });

  it("hides inviting from members", async () => {
    renderApp("/settings/workspace/hr/members");
    expect(await heading("HR")).toBeTruthy();
    expect(await screen.findByRole("link", { name: "Members" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Invite people" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Pending invitations" })).toBeNull();
  });

  it("marks an archived workspace read-only and disables inviting", async () => {
    renderApp("/settings/workspace/eng/members", { workspaces: [{ ...ENG, archived: true }] });
    expect(
      await screen.findByText(
        "This workspace is archived, so it's read-only. A deployment admin can restore it.",
      ),
    ).toBeTruthy();
    const invite = await screen.findByRole("button", { name: "Invite people" });
    expect(invite.hasAttribute("disabled")).toBe(true);
  });
});

describe("Settings addresses (feature 016 FR-015, contracts/ui-routes.md)", () => {
  it("opens the account page from bare /settings", async () => {
    const router = renderApp("/settings");
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/settings/account"));
  });

  it("opens an Admin's first workspace page from the bare workspace address", async () => {
    const router = renderApp("/settings/workspace/eng");
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/settings/workspace/eng/general"),
    );
  });

  it("opens a Member's first workspace page from the bare workspace address", async () => {
    const router = renderApp("/settings/workspace/hr");
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/settings/workspace/hr/members"),
    );
  });

  it("opens the first deployment page from bare /settings/deployment", async () => {
    const router = renderApp("/settings/deployment", { isDeploymentAdmin: true });
    await vi.waitFor(() =>
      expect(router.state.location.pathname).toBe("/settings/deployment/workspaces"),
    );
  });

  it.each(["/profile", "/admin/users", "/workspace/eng/labels"])(
    "no longer serves the old address %s",
    async (path) => {
      const router = renderApp(path);
      expect(await screen.findByText(/not found/i)).toBeTruthy();
      expect(router.state.location.pathname).toBe(path);
    },
  );
});
