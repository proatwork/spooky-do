/**
 * The signed-in person's own profile (FR-008b), appearance (feature 002 FR-018) and password
 * (FR-008a, User Story 7).
 */
import type { Accent, Theme } from "@ppm/shared";
import { getDb } from "./db";

export async function updateProfile(
  d1: D1Database,
  userId: string,
  changes: { name?: string; position?: string | null; theme?: Theme; accent?: Accent },
): Promise<{
  id: string;
  name: string;
  email: string;
  image: string | null;
  position: string | null;
  theme: Theme;
  accent: Accent;
}> {
  return getDb(d1)
    .k.updateTable("user")
    .set({ ...changes, updatedAt: new Date().toISOString() })
    .where("id", "=", userId)
    .returning(["id", "name", "email", "image", "position", "theme", "accent"])
    .executeTakeFirstOrThrow();
}

/**
 * Sets a new password hash, clears data-model.md `user.must_change_password` and ends every other
 * session, in one batch. Returns the IDs of the sessions it ended.
 */
export async function replacePassword(
  d1: D1Database,
  userId: string,
  passwordHash: string,
  keepSessionId: string,
): Promise<string[]> {
  const db = getDb(d1);
  const now = new Date().toISOString();
  const [ended] = await db.batch([
    db.k
      .selectFrom("session")
      .select("id")
      .where("userId", "=", userId)
      .where("id", "!=", keepSessionId),
    db.k
      .updateTable("account")
      .set({ password: passwordHash, updatedAt: now })
      .where("userId", "=", userId)
      .where("providerId", "=", "credential"),
    db.k
      .updateTable("user")
      .set({ mustChangePassword: 0, updatedAt: now })
      .where("id", "=", userId),
    db.k.deleteFrom("session").where("userId", "=", userId).where("id", "!=", keepSessionId),
  ]);
  return (ended?.rows ?? []).map((r) => r.id as string);
}

export function setLastWorkspaceQuery(d1: D1Database, userId: string, workspaceId: string) {
  return getDb(d1)
    .k.updateTable("user")
    .set({ lastWorkspaceId: workspaceId })
    .where("id", "=", userId);
}

export async function listAccountProviders(
  d1: D1Database,
  userId: string,
): Promise<("credential" | "google" | "microsoft")[]> {
  const rows = await getDb(d1)
    .k.selectFrom("account")
    .select("providerId")
    .where("userId", "=", userId)
    .orderBy("providerId")
    .execute();
  return rows.map((r) => r.providerId);
}
