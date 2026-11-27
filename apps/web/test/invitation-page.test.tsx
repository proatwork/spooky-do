import "../src/i18n";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvitationView } from "../src/components/invitation/InvitationView";
import type { PublicInvitation } from "../src/lib/invitation";
import { callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

const CROPPED = new Blob(["cropped"], { type: "image/webp" });
vi.mock("../src/lib/crop-image", () => ({ cropImageToBlob: vi.fn(async () => CROPPED) }));

const ID = "inv1";
const PENDING: PublicInvitation = {
  status: "pending",
  workspaceName: "HR",
  inviterName: "Ana Pop",
  email: "bo@example.com",
  role: "member",
  expiresAt: "2026-12-04T10:00:00.000Z",
  hasAccount: false,
  providers: [],
};
const SESSION = { user: { id: "u2", name: "Bo Li", email: "bo@example.com", image: null } };
const ACCEPT = `POST /api/invitations/${ID}/accept`;

function renderView(invitation: PublicInvitation, handlers: Handlers = {}, signedIn = false) {
  const calls = mockFetch({
    [`GET /api/invitations/${ID}/public`]: () => json(invitation),
    "GET /api/auth/get-session": () => json({ ...SESSION, session: { id: "s2" } }),
    ...handlers,
  });
  const { router, queryClient } = renderRoutes(
    {
      "/invitation/$id": () => (
        <InvitationView invitationId={ID} invitation={invitation} signedIn={signedIn} />
      ),
    },
    `/invitation/${ID}`,
    { stubs: ["/sign-in", "/workspace/$id"] },
  );
  return { calls, router, queryClient };
}

function register(name = "Bo Li", password = "a long enough password") {
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: name } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Create account and join" }));
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:avatar");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("invitation landing page", () => {
  it("asks a new person for name, password and avatar, with the email as fixed text", async () => {
    renderView(PENDING);

    expect(await screen.findByText("Ana Pop invited you to join HR as Member.")).toBeTruthy();
    expect(screen.getByText("bo@example.com")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Email" })).toBeNull();
    for (const label of ["Your name", "Password", "Avatar (optional)"]) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
  });

  it("creates the account, uploads the avatar, refreshes the session and opens the workspace", async () => {
    const { calls, router } = renderView(PENDING, {
      [ACCEPT]: () => json({ workspaceId: "w1" }, 201),
      "PUT /api/me/avatar": () => json({ image: "/api/avatars/u2-x" }),
    });
    await screen.findByLabelText("Your name");
    fireEvent.change(screen.getByLabelText("Avatar (optional)"), {
      target: { files: [new File(["png"], "a.png", { type: "image/png" })] },
    });

    register();

    expect(await screen.findByText("/workspace/$id page")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/workspace/w1");
    expect(callsTo(calls, "POST", `/api/invitations/${ID}/accept`)[0]?.body).toEqual({
      name: "Bo Li",
      password: "a long enough password",
    });
    const order = calls.map((c) => `${c.method} ${c.path}`);
    expect(order.indexOf("PUT /api/me/avatar")).toBeGreaterThan(order.indexOf(ACCEPT));
    expect(order.indexOf("GET /api/auth/get-session")).toBeGreaterThan(order.indexOf(ACCEPT));
  });

  it("checks the password length before calling the server", async () => {
    const { calls } = renderView(PENDING);
    await screen.findByLabelText("Your name");

    register("Bo Li", "short");

    expect(await screen.findByText("Use at least 12 characters.")).toBeTruthy();
    expect(callsTo(calls, "POST", `/api/invitations/${ID}/accept`)).toHaveLength(0);
  });

  it("sends an existing account to sign in and come back", async () => {
    const { router } = renderView(PENDING, {
      [ACCEPT]: () =>
        json(
          { code: "ACCOUNT_EXISTS_SIGN_IN", message: "An account with this email exists." },
          409,
        ),
    });
    await screen.findByLabelText("Your name");

    register();

    expect(await screen.findByText("/sign-in page")).toBeTruthy();
    expect(router.state.location.search).toEqual({ next: `/invitation/${ID}` });
  });

  it("offers only sign-in when the invited email already has an account", async () => {
    renderView({ ...PENDING, hasAccount: true });

    const link = await screen.findByRole("link", { name: "Sign in to accept" });
    expect(link.getAttribute("href")).toBe(`/sign-in?next=%2Finvitation%2F${ID}`);
    expect(screen.queryByLabelText("Your name")).toBeNull();
  });

  it("lets a signed-in visitor accept with their account", async () => {
    const { calls, router } = renderView(
      { ...PENDING, hasAccount: true },
      { [ACCEPT]: () => json({ workspaceId: "w1" }, 201) },
      true,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Accept invitation" }));

    expect(await screen.findByText("/workspace/$id page")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/workspace/w1");
    expect(callsTo(calls, "POST", `/api/invitations/${ID}/accept`)[0]?.body).toEqual({});
  });

  it.each([
    ["expired", "This invitation has expired"],
    ["revoked", "This invitation was withdrawn"],
  ] as const)("explains a %s invitation and who to ask", async (status, title) => {
    renderView({ ...PENDING, status });

    expect(await screen.findByRole("heading", { name: title })).toBeTruthy();
    expect(screen.getByText("Ask Ana Pop or a HR admin for a new one.")).toBeTruthy();
    expect(screen.queryByLabelText("Your name")).toBeNull();
  });

  it("tells someone holding an accepted invitation to sign in", async () => {
    renderView({ ...PENDING, status: "accepted" });

    expect(
      await screen.findByRole("heading", { name: "This invitation was already accepted" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
  });
});
