/**
 * Feature 002 User Story 3: one heading and at most one primary action per page (FR-009), the
 * working state on buttons (FR-011), and loading and error states for lists (FR-012).
 */
import "../src/i18n";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Handlers, json, mockFetch, renderApp } from "./helpers";

const ENG = { id: "eng", name: "Engineering", role: "admin", archived: false };
const USER = {
  id: "u1",
  name: "Ana Pop",
  email: "ana@example.com",
  image: null,
  position: null,
  isDeploymentAdmin: true,
  mustChangePassword: false,
  appearance: { theme: "auto", accent: "blue" },
};
const SIGNED_IN: Handlers = {
  "GET /api/setup/status": () => json({ state: "claimed" }),
  "GET /api/auth/get-session": () =>
    json({ user: { ...USER, lastWorkspaceId: "eng" }, session: { id: "s1" } }),
  "GET /api/me": () => json({ user: USER, workspaces: [ENG] }),
  "GET /api/me/accounts": () => json([{ provider: "credential" }]),
  "GET /api/setup/providers": () => json([]),
  "GET /api/workspaces": () => json([ENG]),
  "GET /api/workspaces/eng": () =>
    json({ workspace: { ...ENG, autoJoinEnabled: false, autoJoinRole: "member" } }),
  "GET /api/workspaces/eng/members": () =>
    json([{ userId: "u1", name: "Ana Pop", email: "ana@example.com", image: null, role: "admin" }]),
  "GET /api/workspaces/eng/invitations": () => json([]),
  "GET /api/admin/users": () => json({ users: [], nextCursor: null }),
  "GET /api/admin/providers": () => json([]),
  "GET /api/admin/settings/domains": () =>
    json({ companyDomains: [], requireCompanyDomains: false }),
  "GET /api/admin/audit": () => json({ entries: [], nextCursor: null }),
};
const SIGNED_OUT: Handlers = {
  "GET /api/setup/status": () => json({ state: "claimed" }),
  "GET /api/auth/get-session": () => json(null),
  "GET /api/setup/providers": () => json([]),
};

/** Visible primary-styled buttons: the Button component marks its variant. */
const primaryButtons = () =>
  [...document.querySelectorAll<HTMLElement>('[data-variant="primary"]')].filter(
    (el) => !el.closest("[hidden]"),
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("one heading and at most one primary action per page (FR-009)", () => {
  it.each([
    ["/workspace/eng", SIGNED_IN],
    ["/settings/workspace/eng/members", SIGNED_IN],
    ["/settings/workspace/eng/general", SIGNED_IN],
    ["/settings/workspace/eng/audit", SIGNED_IN],
    ["/settings/account", SIGNED_IN],
    ["/settings/deployment/workspaces", SIGNED_IN],
    ["/settings/deployment/users", SIGNED_IN],
    ["/settings/deployment/sign-in", SIGNED_IN],
    ["/settings/deployment/domains", SIGNED_IN],
    ["/settings/deployment/audit", SIGNED_IN],
    ["/sign-in", SIGNED_OUT],
    ["/reset-password", SIGNED_OUT],
    ["/reset-password/some-token", SIGNED_OUT],
  ])("%s", async (path, handlers) => {
    mockFetch(handlers);
    renderApp(path);
    await screen.findByRole("heading", { level: 1 });
    // Let the page's own reads settle before counting.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(primaryButtons().length).toBeLessThanOrEqual(1);
  });
});

describe("lists while loading and after a failure (FR-012)", () => {
  it("shows placeholder rows while the members list loads", async () => {
    mockFetch({
      ...SIGNED_IN,
      "GET /api/workspaces/eng/members": () => new Promise<Response>(() => {}),
    });
    renderApp("/settings/workspace/eng/members");
    await screen.findByRole("heading", { level: 1, name: "Engineering" });
    await vi.waitFor(() =>
      expect(document.querySelectorAll("[data-skeleton]").length).toBeGreaterThan(0),
    );
  });

  it("shows the error sentence and Try again, which reads the list again", async () => {
    let fail = true;
    const calls = mockFetch({
      ...SIGNED_IN,
      "GET /api/workspaces/eng/members": () =>
        fail
          ? json({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, 500)
          : json([
              {
                userId: "u1",
                name: "Ana Pop",
                email: "ana@example.com",
                image: null,
                role: "admin",
              },
            ]),
    });
    renderApp("/settings/workspace/eng/members");
    const retry = await screen.findByRole("button", { name: "Try again" }, { timeout: 3000 });
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);

    fail = false;
    fireEvent.click(retry);

    expect(await screen.findByText("ana@example.com")).toBeTruthy();
    expect(
      calls.filter((c) => c.path === "/api/workspaces/eng/members").length,
    ).toBeGreaterThanOrEqual(2);
  });
});

describe("a loaded list and a failed refresh", () => {
  it("keeps the members it already shows", async () => {
    let fail = false;
    mockFetch({
      ...SIGNED_IN,
      "GET /api/workspaces/eng/members": () =>
        fail
          ? json({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, 500)
          : json([
              {
                userId: "u1",
                name: "Ana Pop",
                email: "ana@example.com",
                image: null,
                role: "admin",
              },
            ]),
    });
    const { queryClient } = renderApp("/settings/workspace/eng/members");
    expect(await screen.findByText("ana@example.com")).toBeTruthy();

    fail = true;
    const key = ["workspaces", "eng", "members"];
    await queryClient.refetchQueries({ queryKey: key });
    await vi.waitFor(() => expect(queryClient.getQueryState(key)?.status).toBe("error"));
    // Let React render the failed state before looking.
    await new Promise((r) => setTimeout(r, 50));

    expect(screen.getByText("ana@example.com")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("working state (FR-011)", () => {
  it("a profile save can't be sent twice while the server is answering", async () => {
    let release: (res: Response) => void = () => {};
    const calls = mockFetch({
      ...SIGNED_IN,
      "PATCH /api/me": () =>
        new Promise<Response>((r) => {
          release = r;
        }),
    });
    renderApp("/settings/account");
    const save = await screen.findByRole("button", { name: "Save" });

    fireEvent.click(save);
    await vi.waitFor(() => expect(save.getAttribute("aria-busy")).toBe("true"));
    fireEvent.click(save);
    fireEvent.click(save);

    const patches = () => calls.filter((c) => c.method === "PATCH" && c.path === "/api/me");
    await vi.waitFor(() => expect(patches()).toHaveLength(1));
    fireEvent.click(save);
    await new Promise((r) => setTimeout(r, 20));
    expect(patches()).toHaveLength(1);
    release(json({ user: { ...USER } }));
    await vi.waitFor(() => expect(save.hasAttribute("aria-busy")).toBe(false));
  });
});
