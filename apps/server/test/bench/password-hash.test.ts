/**
 * Research R9 spike, kept in CI so every release is benchmarked (constitution VII).
 * Measures better-auth's default password hash and verify inside workerd.
 */
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { describe, expect, it } from "vitest";

/** Constitution VII / research R9: one hash must stay under this much time. */
const MAX_HASH_MS = 200;
const CONCURRENT_VERIFIES = 10;
const PASSWORD = "correct horse battery staple";

describe("password hashing benchmark (R9)", () => {
  it("hashes and verifies within the CPU budget", async () => {
    const t0 = performance.now();
    const hash = await hashPassword(PASSWORD);
    const t1 = performance.now();
    expect(await verifyPassword({ hash, password: PASSWORD })).toBe(true);
    const t2 = performance.now();
    const results = await Promise.all(
      Array.from({ length: CONCURRENT_VERIFIES }, () =>
        verifyPassword({ hash, password: PASSWORD }),
      ),
    );
    const t3 = performance.now();
    console.log(
      JSON.stringify({
        hashMs: Math.round(t1 - t0),
        verifyMs: Math.round(t2 - t1),
        concurrentVerifiesMs: Math.round(t3 - t2),
        hashPrefix: hash.slice(0, 12),
      }),
    );
    expect(results.every(Boolean)).toBe(true);
    expect(t1 - t0).toBeLessThan(MAX_HASH_MS);
  });
});
