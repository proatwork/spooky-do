/**
 * The app shell on the real route tree (feature 002 FR-001–FR-007, FR-025; contracts/ui-contract.md
 * "Shell landmarks and accessible names"), with feature 016's main sidebar and Settings menu.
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

describe("main sidebar (feature 016 US1)", () => {
  it("shows only Home, My tasks and the projects, then Settings, marking the current page", async () => {
    shell("/workspace/hr");
    const nav = await main();
    expect(linkNames(nav)).toEqual(["Home", "My tasks"]);
    expect(within(nav).getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBe(
      "page",
    );
    for (const gone of ["Members", "Labels", "Workflows", "Plugins", "Audit log", "Admin"]) {
      expect(screen.queryByRole("link", { name: gone })).toBeNull();
    }
    expect(screen.getByRole("link", { name: "Settings" })).toBeTruthy();
  });

  it("puts the switcher, the bell and the avatar on top, then the search box", async () => {
    shell("/workspace/hr");
    await main();
    const order = [
      screen.getByRole("button", { name: /Switch workspace$/ }),
      screen.getByRole("link", { name: /^Notifications/ }),
      screen.getByRole("button", { name: /Account menu$/ }),
      screen.getByRole("button", { name: "Search" }),
      screen.getByRole("navigation", { name: "Main" }),
      screen.getByRole("link", { name: "Settings" }),
      screen.getByRole("radiogroup", { name: "Theme" }),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(
        (order[i - 1] as HTMLElement).compareDocumentPosition(order[i] as HTMLElement) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("shows the version and a labelled theme switch with the current theme checked", async () => {
    shell("/workspace/hr");
    await main();
    expect(screen.getByText(/^v\d+\.\d+\.\d+$/)).toBeTruthy();
    const theme = screen.getByRole("radiogroup", { name: "Theme" });
    expect(
      within(theme)
        .getAllByRole("radio")
        .map((r) => r.getAttribute("title")),
    ).toEqual(["Light", "Dark", "Auto (match this device)"]);
    expect(
      within(theme)
        .getByRole("radio", { name: "Auto (match this device)" })
        .getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("opens the search palette from the search box", async () => {
    shell("/workspace/hr");
    await main();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("dialog", { name: "Search" })).toBeTruthy();
  });

  it("sends a Member's Settings link to Members and an Admin's to General", async () => {
    shell("/workspace/hr");
    await main();
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe(
      "/settings/workspace/hr/members",
    );
    vi.unstubAllGlobals();
  });

  it("sends an Admin's Settings link to General", async () => {
    shell("/workspace/eng");
    await main();
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe(
      "/settings/workspace/eng/general",
    );
  });

  it("names the current workspace on the switcher", async () => {
    shell("/workspace/hr");
    expect((await screen.findByRole("button", { name: /Switch workspace$/ })).textContent).toBe(
      "HR",
    );
  });

  it("without a workspace, shows no workspace pages and sends Settings to the account page", async () => {
    shell("/", { workspaces: [], isDeploymentAdmin: true });
    expect(
      await screen.findByRole("heading", { name: "You're not in a workspace yet" }),
    ).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).queryAllByRole("link")).toHaveLength(0);
    expect((await screen.findByRole("link", { name: "Settings" })).getAttribute("href")).toBe(
      "/settings/account",
    );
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
});

describe("Settings menu (feature 016 US2, US4)", () => {
  it("shows My account and the workspace's pages for a Member, marking the current one", async () => {
    shell("/settings/workspace/hr/members");
    const nav = await main();
    expect(linkNames(nav)).toEqual([
      "Back to HR",
      "Account",
      "Members",
      "Labels",
      "Workflows",
      "Plugins",
    ]);
    expect(within(nav).getByRole("button", { name: "Collapse My account" })).toBeTruthy();
    expect(within(nav).getByRole("button", { name: "Collapse Workspace · HR" })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "Members" }).getAttribute("aria-current")).toBe(
      "page",
    );
    // Already in Settings: no Settings link.
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
  });

  it("adds General and Audit log for the workspace's Admins", async () => {
    shell("/settings/workspace/eng/general");
    const nav = await main();
    expect(linkNames(nav)).toEqual([
      "Back to Engineering",
      "Account",
      "General",
      "Members",
      "Labels",
      "Workflows",
      "Plugins",
      "Audit log",
    ]);
  });

  it("follows the last used workspace on the account page", async () => {
    shell("/settings/account", { lastWorkspaceId: "hr" });
    const nav = await main();
    expect(linkNames(nav)).toEqual([
      "Back to HR",
      "Account",
      "Members",
      "Labels",
      "Workflows",
      "Plugins",
    ]);
    expect(within(nav).getByRole("link", { name: "Account" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("goes back to that workspace's Home and the main sidebar", async () => {
    const { router } = shell("/settings/workspace/hr/labels");
    fireEvent.click(await screen.findByRole("link", { name: "Back to HR" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/workspace/hr"));
    expect(linkNames(await main())).toEqual(["Home", "My tasks"]);
  });

  it("adds the Deployment heading with its 9 pages for deployment admins", async () => {
    shell("/settings/deployment/users", { isDeploymentAdmin: true, lastWorkspaceId: "hr" });
    const nav = await main();
    await vi.waitFor(() =>
      expect(linkNames(nav)).toEqual([
        "Back to HR",
        "Account",
        "Members",
        "Labels",
        "Workflows",
        "Plugins",
        ...ADMIN_PAGES,
      ]),
    );
    expect(within(nav).getByRole("button", { name: "Collapse Deployment" })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "Users" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("shows no Deployment heading to everyone else", async () => {
    shell("/settings/account");
    await main();
    expect(screen.queryByRole("button", { name: "Collapse Deployment" })).toBeNull();
  });

  it("shows only My account and Deployment to a deployment admin in no workspace", async () => {
    shell("/settings/deployment/users", { workspaces: [], isDeploymentAdmin: true });
    const nav = await main();
    expect(linkNames(nav)).toEqual(["Back to your workspaces", "Account", ...ADMIN_PAGES]);
  });
});

describe("landmarks (ui-contract.md)", () => {
  it("has exactly one navigation landmark, named Main, and one main#content", async () => {
    shell("/workspace/eng");
    await main();
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    expect(screen.getByRole("main").id).toBe("content");
  });

  it("lets main#content fill the window right of the sidebar (feature 017 FR-001, FR-002)", async () => {
    shell("/workspace/eng");
    await main();
    const classes = [...screen.getByRole("main").classList];
    expect(classes.filter((c) => c.startsWith("max-w-") || c === "mx-auto")).toEqual([]);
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

    fireEvent.click(within(dialog).getByRole("link", { name: "My tasks" }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/workspace/eng/my-tasks"));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("search from the drawer (feature 016 research R6)", () => {
  it("closes the drawer, then opens the palette", async () => {
    shell("/workspace/eng");
    await main();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("dialog", { name: "Search" })).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Close menu" })).toBeNull());
  });
});

describe("001 links (FR-007)", () => {
  it.each([
    ["/settings/workspace/eng/members", "Engineering"],
    ["/settings/workspace/eng/general", "Engineering"],
    ["/settings/workspace/eng/audit", "Engineering"],
    ["/settings/account", "Profile"],
  ])("%s still opens its page inside the shell", async (path, h1) => {
    const { router } = shell(path);
    expect(await screen.findByRole("heading", { level: 1, name: h1 })).toBeTruthy();
    expect(router.state.location.pathname).toBe(path);
    expect(await main()).toBeTruthy();
  });
});
