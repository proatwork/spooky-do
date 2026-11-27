import "../src/i18n";
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OnboardingSteps } from "../src/components/onboarding/OnboardingSteps";
import type { OnboardingStep } from "../src/lib/onboarding";
import { type Call, callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

const NAME_TAKEN = "A workspace with that name already exists. Choose another name.";
const CREATED = {
  workspace: {
    id: "w1",
    name: "Engineering",
    archived: false,
    autoJoinEnabled: false,
    autoJoinRole: "member",
  },
};
const EXPIRES_AT = "2026-12-04T10:00:00.000Z";
const LINK = "http://localhost/invitation/inv1";
const ME = {
  user: { id: "u1", name: "Ana Pop", email: "ana@example.com", image: null, position: null },
  workspaces: [
    { id: "old", name: "Archive", role: "admin", archived: true },
    { id: "w9", name: "HR", role: "admin", archived: false },
  ],
};

function invited(body: unknown) {
  const { email, role } = body as { email: string; role: string };
  return json({ invitation: { id: "inv1", email, role, expiresAt: EXPIRES_AT }, link: LINK }, 201);
}

function renderSteps(handlers: Handlers, initialStep: OnboardingStep = "workspace") {
  const calls = mockFetch(handlers);
  const { router } = renderRoutes(
    { "/onboarding": () => <OnboardingSteps initialStep={initialStep} /> },
    "/onboarding",
    { stubs: ["/"] },
  );
  return { calls, router };
}

const heading = (name: string) => screen.findByRole("heading", { name });

async function createWorkspace(name: string) {
  fireEvent.change(await screen.findByLabelText("Workspace name"), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: "Create workspace" }));
}

async function invite(email: string) {
  fireEvent.change(await screen.findByLabelText("Email"), { target: { value: email } });
  fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
}

const invitationPosts = (calls: Call[], workspaceId: string) =>
  callsTo(calls, "POST", `/api/workspaces/${workspaceId}/invitations`);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("onboarding steps", () => {
  it("creates the workspace, then invite, then done, then home", async () => {
    const { calls, router } = renderSteps({ "POST /api/workspaces": () => json(CREATED, 201) });

    await createWorkspace("Engineering");

    expect(await heading("Invite your colleagues")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/workspaces")[0]?.body).toEqual({ name: "Engineering" });

    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(await heading("You're all set.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("/ page")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");
  });

  it("shows NAME_TAKEN inline and stays on the workspace step", async () => {
    renderSteps({
      "POST /api/workspaces": () => json({ code: "NAME_TAKEN", message: NAME_TAKEN }, 409),
    });

    await createWorkspace("Engineering");

    expect(await screen.findByText(NAME_TAKEN)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Create your first workspace" })).toBeTruthy();
  });

  it("skips the workspace step without creating one", async () => {
    const { calls } = renderSteps({ "GET /api/me": () => json(ME) });

    fireEvent.click(await screen.findByRole("button", { name: "Skip" }));

    expect(await heading("Invite your colleagues")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/workspaces")).toHaveLength(0);
  });

  it("starts at the step it is given", async () => {
    renderSteps({}, "invite");
    expect(await heading("Invite your colleagues")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Skip" })).toBeTruthy();
  });

  it("invites into the workspace created in step 1 and shows the link to send", async () => {
    const { calls } = renderSteps({
      "POST /api/workspaces": () => json(CREATED, 201),
      "POST /api/workspaces/w1/invitations": invited,
    });

    await createWorkspace("Engineering");
    await invite("bo@example.com");

    expect(
      await screen.findByText(
        "Email isn't set up, so send this link to bo@example.com yourself. It expires on December 4, 2026.",
      ),
    ).toBeTruthy();
    expect((screen.getByLabelText("Invitation link") as HTMLInputElement).value).toBe(LINK);
    expect(invitationPosts(calls, "w1")[0]?.body).toEqual({
      email: "bo@example.com",
      role: "member",
    });
    expect(callsTo(calls, "GET", "/api/me")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await heading("You're all set.")).toBeTruthy();
  });

  it("invites into the first active workspace when step 1 was skipped", async () => {
    const { calls } = renderSteps(
      { "GET /api/me": () => json(ME), "POST /api/workspaces/w9/invitations": invited },
      "invite",
    );

    await invite("bo@example.com");

    expect(await screen.findByLabelText("Invitation link")).toBeTruthy();
    expect(invitationPosts(calls, "w9")).toHaveLength(1);
  });
});
