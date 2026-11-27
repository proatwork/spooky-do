/** FR-001: the setup code and passwords never appear in console output. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { call, nextIp, req, signInRequest } from "../support/fixtures";

afterEach(() => vi.restoreAllMocks());

describe("log hygiene (FR-001)", () => {
  it("doesn't log the setup code or passwords on claim, failed claim or sign-in", async () => {
    const lines: string[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(" "));
      });
    }
    const password = "a password nobody should log";
    await call(
      req("/api/setup/claim", {
        method: "POST",
        body: { code: "wrong-code-xyz", name: "N", email: "n@acme.com", password },
      }),
    );
    await call(
      req("/api/setup/claim", {
        method: "POST",
        body: { code: "test-code-123", name: "N", email: "n@acme.com", password },
      }),
    );
    await call(signInRequest("n@acme.com", "another secret attempt!", nextIp()));
    const output = lines.join("\n");
    for (const secret of ["test-code-123", "wrong-code-xyz", password, "another secret attempt!"]) {
      expect(output.includes(secret), secret).toBe(false);
    }
  });
});
