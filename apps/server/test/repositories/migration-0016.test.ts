/**
 * Feature 013 migration 0016 (data-model.md): the OAuth provider's tables exist, deleting a
 * person deletes their consents and tokens, and the token check's lookup uses its index.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { addMember, createWorkspace, signedInUser } from "../support/fixtures";
import { connectClient } from "../support/mcp";

const PROVIDER_TABLES = [
  "jwks",
  "oauthClient",
  "oauthResource",
  "oauthClientResource",
  "oauthRefreshToken",
  "oauthAccessToken",
  "oauthConsent",
  "oauthClientAssertion",
];

describe("0016_mcp.sql", () => {
  it("creates the provider's tables", async () => {
    const { results } = await env.DB.prepare(
      "select name from sqlite_master where type = 'table'",
    ).all<{ name: string }>();
    const names = results.map((r) => r.name);
    for (const table of PROVIDER_TABLES) expect(names).toContain(table);
  });

  it("looks up a consent by person and client through its index", async () => {
    const { results } = await env.DB.prepare(
      `explain query plan select id from "oauthConsent" where "userId" = ? and "clientId" = ?`,
    )
      .bind("u", "c")
      .all<{ detail: string }>();
    expect(results.map((r) => r.detail).join(" ")).toContain("oauthConsent_userId_clientId_idx");
  });

  it("deletes a person's consents and refresh tokens with the person", async () => {
    const user = await signedInUser();
    const w = await createWorkspace();
    await addMember(w.id, user.id, "member");
    await connectClient(user.cookie);
    const counts = async () =>
      (
        await env.DB.batch([
          env.DB.prepare(`select count(*) as n from "oauthConsent" where "userId" = ?`).bind(
            user.id,
          ),
          env.DB.prepare(`select count(*) as n from "oauthRefreshToken" where "userId" = ?`).bind(
            user.id,
          ),
        ])
      ).map((r) => (r.results[0] as { n: number }).n);
    expect(await counts()).toEqual([1, 1]);
    await env.DB.batch([
      env.DB.prepare(`delete from "member" where "userId" = ?`).bind(user.id),
      env.DB.prepare(`delete from "session" where "userId" = ?`).bind(user.id),
      env.DB.prepare(`delete from "account" where "userId" = ?`).bind(user.id),
      env.DB.prepare(`delete from "user" where id = ?`).bind(user.id),
    ]);
    expect(await counts()).toEqual([0, 0]);
  });
});
