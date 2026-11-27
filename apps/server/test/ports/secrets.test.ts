import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "../../src/ports/secrets";

const KEY = "k".repeat(40);

describe("secrets at rest (R12)", () => {
  it("round-trips with a versioned $ba$1$ payload", async () => {
    const enc = await encryptSecret(KEY, "client-secret-value");
    expect(enc.startsWith("$ba$1$")).toBe(true);
    expect(enc).not.toContain("client-secret-value");
    expect(await decryptSecret(KEY, enc)).toBe("client-secret-value");
  });

  it("produces different ciphertexts for the same plaintext", async () => {
    expect(await encryptSecret(KEY, "same")).not.toBe(await encryptSecret(KEY, "same"));
  });

  it("can't be decrypted with another key", async () => {
    const enc = await encryptSecret(KEY, "value");
    await expect(decryptSecret("z".repeat(40), enc)).rejects.toThrow();
  });
});
