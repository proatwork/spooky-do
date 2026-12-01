/**
 * Feature 013 (MCP server) storage: the provider's own tables, read and written where PPM needs
 * them (data-model.md; research R3, R10, R11). PPM adds no table of its own.
 */
import { mcpClientName, redirectHost } from "@ppm/shared";
import { newId } from "../lib/ids";
import { getDb } from "./db";

/** The consent and the person an AI client acts for (research R3), in one query. */
export async function findMcpConsent(d1: D1Database, userId: string, clientId: string) {
  return getDb(d1)
    .k.selectFrom("oauthConsent as c")
    .innerJoin("user as u", "u.id", "c.userId")
    .select([
      "c.id as consentId",
      "u.id",
      "u.name",
      "u.email",
      "u.image",
      "u.role",
      "u.banned",
      "u.position",
      "u.mustChangePassword",
      "u.theme",
      "u.accent",
      "u.digestFrequency",
      "u.timeZone",
    ])
    .where("c.userId", "=", userId)
    .where("c.clientId", "=", clientId)
    .executeTakeFirst();
}

/** Registers the MCP address of one origin as an OAuth resource, once (research R11). */
export async function insertMcpResource(
  d1: D1Database,
  identifier: string,
  name: string,
  at: number,
): Promise<void> {
  const iso = new Date(at).toISOString();
  await getDb(d1)
    .k.insertInto("oauthResource")
    .values({ id: newId(), identifier, name, createdAt: iso, updatedAt: iso })
    .onConflict((oc) => oc.column("identifier").doNothing())
    .execute();
}

export interface McpClientRow {
  clientId: string;
  name: string;
  redirectHost: string;
  connectedAt: number;
}

function firstRedirect(uris: string | null): string {
  try {
    const list = JSON.parse(uris ?? "[]") as unknown;
    return Array.isArray(list) && typeof list[0] === "string" ? list[0] : "";
  } catch {
    return "";
  }
}

/** The person's connected apps: each client they allowed, newest first (research R10). */
export async function listMcpClients(d1: D1Database, userId: string): Promise<McpClientRow[]> {
  const rows = await getDb(d1)
    .k.selectFrom("oauthConsent as c")
    .innerJoin("oauthClient as o", "o.clientId", "c.clientId")
    .select(["c.clientId", "o.name", "o.redirectUris", "c.createdAt"])
    .where("c.userId", "=", userId)
    .orderBy("c.createdAt", "desc")
    .execute();
  return rows.map((r) => ({
    clientId: r.clientId,
    name: mcpClientName(r.name),
    redirectHost: redirectHost(firstRedirect(r.redirectUris)),
    connectedAt: Date.parse(String(r.createdAt)),
  }));
}

/**
 * Ends a client's access for one person (research R10): the consent and every token, in one
 * batch, since deleting the consent alone leaves issued tokens working. False when there was
 * no consent.
 */
export async function disconnectMcpClient(
  d1: D1Database,
  userId: string,
  clientId: string,
): Promise<boolean> {
  const db = getDb(d1);
  const [, , consent] = await db.batch([
    db.k
      .deleteFrom("oauthAccessToken")
      .where("userId", "=", userId)
      .where("clientId", "=", clientId),
    db.k
      .deleteFrom("oauthRefreshToken")
      .where("userId", "=", userId)
      .where("clientId", "=", clientId),
    db.k.deleteFrom("oauthConsent").where("userId", "=", userId).where("clientId", "=", clientId),
  ]);
  return (consent?.changes ?? 0) > 0;
}

/** The consent page's view of a client, and whether the person has any workspace (US1-3). */
export async function consentInfo(d1: D1Database, userId: string, clientId: string) {
  const db = getDb(d1);
  const [clients, members] = await db.batch([
    db.k
      .selectFrom("oauthClient")
      .select(["name", "redirectUris"])
      .where("clientId", "=", clientId),
    db.k.selectFrom("member").select("id").where("userId", "=", userId).limit(1),
  ]);
  const client = clients?.rows[0] as { name: string | null; redirectUris: string } | undefined;
  return {
    client: client
      ? {
          name: mcpClientName(client.name),
          redirectHost: redirectHost(firstRedirect(client.redirectUris)),
        }
      : null,
    hasWorkspace: (members?.rows.length ?? 0) > 0,
  };
}

/** Whether the person belongs to any workspace (US1 scenario 3). */
export async function hasAnyWorkspace(d1: D1Database, userId: string): Promise<boolean> {
  const row = await getDb(d1)
    .k.selectFrom("member")
    .select("id")
    .where("userId", "=", userId)
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
}
