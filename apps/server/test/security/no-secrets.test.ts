/**
 * SC-006: no API response ever shows a saved secret: provider client secrets, password hashes, or
 * the deployment's own secrets.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { app } from "../../src/index";
import { buildOpenApiDocument } from "../../src/openapi/document";
import { getDb } from "../../src/repositories/db";
import {
  addMember,
  auth,
  call,
  createInvitationRow,
  createWorkspace,
  req,
  signedInUser,
  testConfig,
} from "../support/fixtures";

const PROVIDER_SECRET = "very-secret-client-secret-value";

describe("no secrets in responses (SC-006)", () => {
  it("never returns secrets or hashes from any GET endpoint", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    await call(
      req("/api/admin/providers/google", {
        method: "PUT",
        cookie: da.cookie,
        body: { clientId: "gid", clientSecret: PROVIDER_SECRET },
      }),
    );
    const w = await createWorkspace();
    await addMember(w.id, da.id, "admin");
    const inv = await createInvitationRow({
      workspaceId: w.id,
      inviterId: da.id,
      email: "x@acme.com",
    });
    const hashes = (await getDb(env.DB).k.selectFrom("account").select("password").execute())
      .map((a) => a.password)
      .filter(Boolean) as string[];
    const secrets = [
      PROVIDER_SECRET,
      testConfig().authSecret,
      testConfig().secretsKey,
      testConfig().setupCode as string,
      ...hashes,
    ];
    const encrypted = (
      await getDb(env.DB)
        .k.selectFrom("sign_in_provider")
        .select("client_secret_enc")
        .executeTakeFirstOrThrow()
    ).client_secret_enc;
    secrets.push(encrypted);

    const doc = (await buildOpenApiDocument(app, await auth())) as {
      paths: Record<string, Record<string, unknown>>;
    };
    const gets = Object.entries(doc.paths).filter(
      ([path, item]) => "get" in item && !path.startsWith("/api/auth/callback"),
    );
    expect(gets.length).toBeGreaterThan(10);
    for (const [template] of gets) {
      const path = template
        .replace("{id}", template.includes("invitations") ? inv : w.id)
        .replace("{key}", "x")
        .replace("{provider}", "google");
      const res = await call(req(path, { cookie: da.cookie }));
      const body = await res.text();
      for (const secret of secrets)
        expect(body.includes(secret), `${path} leaked a secret`).toBe(false);
      expect(body.includes("$ba$"), `${path} leaked an encrypted payload`).toBe(false);
    }
  });
});
