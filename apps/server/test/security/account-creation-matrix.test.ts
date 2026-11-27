/**
 * SC-002: every attempt to create an account without the setup code, an invitation or a
 * verified company-domain auto-join is refused, 100%. Each case counts users before and after.
 */
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  auth,
  call,
  callWith,
  createInvitationRow,
  createUser,
  createWorkspace,
  req,
  setDomains,
} from "../support/fixtures";
import { completeOAuth, configureProvider, mockTokenEndpoint, startSignIn } from "../support/oauth";

afterEach(async () => {
  vi.restoreAllMocks();
  await setDomains([], false);
});

async function users() {
  const r = await getDb(env.DB)
    .k.selectFrom("user")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .executeTakeFirstOrThrow();
  return Number(r.n);
}

async function refused(label: string, attempt: () => Promise<unknown>) {
  const before = await users();
  try {
    await attempt();
  } catch {
    // A thrown refusal is still a refusal; what matters is that nobody was created.
  }
  expect(await users(), label).toBe(before);
}

const pw = "correct horse battery";

describe("account-creation refusal matrix (SC-002)", () => {
  it("refuses every path that lacks an approval", async () => {
    // Unclaimed deployment, wrong or missing code.
    await refused("claim with a wrong code", () =>
      call(
        req("/api/setup/claim", {
          method: "POST",
          body: { code: "nope", name: "A", email: "a@acme.com", password: pw },
        }),
      ),
    );
    await refused("claim with no code configured", () =>
      callWith(
        req("/api/setup/claim", {
          method: "POST",
          body: { code: "test-code-123", name: "A", email: "a@acme.com", password: pw },
        }),
        { SETUP_CODE: undefined },
      ),
    );
    // Claim once, then the code is spent.
    await call(
      req("/api/setup/claim", {
        method: "POST",
        body: { code: "test-code-123", name: "Root", email: "root@acme.com", password: pw },
      }),
    );
    await refused("claim after claiming", () =>
      call(
        req("/api/setup/claim", {
          method: "POST",
          body: { code: "test-code-123", name: "B", email: "b@acme.com", password: pw },
        }),
      ),
    );
    await refused("email sign-up endpoint", () =>
      call(
        req("/api/auth/sign-up/email", {
          method: "POST",
          body: { name: "C", email: "c@acme.com", password: pw },
        }),
      ),
    );
    await refused("admin plugin create-user route", () =>
      call(
        req("/api/auth/admin/create-user", {
          method: "POST",
          body: { name: "D", email: "d@acme.com", password: pw },
        }),
      ),
    );
    await refused("server createUser without approval", async () =>
      (await auth()).api.createUser({ body: { name: "E", email: "e@acme.com", password: pw } }),
    );

    const root = await createUser({ role: "deployment_admin" });
    await configureProvider("google", { adminId: root.id });
    await refused("provider sign-in with no invitation or auto-join", async () => {
      mockTokenEndpoint("google", {
        sub: "g1",
        email: "f@gmail.com",
        email_verified: true,
        name: "F",
      });
      await completeOAuth(await startSignIn("google"), "google");
    });
    await setDomains(["acme.com"]);
    await createWorkspace({ autoJoin: true });
    await refused("auto-join with an unverified email", async () => {
      vi.restoreAllMocks();
      mockTokenEndpoint("google", {
        sub: "g2",
        email: "g@acme.com",
        email_verified: false,
        name: "G",
      });
      await completeOAuth(await startSignIn("google"), "google");
    });

    const w = await createWorkspace();
    const expired = await createInvitationRow({
      workspaceId: w.id,
      inviterId: root.id,
      email: "h@acme.com",
      expiresInMs: -1,
    });
    await refused("expired invitation", () =>
      call(
        req(`/api/invitations/${expired}/accept`, {
          method: "POST",
          body: { name: "H", password: pw },
        }),
      ),
    );
    const revoked = await createInvitationRow({
      workspaceId: w.id,
      inviterId: root.id,
      email: "i@acme.com",
      status: "canceled",
    });
    await refused("revoked invitation", () =>
      call(
        req(`/api/invitations/${revoked}/accept`, {
          method: "POST",
          body: { name: "I", password: pw },
        }),
      ),
    );
    const accepted = await createInvitationRow({
      workspaceId: w.id,
      inviterId: root.id,
      email: "j@acme.com",
      status: "accepted",
    });
    await refused("already-accepted invitation", () =>
      call(
        req(`/api/invitations/${accepted}/accept`, {
          method: "POST",
          body: { name: "J", password: pw },
        }),
      ),
    );

    await setDomains(["acme.com"], true);
    const outside = await createInvitationRow({
      workspaceId: w.id,
      inviterId: root.id,
      email: "k@gmail.com",
    });
    await refused("invitation to an outside email under enforcement", () =>
      call(
        req(`/api/invitations/${outside}/accept`, {
          method: "POST",
          body: { name: "K", password: pw },
        }),
      ),
    );
    const inside = await createInvitationRow({
      workspaceId: w.id,
      inviterId: root.id,
      email: "l@acme.com",
    });
    await refused(
      "provider invitation acceptance with an outside email under enforcement",
      async () => {
        vi.restoreAllMocks();
        mockTokenEndpoint("google", {
          sub: "g3",
          email: "l@gmail.com",
          email_verified: true,
          name: "L",
        });
        const start = await call(
          req(`/api/invitations/${inside}/accept/social`, {
            method: "POST",
            body: { provider: "google" },
          }),
        );
        await completeOAuth(start, "google");
      },
    );
  });
});
