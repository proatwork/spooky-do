import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AppEnv } from "../../src/http/context";
import { onError } from "../../src/http/errors";
import { requireSession } from "../../src/http/session";
import { getDb } from "../../src/repositories/db";
import { auth, createUser, signIn, testConfig } from "../support/fixtures";

async function probe(cookie?: string) {
  const app = new Hono<AppEnv>();
  app.onError(onError);
  app.use(async (c, next) => {
    c.set("config", testConfig());
    c.set("auth", await auth());
    await next();
  });
  app.get("/", requireSession, (c) => c.json(c.var.principal));
  return app.request("/", { headers: cookie ? { cookie } : {} }, env);
}

describe("principal middleware", () => {
  it("rejects requests without a session", async () => {
    const res = await probe();
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe("UNAUTHENTICATED");
  });

  it("resolves the signed-in user", async () => {
    const u = await createUser({ role: "deployment_admin" });
    const res = await probe(await signIn(u.email));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      userId: u.id,
      email: u.email,
      isDeploymentAdmin: true,
      mustChangePassword: false,
    });
  });

  it("rejects deactivated users", async () => {
    const u = await createUser();
    const cookie = await signIn(u.email);
    // Deactivation itself (admin plugin ban + session revocation) is User Story 8. Here the
    // session survives, so the middleware must refuse a banned user on its own.
    await getDb(env.DB).k.updateTable("user").set({ banned: 1 }).where("id", "=", u.id).execute();
    const res = await probe(cookie);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("ACCOUNT_DEACTIVATED");
  });
});
