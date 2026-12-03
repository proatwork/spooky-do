/**
 * Feature 016 research R3, R4: the Settings menu's pages per role and where a workspace switch
 * goes (contracts/ui-routes.md "Switch targets").
 */
import { describe, expect, it } from "vitest";
import {
  DEPLOYMENT_PAGES,
  firstWorkspaceSettingsPage,
  isSettingsPath,
  switchTarget,
  workspaceSettingsPages,
} from "../src/lib/settings-nav";

describe("workspaceSettingsPages", () => {
  it("gives Admins every page, in menu order", () => {
    expect(workspaceSettingsPages("admin")).toEqual([
      "general",
      "members",
      "labels",
      "workflows",
      "plugins",
      "audit",
    ]);
  });

  it("leaves General and Audit log out for Members and Viewers", () => {
    const others = ["members", "labels", "workflows", "plugins"];
    expect(workspaceSettingsPages("member")).toEqual(others);
    expect(workspaceSettingsPages("viewer")).toEqual(others);
  });
});

describe("firstWorkspaceSettingsPage", () => {
  it("opens General for Admins and Members for everyone else", () => {
    expect(firstWorkspaceSettingsPage("admin")).toBe("general");
    expect(firstWorkspaceSettingsPage("member")).toBe("members");
    expect(firstWorkspaceSettingsPage("viewer")).toBe("members");
  });
});

describe("DEPLOYMENT_PAGES", () => {
  it("lists the nine deployment pages in menu order", () => {
    expect(DEPLOYMENT_PAGES).toEqual([
      "workspaces",
      "workflows",
      "users",
      "sign-in",
      "email",
      "files",
      "backups",
      "domains",
      "audit",
    ]);
  });
});

describe("isSettingsPath", () => {
  it.each([
    ["/settings", true],
    ["/settings/", true],
    ["/settings/account", true],
    ["/settings/workspace/w1/labels", true],
    ["/settings/deployment/users", true],
    ["/settingsx", false],
    ["/workspace/w1", false],
    ["/", false],
  ])("%s → %s", (pathname, expected) => {
    expect(isSettingsPath(pathname)).toBe(expected);
  });
});

describe("switchTarget", () => {
  const admin = { id: "new", role: "admin" } as const;
  const member = { id: "new", role: "member" } as const;
  const viewer = { id: "new", role: "viewer" } as const;

  it("opens the new workspace's Home from a page outside Settings", () => {
    expect(switchTarget("/workspace/old", member)).toBe("/workspace/new");
    expect(switchTarget("/workspace/old/p/ONB/board", admin)).toBe("/workspace/new");
    expect(switchTarget("/inbox", member)).toBe("/workspace/new");
  });

  it("keeps the same Workspace settings page when the new role may use it", () => {
    expect(switchTarget("/settings/workspace/old/labels", member)).toBe(
      "/settings/workspace/new/labels",
    );
    expect(switchTarget("/settings/workspace/old/plugins", viewer)).toBe(
      "/settings/workspace/new/plugins",
    );
    expect(switchTarget("/settings/workspace/old/audit", admin)).toBe(
      "/settings/workspace/new/audit",
    );
  });

  it("falls back to Members when the new role can't use General or Audit log", () => {
    expect(switchTarget("/settings/workspace/old/general", member)).toBe(
      "/settings/workspace/new/members",
    );
    expect(switchTarget("/settings/workspace/old/audit", viewer)).toBe(
      "/settings/workspace/new/members",
    );
  });

  it("goes to the Workflows list from a workflow's own page", () => {
    expect(switchTarget("/settings/workspace/old/workflows/tpl_1", admin)).toBe(
      "/settings/workspace/new/workflows",
    );
  });

  it("opens the first page for the role from the bare workspace address", () => {
    expect(switchTarget("/settings/workspace/old", admin)).toBe("/settings/workspace/new/general");
    expect(switchTarget("/settings/workspace/old", member)).toBe("/settings/workspace/new/members");
  });

  it("stays on the account page and on Deployment pages", () => {
    expect(switchTarget("/settings/account", member)).toBe("/settings/account");
    expect(switchTarget("/settings/deployment/users", admin)).toBe("/settings/deployment/users");
  });

  it("encodes the new workspace's id", () => {
    expect(switchTarget("/settings/workspace/old/labels", { id: "a/b", role: "member" })).toBe(
      "/settings/workspace/a%2Fb/labels",
    );
  });
});
