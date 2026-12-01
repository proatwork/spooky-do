/**
 * Admin -> Files (feature 008 User Story 8, research R12): where new uploads go, the bucket
 * connections replaced before, and the built-in limits. Deployment-wide, so nothing here is
 * scoped to a workspace; only deployment admins reach it. The secret key is never read back.
 */
import { type Compilable, sql } from "kysely";
import { auditInsert } from "./audit";
import { raw } from "./change-events";
import { type Db, getDb } from "./db";
import type { Actor } from "./scope";

export interface BucketFields {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
}

/** A bucket's last error, as `storage_location.last_error` holds it (`auth: …`). */
export interface LocationError {
  /** The bucket refused the saved keys, rather than being out of reach. */
  refused: boolean;
  message: string;
  at: number;
}

export interface StorageSettings {
  location:
    | { kind: "builtin" }
    | ({
        kind: "s3";
        id: string;
        testedAt: number;
        lastError: LocationError | null;
      } & BucketFields);
  /** What the current location holds. */
  holds: { files: number; bytes: number };
  /** Replaced buckets that still hold files, read-only (FR-026). */
  previous: { id: string; endpoint: string; bucket: string; files: number }[];
  maxFileBytes: number;
  workspaceQuotaBytes: number;
}

function parseError(message: string | null, at: number | null): LocationError | null {
  if (message === null || at === null) return null;
  const [kind, ...rest] = message.split(": ");
  return { refused: kind === "auth", message: rest.join(": ") || message, at };
}

interface LocationRow {
  id: string;
  endpoint: string;
  region: string;
  bucket: string;
  access_key_id: string;
  tested_at: number;
  last_error: string | null;
  last_error_at: number | null;
}

/** The reads behind StorageSettings, for the end of any batch. */
function settingsReads(db: Db): Compilable[] {
  const current = sql`(select storage_location_id from deployment_settings where id = 1)`;
  return [
    raw(
      db,
      sql`select max_file_bytes, workspace_quota_bytes from deployment_settings where id = 1`,
    ),
    raw(
      db,
      sql`select id, endpoint, region, bucket, access_key_id, tested_at, last_error, last_error_at
        from storage_location where id = ${current}`,
    ),
    raw(
      db,
      sql`select l.id, l.endpoint, l.bucket,
          (select count(*) from attachment a where a.location_id = l.id) as files
        from storage_location l where l.retired_at is not null
          and exists (select 1 from attachment a where a.location_id = l.id)
        order by l.retired_at desc`,
    ),
    raw(
      db,
      sql`select count(*) as files, coalesce(sum(size), 0) as bytes from attachment
        where kind = 'file' and status = 'ready' and removed_at is null
          and location_id is ${current}`,
    ),
  ];
}

function toSettings(results: { rows: Record<string, unknown>[] }[]): StorageSettings {
  const [settings, location, previous, holds] = results.slice(-4);
  const s = settings?.rows[0] as { max_file_bytes: number; workspace_quota_bytes: number };
  const loc = location?.rows[0] as LocationRow | undefined;
  const held = holds?.rows[0] as { files: number; bytes: number } | undefined;
  return {
    location: loc
      ? {
          kind: "s3",
          id: loc.id,
          endpoint: loc.endpoint,
          region: loc.region,
          bucket: loc.bucket,
          accessKeyId: loc.access_key_id,
          testedAt: loc.tested_at,
          lastError: parseError(loc.last_error, loc.last_error_at),
        }
      : { kind: "builtin" },
    holds: { files: held?.files ?? 0, bytes: held?.bytes ?? 0 },
    previous: ((previous?.rows ?? []) as StorageSettings["previous"]).map((p) => ({ ...p })),
    maxFileBytes: s.max_file_bytes,
    workspaceQuotaBytes: s.workspace_quota_bytes,
  };
}

/** The settings, the current bucket, the replaced ones and what the current one holds: one batch. */
export async function storageSettings(d1: D1Database): Promise<StorageSettings> {
  const db = getDb(d1);
  return toSettings(await db.batch(settingsReads(db)));
}

export interface StorageChange {
  /** Omitted: the location stays as it is. */
  location?:
    | { kind: "builtin" }
    | ({ kind: "s3"; id: string; secretKeyEnc: string; testedAt: number } & BucketFields);
  maxFileBytes: number;
  workspaceQuotaBytes: number;
}

/**
 * Saves the location and the limits in one batch, with an audit entry for each that changed. A
 * new bucket becomes current and the one it replaces is retired, kept for reading until it holds
 * no file (research R12). Files never move.
 */
export async function saveStorage(
  d1: D1Database,
  actor: Actor,
  before: StorageSettings,
  change: StorageChange,
): Promise<StorageSettings> {
  const db = getDb(d1);
  const now = Date.now();
  const statements: Compilable[] = [];
  const previousId = before.location.kind === "s3" ? before.location.id : null;
  const where = (l: StorageSettings["location"] | NonNullable<StorageChange["location"]>) =>
    l.kind === "s3" ? { kind: "s3", endpoint: l.endpoint, bucket: l.bucket } : { kind: "builtin" };
  const target = { type: "deployment" as const, id: null };
  const auditActor = { userId: actor.userId, name: actor.name, email: actor.email };

  const next = change.location;
  const moves = next && !(next.kind === "builtin" && previousId === null);
  if (next && moves) {
    if (next.kind === "s3") {
      statements.push(
        raw(
          db,
          sql`insert into storage_location (id, endpoint, region, bucket, access_key_id,
              secret_key_enc, created_by, created_at, tested_at)
            values (${next.id}, ${next.endpoint}, ${next.region}, ${next.bucket},
              ${next.accessKeyId}, ${next.secretKeyEnc}, ${actor.userId}, ${now},
              ${next.testedAt})`,
        ),
      );
    }
    statements.push(
      raw(
        db,
        sql`update deployment_settings
          set storage_location_id = ${next.kind === "s3" ? next.id : null} where id = 1`,
      ),
    );
    if (previousId !== null) {
      statements.push(
        raw(
          db,
          sql`update storage_location set retired_at = ${now}
            where id = ${previousId} and retired_at is null`,
        ),
      );
    }
    statements.push(
      auditInsert(d1, {
        action: "storage.location_changed",
        actor: auditActor,
        target,
        details: { from: where(before.location), to: where(next) },
      }),
    );
  }
  if (
    change.maxFileBytes !== before.maxFileBytes ||
    change.workspaceQuotaBytes !== before.workspaceQuotaBytes
  ) {
    statements.push(
      raw(
        db,
        sql`update deployment_settings set max_file_bytes = ${change.maxFileBytes},
          workspace_quota_bytes = ${change.workspaceQuotaBytes} where id = 1`,
      ),
      auditInsert(d1, {
        action: "storage.limits_changed",
        actor: auditActor,
        target,
        details: {
          maxFileBytes: { from: before.maxFileBytes, to: change.maxFileBytes },
          workspaceQuotaBytes: { from: before.workspaceQuotaBytes, to: change.workspaceQuotaBytes },
        },
      }),
    );
  }
  // The answer is read in the same batch, after the writes.
  return toSettings(await db.batch([...statements, ...settingsReads(db)]));
}
