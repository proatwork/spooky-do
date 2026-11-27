import { listDurableObjectIds, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { LIVE_CLOSE_SESSION_ENDED } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { pushToUser } from "../../src/live/push";
import type { UserChannel } from "../../src/live/UserChannel";
import { call, req, signedInUser, signIn } from "../support/fixtures";
import { openLive } from "../support/live";

describe("UserChannel (R10)", () => {
  it("delivers a push to every open socket of the user and reports how many", async () => {
    const u = await signedInUser();
    const second = await signIn(u.email);
    const a = await openLive(u.cookie);
    const b = await openLive(second);
    const delivered = await pushToUser(env, u.id, {
      type: "WORKSPACE_ARCHIVED",
      workspaceId: "w1",
    });
    expect(delivered).toBe(2);
    expect((await a.next()).type).toBe("WORKSPACE_ARCHIVED");
    expect((await b.next()).type).toBe("WORKSPACE_ARCHIVED");
  });

  it("skips the acting session and marks the message bySelf", async () => {
    const u = await signedInUser();
    const otherCookie = await signIn(u.email);
    const acting = await openLive(u.cookie);
    const other = await openLive(otherCookie);
    const session = await (await call(req("/api/auth/get-session", { cookie: u.cookie }))).json<{
      session: { id: string };
    }>();
    const delivered = await pushToUser(
      env,
      u.id,
      { type: "ROLE_CHANGED", workspaceId: "w1", role: "viewer" },
      { excludeSessionId: session.session.id },
    );
    expect(delivered).toBe(1);
    expect(await other.next()).toMatchObject({ type: "ROLE_CHANGED", bySelf: true });
    expect(acting.messages).toEqual([]);
  });

  it("closes only the targeted session's sockets", async () => {
    const u = await signedInUser();
    const otherCookie = await signIn(u.email);
    const keep = await openLive(otherCookie);
    const end = await openLive(u.cookie);
    const session = await (await call(req("/api/auth/get-session", { cookie: u.cookie }))).json<{
      session: { id: string };
    }>();
    await env.USER_CHANNEL.getByName(u.id).closeSessions([session.session.id]);
    await new Promise((r) => setTimeout(r, 100));
    expect(end.closed?.code).toBe(LIVE_CLOSE_SESSION_ENDED);
    expect(keep.closed).toBeNull();
  });

  it("answers pings with pongs via the hibernation auto-response", async () => {
    const u = await signedInUser();
    await openLive(u.cookie);
    await runInDurableObject(
      env.USER_CHANNEL.getByName(u.id),
      async (_instance: UserChannel, state) => {
        const pair = state.getWebSocketAutoResponse();
        expect(pair?.request).toBe("ping");
        expect(pair?.response).toBe("pong");
      },
    );
  });

  it("lists one Durable Object per user", async () => {
    const before = (await listDurableObjectIds(env.USER_CHANNEL)).length;
    const u = await signedInUser();
    await openLive(u.cookie);
    expect((await listDurableObjectIds(env.USER_CHANNEL)).length).toBe(before + 1);
  });
});
