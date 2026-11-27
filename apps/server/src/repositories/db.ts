/**
 * The only way into D1 for our own code (constitution VI). Biome's `noRestrictedImports` keeps
 * `kysely` and this module out of everything except src/repositories/** and src/auth/adapter.ts.
 */
import { type Compilable, Kysely } from "kysely";
import type { DB } from "../db/types";
import { type BatchResult, runBatch } from "./batch";
import { D1Dialect } from "./d1-dialect";

export interface Db {
  readonly d1: D1Database;
  readonly k: Kysely<DB>;
  batch(queries: readonly Compilable[]): Promise<BatchResult[]>;
}

const cache = new WeakMap<D1Database, Db>();

/** One Kysely instance per D1 binding object. Tests pass a query-counting wrapper. */
export function getDb(d1: D1Database): Db {
  let db = cache.get(d1);
  if (!db) {
    db = {
      d1,
      k: new Kysely<DB>({ dialect: new D1Dialect(d1) }),
      batch: (queries) => runBatch(d1, queries),
    };
    cache.set(d1, db);
  }
  return db;
}
