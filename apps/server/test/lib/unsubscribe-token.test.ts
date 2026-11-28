/** Unsubscribe tokens (feature 007 research R10, FR-026). */
import { describe, expect, it } from "vitest";
import { newId } from "../../src/lib/ids";
import { unsubscribeToken, verifyUnsubscribeToken } from "../../src/lib/unsubscribe-token";

const SECRET = "test-auth-secret-0123456789abcdef0123456789abcdef";

describe("unsubscribe tokens", () => {
  it("round-trips and never expires", async () => {
    const id = newId();
    const token = await unsubscribeToken(SECRET, id);
    expect(token.startsWith(`${id}.`)).toBe(true);
    expect(await verifyUnsubscribeToken(SECRET, token)).toBe(id);
    expect(await unsubscribeToken(SECRET, id)).toBe(token);
  });

  it("refuses a tampered signature, another person's ID, or another secret", async () => {
    const id = newId();
    const other = newId();
    const token = await unsubscribeToken(SECRET, id);
    const [, signature] = token.split(".");
    const flipped = `${id}.${signature?.[0] === "A" ? "B" : "A"}${signature?.slice(1)}`;
    expect(await verifyUnsubscribeToken(SECRET, flipped)).toBeNull();
    expect(await verifyUnsubscribeToken(SECRET, `${other}.${signature}`)).toBeNull();
    expect(await verifyUnsubscribeToken(`${SECRET}-other`, token)).toBeNull();
  });

  it.each(["", "abc", "a.b.c", `${"x".repeat(32)}.`, `${"x".repeat(32)}.!!!`, "../../etc.xyz"])(
    "refuses a malformed token %j",
    async (token) => {
      expect(await verifyUnsubscribeToken(SECRET, token)).toBeNull();
    },
  );
});
