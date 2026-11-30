/**
 * Test-only D1 query counter (research R18). Wraps a D1Database so that every
 * `prepare().first/all/run/raw`, `exec` and `batch` counts as one round trip (a batch counts as 1,
 * per contracts/http-api.md). Pass the wrapper as the request's `DB` binding so better-auth's
 * queries are counted too.
 */
import { expect } from "vitest";
import { type CountingD1, countingD1 } from "../../src/http/budget";

export { type CountingD1, countingD1 };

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
