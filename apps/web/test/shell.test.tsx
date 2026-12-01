/**
 * The app shell on the real route tree (feature 002 FR-001–FR-007, FR-025; contracts/ui-contract.md
 * "Shell landmarks and accessible names").
 */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, mockFetch, renderApp } from "./helpers";

type Role = "admin" | "member" | "viewer";
interface Ws {
  id: string;
  name: string;
  role: Role;
  archived: boolean;
}
const ENG: Ws = { id: "eng", name: "Engineering", role: "admin", archived: false };
const HR: Ws = { id: "hr", name: "HR", role: "member", archived: false };
const ADMIN_PAGES = [
  "Workspaces",
  "Workflows",
  "Users",
  "Sign-in methods",
  "Email",
  "Files",
  "Backups",
  "Company domains",
  "Audit log",
];

function shell(
  path: string,
  {
    workspaces = [ENG, HR],
    isDeploymentAdmin = false,
    lastWorkspaceId = null as string | null,
  } = {},
) {
  const user = {
    id: "u1",
    name: "Bo Li",
    email: "bo@example.com",
    image: null,
    position: null,
    isDeploymentAdmin,
    mustChangePassword: false,
    appearance: { theme: "auto", accent: "blue" },
  };
  mockFetch({
    "GET /api/setup/status": () => json({ state: "claimed" }),
    "GET /api/auth/get-session": () =>
      json({ user: { ...user, lastWorkspaceId }, session: { id: "s1" } }),
    "GET /api/me": () => json({ user, workspaces }),
    "GET /api/workspaces": () => json([]),
    "GET /api/workspaces/eng/members": () => json([]),
    "GET /api/workspaces/hr/members": () => json([]),
    "GET /api/workspaces/eng/invitations": () => json([]),
  });
  return renderApp(path);
}

/** The sidebar's nav, once its links have arrived with GET /me. */
async function main() {
  const nav = await screen.findByRole("navigation", { name: "Main" });
  await within(nav).findAllByRole("link");
  return nav;
}
const linkNames = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole("link")
    .map((l) => l.textContent);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("workspace sidebar", () => {
  it("shows a member Home, Members, Labels, Workflows and Plugins, marking the current page", async () => {
    shell("/workspace/hr/members");
    const nav = await main();
    expect(linkNames(nav)).toEqual([
      "Home",
      "My tasks",
      "Members",
      "Labels",
      "Workflows",
      "Plugins",
    ]);
    expect(within(nav).getByRole("link", { name: "Members" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(within(nav).getByRole("link", { name: "Home" }).hasAttribute("aria-current")).toBe(
      false,
    );
  });

  it("adds Settings and Audit log for the workspace's admins", async () => {
    shell("/workspace/eng");
    const nav = await main();
    expect(linkNames(nav)).toEqual([
      "Home",
      "My tasks",
      "Members",
      "Labels",
      "Workflows",
      "Plugins",
      "Settings",
      "Audit log",
    ]);
    expect(within(nav).getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("names the current workspace on the switcher", async () => {
    shell("/workspace/hr");
    expect((await screen.findByRole("button", { name: /Switch workspace$/ })).textContent).toBe(
      "HR",
    );
  });

  it("shows the Admin entry to deployment admins only", async () => {
    shell("/workspace/hr");
    await main();
    expect(screen.queryByRole("link", { name: "Admin" })).toBeNull();
    vi.unstubAllGlobals();
  });

  it("gives deployment admins an Admin entry", async () => {
    shell("/workspace/hr", { isDeploymentAdmin: true });
    expect(await screen.findByRole("link", { name: "Admin" })).toBeTruthy();
  });

  it("without a workspace, shows no workspace pages but keeps Admin for deployment admins", async () => {
    shell("/", { workspaces: [], isDeploymentAdmin: true });
    expect(
      await screen.findByRole("heading", { name: "You're not in a workspace yet" }),
    ).toBeTruthy();
    const nav = await main();
    expect(linkNames(nav)).toEqual(["Admin"]);
    expect((await screen.findByRole("button", { name: /Switch workspace$/ })).textContent).toBe(
      "Choose a workspace",
    );
  });

  it("names an archived current workspace and marks it archived", async () => {
    shell("/workspace/eng", { workspaces: [{ ...ENG, archived: true }, HR] });
    const trigger = await screen.findByRole("button", { name: /Switch workspace$/ });
    await vi.waitFor(() => expect(trigger.textContent).toContain("Engineering"));
    expect(trigger.textContent).toContain("Archived");
  });

  it("keeps the last workspace's pages on pages outside a workspace", async () => {
    shell("/profile", { lastWorkspaceId: "hr" });
    const nav = await main();
    expect(linkNames(nav)).toEqual([
      "Home",
      "My tasks",
      "Members",
      "Labels",
      "Workflows",
      "Plugins",
    ]);
  });
});

describe("admin view (FR-004)", () => {
  it("lists only the 9 admin pages, after Back to the last workspace", async () => {
    shell("/admin/users", { isDeploymentAdmin: true, lastWorkspaceId: "hr" });
    const nav = await main();
    await vi.waitFor(() => expect(linkNames(nav)).toEqual(["Back to HR", ...ADMIN_PAGES]));
    expect(within(nav).getByRole("link", { name: "Users" }).getAttribute("aria-current")).toBe(
      "page",
    );
    // The switcher stays, naming no workspace, so an admin can still jump straight to one (001).
    expect(screen.getByRole("button", { name: /Switch workspace$/ }).textContent).toBe(
      "Choose a workspace",
    );
  });

  it("goes back to that workspace", async () => {
    const { router } = shell("/admin/users", { isDeploymentAdmin: true, lastWorkspaceId: "hr" });
    fireEvent.click(await screen.findByRole("link", { name: "Back to HR" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/workspace/hr"));
    expect(linkNames(await main())).toContain("Members");
  });

  it("says Back to your workspaces when there isn't one", async () => {
    shell("/admin/users", { workspaces: [], isDeploymentAdmin: true });
    expect(await screen.findByRole("link", { name: "Back to your workspaces" })).toBeTruthy();
  });
});

describe("landmarks (ui-contract.md)", () => {
  it("has exactly one navigation landmark, named Main, and one main#content", async () => {
    shell("/workspace/eng");
    await main();
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    expect(screen.getByRole("main").id).toBe("content");
  });

  it("puts Skip to content first in the tab order", async () => {
    shell("/workspace/eng");
    await main();
    const focusable = document.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    expect(focusable[0]?.textContent).toBe("Skip to content");
    expect(focusable[0]?.getAttribute("href")).toBe("#content");
  });
});

describe("drawer on narrow screens (FR-006)", () => {
  it("opens the same sidebar in a dialog, still with one navigation, and closes it", async () => {
    shell("/workspace/eng");
    await main();

    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("navigation", { name: "Main" })).toBeTruthy();
    expect(screen.getAllByRole("navigation")).toHaveLength(1);

    fireEvent.click(within(dialog).getByRole("button", { name: "Close menu" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
  });

  it("closes when a page is chosen", async () => {
    const { router } = shell("/workspace/eng");
    await main();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.click(within(dialog).getByRole("link", { name: "Members" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/workspace/eng/members"));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("001 links (FR-007)", () => {
  it.each([
    ["/workspace/eng/members", "Engineering"],
    ["/workspace/eng/settings", "Engineering"],
    ["/workspace/eng/audit", "Engineering"],
    ["/profile", "Profile"],
  ])("%s still opens its page inside the shell", async (path, h1) => {
    const { router } = shell(path);
    expect(await screen.findByRole("heading", { level: 1, name: h1 })).toBeTruthy();
    expect(router.state.location.pathname).toBe(path);
    expect(await main()).toBeTruthy();
  });
});
