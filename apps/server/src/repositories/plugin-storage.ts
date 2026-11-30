/**
 * Plugin storage (feature 011 FR-014, research R9; data-model.md `plugin_storage`): keys per
 * installation. The quota (bytes and keys) is checked inside the write, so concurrent writes
 * can't overshoot it.
 */
import { PLUGIN_STORAGE_MAX_BYTES, PLUGIN_STORAGE_MAX_KEYS } from "@ppm/shared";
import { sql } from "kysely";
import { clock } from "../ports/clock";
import { raw } from "./change-events";
import { getDb } from "./db";

/** Sorts after every character a key can hold, for prefix ranges. */
const MAX_CODE_POINT = String.fromCodePoint(0x10ffff);
/** Keys per page of a listing. */
export const PLUGIN_STORAGE_PAGE_SIZE = 100;

export async function getStorageValue(
  d1: D1Database,
  installationId: string,
  key: string,
): Promise<string | null> {
  const row = await getDb(d1)
    .k.selectFrom("plugin_storage")
    .select("value")
    .where("installation_id", "=", installationId)
    .where("key", "=", key)
    .executeTakeFirst();
  return row?.value ?? null;
}

/**
 * Writes a key unless the installation's other keys plus this value would pass the quota.
 * Returns false when the quota refused it (nothing changed). One query.
 */
export async function putStorageValue(
  d1: D1Database,
  installationId: string,
  key: string,
  value: string,
): Promise<boolean> {
  const db = getDb(d1);
  const [result] = await db.batch([
    raw(
      db,
      sql`insert into plugin_storage (installation_id, key, value, updated_at)
        select ${installationId}, ${key}, ${value}, ${clock().now()}
        where (select coalesce(sum(length(cast(value as blob))), 0) from plugin_storage
            where installation_id = ${installationId} and key != ${key})
            + length(cast(${value} as blob)) <= ${PLUGIN_STORAGE_MAX_BYTES}
          and (select count(*) from plugin_storage
            where installation_id = ${installationId} and key != ${key}) < ${PLUGIN_STORAGE_MAX_KEYS}
        on conflict (installation_id, key) do update
          set value = excluded.value, updated_at = excluded.updated_at`,
    ),
  ]);
  return (result?.changes ?? 0) > 0;
}

export async function deleteStorageValue(
  d1: D1Database,
  installationId: string,
  key: string,
): Promise<void> {
  await getDb(d1)
    .k.deleteFrom("plugin_storage")
    .where("installation_id", "=", installationId)
    .where("key", "=", key)
    .execute();
}

/** Keys in order, optionally under a prefix, after `cursor` (the last key seen). One query. */
export async function listStorageKeys(
  d1: D1Database,
  installationId: string,
  opts: { prefix?: string | undefined; cursor?: string | undefined },
): Promise<{ items: { key: string; updatedAt: number }[]; nextCursor: string | null }> {
  let q = getDb(d1)
    .k.selectFrom("plugin_storage")
    .select(["key", "updated_at"])
    .where("installation_id", "=", installationId)
    .orderBy("key")
    .limit(PLUGIN_STORAGE_PAGE_SIZE + 1);
  if (opts.prefix) {
    // A range over the primary key: every key that starts with the prefix sorts in it.
    q = q.where("key", ">=", opts.prefix).where("key", "<", `${opts.prefix}${MAX_CODE_POINT}`);
  }
  if (opts.cursor) q = q.where("key", ">", opts.cursor);
  const rows = await q.execute();
  const page = rows.slice(0, PLUGIN_STORAGE_PAGE_SIZE);
  return {
    items: page.map((r) => ({ key: r.key, updatedAt: r.updated_at })),
    nextCursor: rows.length > PLUGIN_STORAGE_PAGE_SIZE ? (page.at(-1)?.key ?? null) : null,
  };
}
