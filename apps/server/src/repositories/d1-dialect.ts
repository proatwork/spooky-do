/**
 * Kysely dialect for Cloudflare D1 (research R16).
 *
 * Modelled on kysely-d1 by Aiden Wallis (MIT, https://github.com/aidenwallis/kysely-d1), which
 * has had no release in over 12 months (constitution XVII). Differences:
 * - `numAffectedRows` is always a BigInt, even when it's 0. The invitation `accepting` guard
 *   needs to tell "0 rows" from "unknown".
 * - Transactions throw: D1 has none. All-or-nothing writes use `batch()` (./batch.ts).
 */
import {
  type CompiledQuery,
  type DatabaseConnection,
  type DatabaseIntrospector,
  type Dialect,
  type DialectAdapter,
  type Driver,
  type Kysely,
  type QueryCompiler,
  type QueryResult,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
} from "kysely";

export class D1Dialect implements Dialect {
  constructor(private readonly db: D1Database) {}

  createAdapter(): DialectAdapter {
    return new SqliteAdapter();
  }

  createDriver(): Driver {
    return new D1Driver(this.db);
  }

  createQueryCompiler(): QueryCompiler {
    return new SqliteQueryCompiler();
  }

  // biome-ignore lint/suspicious/noExplicitAny: Kysely's introspector is schema-agnostic.
  createIntrospector(db: Kysely<any>): DatabaseIntrospector {
    return new SqliteIntrospector(db);
  }
}

class D1Driver implements Driver {
  constructor(private readonly db: D1Database) {}

  async init(): Promise<void> {}

  async acquireConnection(): Promise<DatabaseConnection> {
    return new D1Connection(this.db);
  }

  async beginTransaction(): Promise<void> {
    throw new Error("D1 has no transactions. Use batch() for all-or-nothing writes.");
  }

  async commitTransaction(): Promise<void> {
    throw new Error("D1 has no transactions. Use batch() for all-or-nothing writes.");
  }

  async rollbackTransaction(): Promise<void> {
    throw new Error("D1 has no transactions. Use batch() for all-or-nothing writes.");
  }

  async releaseConnection(): Promise<void> {}

  async destroy(): Promise<void> {}
}

class D1Connection implements DatabaseConnection {
  constructor(private readonly db: D1Database) {}

  async executeQuery<R>(compiled: CompiledQuery): Promise<QueryResult<R>> {
    const result = await this.db
      .prepare(compiled.sql)
      .bind(...compiled.parameters)
      .all<R>();
    if (!result.success) {
      throw new Error(`D1 query failed: ${compiled.sql}`);
    }
    const changes = result.meta.changes ?? 0;
    const lastRowId = result.meta.last_row_id;
    return {
      rows: result.results ?? [],
      numAffectedRows: BigInt(changes),
      ...(lastRowId ? { insertId: BigInt(lastRowId) } : {}),
    };
  }

  // biome-ignore lint/correctness/useYield: D1 can't stream results.
  async *streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {
    throw new Error("D1 does not support streaming queries.");
  }
}
