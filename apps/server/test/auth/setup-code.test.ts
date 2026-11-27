import { describe, expect, it } from "vitest";
import { setupCodeMatches } from "../../src/auth/setup-code";

describe("setupCodeMatches (R5)", () => {
  it("accepts the exact code", async () => {
    expect(await setupCodeMatches("test-code-123", "test-code-123")).toBe(true);
  });
  it("rejects a different code of the same length", async () => {
    expect(await setupCodeMatches("test-code-124", "test-code-123")).toBe(false);
  });
  it("rejects codes of different lengths without throwing", async () => {
    expect(await setupCodeMatches("x", "test-code-123")).toBe(false);
    expect(await setupCodeMatches("test-code-123-and-more", "test-code-123")).toBe(false);
  });
  it("is case-sensitive", async () => {
    expect(await setupCodeMatches("TEST-CODE-123", "test-code-123")).toBe(false);
  });
});
