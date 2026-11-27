/**
 * Atomic batches for Kysely on D1 (research R16). `env.DB.batch()` runs its statements as one
 * transaction, so this is the only way to make a multi-statement write all-or-nothing
 * (constitution II). Batch results skip Kysely's result plugins: rows come back as D1 returns them.
 */
import type { Compilable } from "kysely";

export type BindValue = string | number | null | ArrayBuffer | Uint8Array;

export interface BatchResult<R = Record<string, unknown>> {
  rows: R[];
  changes: number;
}

/** D1 can't bind `undefined`, BigInt or Date. Refuse them loudly instead of storing garbage. */
export function assertBindable(
  params: readonly unknown[],
  sql: string,
): asserts params is BindValue[] {
  params.forEach((value, index) => {
    if (
      value === undefined ||
      typeof value === "bigint" ||
      value instanceof Date ||
      typeof value === "boolean"
    ) {
      const kind = value instanceof Date ? "Date" : typeof value;
      throw new TypeError(
        `Parameter ${index + 1} is a ${kind}, which D1 can't bind. Use epoch-millisecond numbers, 0/1 or null. In: ${sql}`,
      );
    }
  });
}

export function toStatement(db: D1Database, query: Compilable): D1PreparedStatement {
  const compiled = query.compile();
  assertBindable(compiled.parameters, compiled.sql);
  return db.prepare(compiled.sql).bind(...compiled.parameters);
}

export async function runBatch(
  db: D1Database,
  queries: readonly Compilable[],
): Promise<BatchResult[]> {
  if (queries.length === 0) return [];
  const results = await db.batch(queries.map((q) => toStatement(db, q)));
  return results.map((r) => ({
    rows: (r.results ?? []) as Record<string, unknown>[],
    changes: r.meta.changes ?? 0,
  }));
}
