/**
 * Managing members (spec User Story 6) and the workspace settings page (User Story 5): role
 * changes, removal with the consequence confirmation, leaving, the last-admin refusal and the
 * auto-join notice.
 */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, type Handlers, json, mockFetch, renderApp } from "./helpers";

const LAST_ADMIN = "A workspace needs at least one admin. Appoint another admin first.";
const ANA = {
  id: "u1",
  name: "Ana Pop",
  email: "ana@example.com",
  image: null,
  position: null,
  isDeploymentAdmin: false,
  mustChangePassword: false,
};
const member = (userId: string, name: string, role: "admin" | "member" | "viewer") => ({
  userId,
  name,
  email: `${name.split(" ")[0]?.toLowerCase()}@example.com`,
  image: null,
  position: null,
  role,
});
const HR = { id: "hr", name: "HR", archived: false };

function setup(role: "admin" | "member", handlers: Handlers = {}, archived = false) {
  return mockFetch({
    "GET /api/setup/status": () => json({ state: "claimed" }),
    "GET /api/auth/get-session": () => json({ user: ANA, session: { id: "s1" } }),
    "GET /api/me": () => json({ user: ANA, workspaces: [{ ...HR, role, archived }] }),
    "GET /api/workspaces/hr/members": () =>
      json([member("u1", "Ana Pop", role), member("u2", "Bo Li", "member")]),
    "GET /api/workspaces/hr/invitations": () => json([]),
    ...handlers,
  });
}

async function rowOf(name: string) {
  const text = await screen.findByText(name);
  const row = text.closest("li");
  if (!row) throw new Error(`no row for ${name}`);
  return within(row);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("members page", () => {
  it("removes a member only after a confirmation that states the consequence", async () => {
    const calls = setup("admin", {
      "DELETE /api/workspaces/hr/members/u2": () => json(null, 204),
    });
    renderApp("/settings/workspace/hr/members");
    fireEvent.click((await rowOf("Bo Li")).getByRole("button", { name: "Remove" }));

    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Remove Bo Li from HR? Bo Li loses access immediately.")).toBeTruthy();
    expect(callsTo(calls, "DELETE", "/api/workspaces/hr/members/u2")).toHaveLength(0);
    fireEvent.click(dialog.getByRole("button", { name: "Remove" }));

    await vi.waitFor(() =>
      expect(callsTo(calls, "DELETE", "/api/workspaces/hr/members/u2")).toHaveLength(1),
    );
  });

  it("offers no Remove on the admin's own row", async () => {
    setup("admin");
    renderApp("/settings/workspace/hr/members");
    expect((await rowOf("Ana Pop (you)")).queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it("changes a role and says so", async () => {
    const calls = setup("admin", {
      "PATCH /api/workspaces/hr/members/u2": () => json({ member: {} }),
    });
    renderApp("/settings/workspace/hr/members");
    fireEvent.change((await rowOf("Bo Li")).getByLabelText("Role of Bo Li"), {
      target: { value: "viewer" },
    });

    expect(await screen.findByText("Bo Li is now Viewer.")).toBeTruthy();
    expect(callsTo(calls, "PATCH", "/api/workspaces/hr/members/u2")[0]?.body).toEqual({
      role: "viewer",
    });
  });

  it("shows the last-admin refusal when demoting oneself", async () => {
    setup("admin", {
      "PATCH /api/workspaces/hr/members/u1": () =>
        json({ code: "LAST_WORKSPACE_ADMIN", message: LAST_ADMIN }, 409),
    });
    renderApp("/settings/workspace/hr/members");
    fireEvent.change((await rowOf("Ana Pop (you)")).getByLabelText("Role of Ana Pop"), {
      target: { value: "member" },
    });

    expect((await screen.findByRole("alert")).textContent).toBe(LAST_ADMIN);
  });

  it("lets a member leave after confirming, and forgets the workspace", async () => {
    let left = false;
    const calls = setup("member", {
      "GET /api/me": () => json({ user: ANA, workspaces: left ? [] : [{ ...HR, role: "member" }] }),
      "DELETE /api/workspaces/hr/members/u1": () => {
        left = true;
        return json(null, 204);
      },
    });
    const { router } = renderApp("/settings/workspace/hr/members");
    expect(await screen.findByText("Bo Li")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.queryByLabelText("Role of Bo Li")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Leave workspace" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("Leave HR? You lose access to it immediately.")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Leave workspace" }));

    expect(await screen.findByText("You're not in a workspace yet")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");
    expect(callsTo(calls, "DELETE", "/api/workspaces/hr/members/u1")).toHaveLength(1);
  });

  it("doesn't offer Leave to a deployment admin who isn't a member", async () => {
    setup("admin", {
      "GET /api/workspaces/hr/members": () => json([member("u2", "Bo Li", "admin")]),
    });
    renderApp("/settings/workspace/hr/members");
    expect(await screen.findByText("Bo Li")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Leave workspace" })).toBeNull();
  });

  it('shows a plugin\'s member as "{plugin} (Plugin)", with no email, role or remove', async () => {
    setup("admin", {
      "GET /api/workspaces/hr/members": () =>
        json([
          { ...member("u1", "Ana Pop", "admin"), robot: false },
          { ...member("r1", "Sample", "member"), email: "r1@robots.invalid", robot: true },
        ]),
    });
    renderApp("/settings/workspace/hr/members");
    const row = await rowOf("Sample (Plugin)");
    expect(row.queryByText("r1@robots.invalid")).toBeNull();
    expect(row.queryByRole("combobox")).toBeNull();
    expect(row.queryByRole("button", { name: "Remove" })).toBeNull();
    // People keep their controls.
    expect((await rowOf("Ana Pop (you)")).getByRole("combobox")).toBeTruthy();
  });
});

describe("workspace settings", () => {
  it("shows General and Audit log to admins only (feature 016 FR-010)", async () => {
    setup("member");
    renderApp("/settings/workspace/hr/members");
    await screen.findByRole("heading", { level: 1, name: "HR" });
    await screen.findByRole("link", { name: "Members" });
    expect(screen.queryByRole("link", { name: "General" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Audit log" })).toBeNull();
  });

  it("turns on automatic joining and shows the no-email notice", async () => {
    const settings = {
      id: "hr",
      name: "HR",
      archived: false,
      autoJoinEnabled: false,
      autoJoinRole: "member",
    };
    const calls = setup("admin", {
      "GET /api/workspaces/hr": () => json({ workspace: settings }),
      "PATCH /api/workspaces/hr": (body) => {
        const b = body as { autoJoinEnabled?: boolean; autoJoinRole?: string };
        return json({
          workspace: { ...settings, autoJoinEnabled: true, autoJoinRole: b.autoJoinRole },
          notice: "AUTO_JOIN_NEEDS_PROVIDER",
        });
      },
    });
    renderApp("/settings/workspace/hr/general");
    expect(await screen.findByRole("link", { name: "General" })).toBeTruthy();
    const role = (await screen.findByLabelText("Their role")) as HTMLSelectElement;
    expect([...role.options].map((o) => o.value)).toEqual(["member", "viewer"]);
    expect(role.disabled).toBe(true);

    fireEvent.click(screen.getByLabelText(/join this workspace automatically/));
    fireEvent.change(role, { target: { value: "viewer" } });
    fireEvent.click(screen.getByRole("button", { name: "Save automatic joining" }));

    expect(
      await screen.findByText(
        "Without email, only people signing in with Google, or with Microsoft from your company tenant, can join automatically.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "PATCH", "/api/workspaces/hr").at(-1)?.body).toEqual({
      autoJoinEnabled: true,
      autoJoinRole: "viewer",
    });
  });

  it("gives non-admins the not-found sentence", async () => {
    setup("member");
    renderApp("/settings/workspace/hr/general");
    expect(
      await screen.findByText(
        "We couldn't find that. It may not exist, or you may not have access to it.",
      ),
    ).toBeTruthy();
  });
});
