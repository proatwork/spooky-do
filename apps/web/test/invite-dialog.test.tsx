import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InviteDialog, InviteForm } from "../src/components/InviteDialog";
import { PendingInvitations } from "../src/components/workspace/PendingInvitations";
import { callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

const ALREADY_MEMBER = "This person is already a member of this workspace.";
const EXPIRES_AT = "2026-12-04T10:00:00.000Z";
const LINK = "http://localhost/invitation/inv1";
const INVITES = "/api/workspaces/w1/invitations";
const PENDING = [{ id: "inv1", email: "bo@example.com", role: "viewer", expiresAt: EXPIRES_AT }];

function created(link?: string) {
  return (body: unknown) =>
    json(
      {
        invitation: { id: "inv1", ...(body as object), expiresAt: EXPIRES_AT },
        ...(link && { link }),
      },
      201,
    );
}

function renderForm(handlers: Handlers) {
  const calls = mockFetch(handlers);
  renderRoutes({ "/": () => <InviteForm workspaceId="w1" /> }, "/");
  return calls;
}

async function invite(email: string, role?: string) {
  fireEvent.change(await screen.findByLabelText("Email"), { target: { value: email } });
  if (role) fireEvent.change(screen.getByLabelText("Role"), { target: { value: role } });
  fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("invite form", () => {
  it("sends email and role, and shows the link to copy when email isn't set up", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const calls = renderForm({ [`POST ${INVITES}`]: created(LINK) });

    await invite(" Bo@Example.com ", "admin");

    expect(
      await screen.findByText(
        "Email isn't set up, so send this link to bo@example.com yourself. It expires on December 4, 2026.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", INVITES)[0]?.body).toEqual({
      email: "bo@example.com",
      role: "admin",
    });
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(LINK);
  });

  it("says the invitation was sent when email is set up", async () => {
    renderForm({ [`POST ${INVITES}`]: created() });

    await invite("bo@example.com");

    expect(await screen.findByText("Invitation sent to bo@example.com.")).toBeTruthy();
    expect(screen.queryByLabelText("Invitation link")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Invite someone else" }));
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("");
  });

  it("shows ALREADY_MEMBER next to the email", async () => {
    renderForm({
      [`POST ${INVITES}`]: () => json({ code: "ALREADY_MEMBER", message: ALREADY_MEMBER }, 409),
    });

    await invite("ana@example.com");

    expect(await screen.findByText(ALREADY_MEMBER)).toBeTruthy();
    expect(screen.getByLabelText("Email").getAttribute("aria-invalid")).toBe("true");
  });

  it("refuses a malformed email without calling the server", async () => {
    const calls = renderForm({});

    await invite("nope");

    expect(await screen.findByText("Enter a valid email address.")).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it("opens as a dialog titled with the workspace", async () => {
    mockFetch({});
    renderRoutes(
      {
        "/": () => (
          <InviteDialog open onOpenChange={() => undefined} workspaceId="w1" workspaceName="HR" />
        ),
      },
      "/",
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Invite people to HR")).toBeTruthy();
  });
});

describe("pending invitations", () => {
  function renderPending(handlers: Handlers, readOnly = false) {
    const calls = mockFetch({ [`GET ${INVITES}`]: () => json(PENDING), ...handlers });
    renderRoutes({ "/": () => <PendingInvitations workspaceId="w1" readOnly={readOnly} /> }, "/");
    return calls;
  }

  it("lists each invitation with its role and expiry", async () => {
    renderPending({});
    expect(await screen.findByText("bo@example.com")).toBeTruthy();
    expect(screen.getByText("Viewer · Expires on December 4, 2026")).toBeTruthy();
  });

  it("resends and shows the new link", async () => {
    const newLink = "http://localhost/invitation/inv2";
    const calls = renderPending({
      "POST /api/invitations/inv1/resend": () =>
        json({ invitation: { ...PENDING[0], id: "inv2" }, link: newLink }),
    });

    fireEvent.click(await screen.findByRole("button", { name: "Resend" }));

    const input = (await screen.findByLabelText("Invitation link")) as HTMLInputElement;
    expect(input.value).toBe(newLink);
    expect(callsTo(calls, "POST", "/api/invitations/inv1/resend")).toHaveLength(1);
  });

  it("revokes only after confirming", async () => {
    const calls = renderPending({ "DELETE /api/invitations/inv1": () => json(null, 204) });

    fireEvent.click(await screen.findByRole("button", { name: "Revoke" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Revoke the invitation for bo@example.com? The link stops working immediately.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "DELETE", "/api/invitations/inv1")).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke" }));

    await vi.waitFor(() =>
      expect(callsTo(calls, "DELETE", "/api/invitations/inv1")).toHaveLength(1),
    );
    await vi.waitFor(() => expect(callsTo(calls, "GET", INVITES)).toHaveLength(2));
  });

  it("disables resend and revoke in an archived workspace", async () => {
    renderPending({}, true);
    expect((await screen.findByRole("button", { name: "Resend" })).hasAttribute("disabled")).toBe(
      true,
    );
    expect(screen.getByRole("button", { name: "Revoke" }).hasAttribute("disabled")).toBe(true);
  });
});
