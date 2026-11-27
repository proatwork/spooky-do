/**
 * Test-only D1 query counter (research R18). Wraps a D1Database so that every
 * `prepare().first/all/run/raw`, `exec` and `batch` counts as one round trip (a batch counts as 1,
 * per contracts/http-api.md). Pass the wrapper as the request's `DB` binding so better-auth's
 * queries are counted too.
 */
import { expect } from "vitest";

export interface CountingD1 {
  db: D1Database;
  count(): number;
  reset(): void;
  /** SQL of every statement prepared since the last reset, for debugging a budget. */
  statements: string[];
}

const COUNTED_STATEMENT_METHODS = new Set(["first", "all", "run", "raw"]);

function wrapStatement(stmt: D1PreparedStatement, tick: () => void): D1PreparedStatement {
  return new Proxy(stmt, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      if (prop === "bind") {
        return (...args: unknown[]) => wrapStatement(value.apply(target, args), tick);
      }
      if (COUNTED_STATEMENT_METHODS.has(String(prop))) {
        return (...args: unknown[]) => {
          tick();
          return value.apply(target, args);
        };
      }
      return value.bind(target);
    },
  });
}

export function countingD1(inner: D1Database): CountingD1 {
  let n = 0;
  const statements: string[] = [];
  const tick = () => {
    n++;
  };
  const db = new Proxy(inner, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === "prepare") {
        return (sql: string) => {
          statements.push(sql);
          return wrapStatement(target.prepare(sql), tick);
        };
      }
      if (prop === "batch") {
        return (stmts: D1PreparedStatement[]) => {
          tick();
          return target.batch(stmts);
        };
      }
      if (prop === "exec") {
        return (sql: string) => {
          tick();
          return target.exec(sql);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return {
    db,
    count: () => n,
    statements,
    reset: () => {
      n = 0;
      statements.length = 0;
    },
  };
}

/** Runs `fn` with a fresh counter and asserts it used at most `budget` D1 round trips. */
export async function expectBudget<T>(
  counter: CountingD1,
  budget: number,
  fn: () => Promise<T>,
): Promise<T> {
  counter.reset();
  const result = await fn();
  expect(counter.count(), `D1 round trips (budget ${budget})`).toBeLessThanOrEqual(budget);
  return result;
}
