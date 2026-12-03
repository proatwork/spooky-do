/**
 * The deployment admin's users page (spec User Stories 7 and 8): confirmations that state the
 * consequences, the temporary password dialog and the server's last-admin refusal.
 */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminUser } from "../src/lib/admin-users";
import { Route } from "../src/routes/_app/settings/deployment/users";
import { callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

const ANA: AdminUser = {
  id: "u1",
  name: "Ana Pop",
  email: "ana@example.com",
  status: "active",
  isDeploymentAdmin: true,
  workspaces: [],
  sessionCount: 1,
};
const BO: AdminUser = {
  id: "u2",
  name: "Bo Li",
  email: "bo@example.com",
  status: "active",
  isDeploymentAdmin: false,
  workspaces: [],
  sessionCount: 3,
};
const LAST_ADMIN =
  "The deployment needs at least one active deployment admin. Appoint another one first.";
const TEMPORARY = "temporary password 1";

function renderUsers(handlers: Handlers = {}, users: AdminUser[] = [ANA, BO]) {
  const calls = mockFetch({
    "GET /api/me": () =>
      json({
        user: { ...ANA, image: null, position: null, mustChangePassword: false },
        workspaces: [],
      }),
    "GET /api/admin/users": () => json({ users, nextCursor: null }),
    ...handlers,
  });
  const component = Route.options.component;
  if (!component) throw new Error("users route has no component");
  renderRoutes({ "/": component }, "/");
  return calls;
}

async function rowOf(name: string) {
  const text = await screen.findByText(name, { exact: false });
  const row = text.closest("li");
  if (!row) throw new Error(`no row for ${name}`);
  return within(row);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("admin users page", () => {
  it("states the session count before deactivating, then deactivates", async () => {
    const calls = renderUsers({
      "POST /api/admin/users/u2/deactivate": () => json({ sessionsEnded: 3 }),
    });
    (await rowOf("Bo Li")).getByRole("button", { name: "Deactivate" }).click();

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Deactivate Bo Li? This ends 3 active sessions and blocks sign-in."),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Deactivate" }));

    expect(await screen.findByText("3 sessions ended.")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/admin/users/u2/deactivate")).toHaveLength(1);
    // The list is reloaded so the new status shows.
    expect(callsTo(calls, "GET", "/api/admin/users").length).toBeGreaterThan(1);
  });

  it("doesn't offer deactivating yourself", async () => {
    renderUsers();
    const own = await rowOf("Ana Pop");
    expect(own.getByText("Ana Pop (you)")).toBeTruthy();
    expect(own.queryByRole("button", { name: "Deactivate" })).toBeNull();
  });

  it("ends sessions after a confirmation that names the count", async () => {
    const calls = renderUsers({
      "POST /api/admin/users/u2/sessions/revoke": () => json({ sessionsEnded: 3 }),
    });
    (await rowOf("Bo Li")).getByRole("button", { name: "End sessions" }).click();

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "End 3 active sessions of Bo Li? They're signed out everywhere and must sign in again.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "End sessions" }));

    expect(await screen.findByText("3 sessions ended.")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/admin/users/u2/sessions/revoke")).toHaveLength(1);
  });

  it("sets a temporary password and says what happens next", async () => {
    const calls = renderUsers({
      "POST /api/admin/users/u2/password": () => json(null, 204),
    });
    (await rowOf("Bo Li")).getByRole("button", { name: "Reset password" }).click();

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/This ends all of their sessions/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Temporary password"), {
      target: { value: TEMPORARY },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Set temporary password" }));

    expect(
      await within(dialog).findByText(
        "Done. Bo Li must choose a new password at their next sign-in.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/admin/users/u2/password")[0]?.body).toEqual({
      temporaryPassword: TEMPORARY,
    });
  });

  it("checks the temporary password's length before calling the server", async () => {
    const calls = renderUsers();
    (await rowOf("Bo Li")).getByRole("button", { name: "Reset password" }).click();
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Temporary password"), {
      target: { value: "short" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Set temporary password" }));

    expect(await within(dialog).findByText("Use at least 12 characters.")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/admin/users/u2/password")).toHaveLength(0);
  });

  it("shows LAST_DEPLOYMENT_ADMIN from the server and stays open", async () => {
    renderUsers({
      "DELETE /api/admin/deployment-admins/u1": () =>
        json({ code: "LAST_DEPLOYMENT_ADMIN", message: LAST_ADMIN }, 409),
    });
    (await rowOf("Ana Pop")).getByRole("button", { name: "Remove deployment admin" }).click();

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Remove deployment admin rights from Ana Pop? They keep their workspace roles.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove deployment admin" }));

    expect(await within(dialog).findByText(LAST_ADMIN)).toBeTruthy();
  });

  it("reactivates a deactivated person", async () => {
    const calls = renderUsers({ "POST /api/admin/users/u2/reactivate": () => json(null, 204) }, [
      { ...BO, status: "deactivated", sessionCount: 0 },
    ]);
    const row = await rowOf("Bo Li");
    expect(row.getByText("Deactivated")).toBeTruthy();
    row.getByRole("button", { name: "Reactivate" }).click();
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Reactivate Bo Li? They can sign in again.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reactivate" }));

    await vi.waitFor(() =>
      expect(callsTo(calls, "POST", "/api/admin/users/u2/reactivate")).toHaveLength(1),
    );
  });

  it("pages with the cursor", async () => {
    const calls = renderUsers({
      "GET /api/admin/users": (_, url) =>
        url.searchParams.get("cursor")
          ? json({ users: [BO], nextCursor: null })
          : json({ users: [ANA], nextCursor: "next-1" }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }));

    expect(await screen.findByText("Bo Li")).toBeTruthy();
    expect(callsTo(calls, "GET", "/api/admin/users").map((c) => c.search)).toEqual([
      "",
      "?cursor=next-1",
    ]);
  });
});
