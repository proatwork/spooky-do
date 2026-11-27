import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { setEmailSender } from "../../src/ports/email";
import { getDb } from "../../src/repositories/db";
import { fakeEmailSender } from "../support/fake-email";
import { addMember, call, createWorkspace, json, req, signedInUser } from "../support/fixtures";

let restore: (() => void) | undefined;
afterEach(() => restore?.());

async function setup() {
  const w = await createWorkspace();
  const admin = await signedInUser();
  await addMember(w.id, admin.id, "admin");
  return { w, admin };
}

const patch = (w: string, cookie: string, body: Record<string, unknown>) =>
  call(req(`/api/workspaces/${w}`, { method: "PATCH", cookie, body }));

describe("workspace auto-join setting (FR-020)", () => {
  it("lets a workspace admin turn auto-join on with a default role, and audits it", async () => {
    const { w, admin } = await setup();
    const res = await patch(w.id, admin.cookie, { autoJoinEnabled: true, autoJoinRole: "viewer" });
    expect(res.status).toBe(200);
    const body = await json<{
      workspace: { autoJoinEnabled: boolean; autoJoinRole: string };
      notice?: string;
    }>(res);
    expect(body.workspace).toMatchObject({ autoJoinEnabled: true, autoJoinRole: "viewer" });
    const audit = await getDb(env.DB)
      .k.selectFrom("audit_log_entry")
      .select(["action", "details"])
      .where("workspace_id", "=", w.id)
      .executeTakeFirstOrThrow();
    expect(audit.action).toBe("workspace.auto_join_changed");
  });

  it("never lets auto-join grant admin", async () => {
    const { w, admin } = await setup();
    const res = await patch(w.id, admin.cookie, { autoJoinEnabled: true, autoJoinRole: "admin" });
    expect(res.status).toBe(422);
  });

  it("explains that without email only provider sign-ins can auto-join", async () => {
    const { w, admin } = await setup();
    const without = await json<{ notice?: string }>(
      await patch(w.id, admin.cookie, { autoJoinEnabled: true }),
    );
    expect(without.notice).toBe("AUTO_JOIN_NEEDS_PROVIDER");
    restore = setEmailSender(fakeEmailSender());
    const withEmail = await json<{ notice?: string }>(
      await patch(w.id, admin.cookie, { autoJoinEnabled: true }),
    );
    expect(withEmail.notice).toBeUndefined();
  });

  it("is for workspace admins only", async () => {
    const { w } = await setup();
    const m = await signedInUser();
    await addMember(w.id, m.id, "member");
    expect((await patch(w.id, m.cookie, { autoJoinEnabled: true })).status).toBe(403);
  });
});
