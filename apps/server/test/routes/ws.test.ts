import { listDurableObjectIds } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ORIGIN, signedInUser } from "../support/fixtures";

function upgrade(headers: Record<string, string>) {
  return exports.default.fetch(
    new Request(`${ORIGIN}/ws/user`, { headers: { upgrade: "websocket", ...headers } }),
  );
}

describe("GET /ws/user", () => {
  it("refuses an upgrade without a session, and creates no Durable Object", async () => {
    const before = (await listDurableObjectIds(env.USER_CHANNEL)).length;
    const res = await upgrade({ origin: ORIGIN });
    expect(res.status).toBe(401);
    expect((await listDurableObjectIds(env.USER_CHANNEL)).length).toBe(before);
  });

  it("refuses a foreign Origin even with a valid session", async () => {
    const u = await signedInUser();
    const before = (await listDurableObjectIds(env.USER_CHANNEL)).length;
    const res = await upgrade({ origin: "https://evil.example", cookie: u.cookie });
    expect(res.status).toBe(403);
    expect((await listDurableObjectIds(env.USER_CHANNEL)).length).toBe(before);
  });

  it("upgrades for a signed-in user on our origin", async () => {
    const u = await signedInUser();
    const res = await upgrade({ origin: ORIGIN, cookie: u.cookie });
    expect(res.status).toBe(101);
    res.webSocket?.accept();
    res.webSocket?.close();
  });
});
