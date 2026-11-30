/** Feature 011 research R4: plugin tokens are signed, expire, and name one installation. */
import { PLUGIN_TOKEN_TTL_MS } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import {
  isPluginToken,
  mintPluginToken,
  unverifiedPluginId,
  verifyPluginToken,
} from "../../src/plugins/token";

const SECRET = "a-test-secret-that-is-long-enough-0123456789";
const NOW = 1_800_000_000_000;
const claims = { pluginId: "sample", installationId: "inst1", scopesVersion: 3 };

describe("plugin tokens", () => {
  it("round-trips its claims until it expires", async () => {
    const token = await mintPluginToken(SECRET, claims, NOW);
    expect(isPluginToken(token)).toBe(true);
    expect(unverifiedPluginId(token)).toBe("sample");
    expect(await verifyPluginToken(SECRET, token, NOW + PLUGIN_TOKEN_TTL_MS - 1)).toEqual({
      ...claims,
      expiresAt: NOW + PLUGIN_TOKEN_TTL_MS,
    });
    expect(await verifyPluginToken(SECRET, token, NOW + PLUGIN_TOKEN_TTL_MS)).toBeNull();
  });

  it("refuses another secret, changed claims and malformed tokens", async () => {
    const token = await mintPluginToken(SECRET, claims, NOW);
    expect(await verifyPluginToken(`${SECRET}x`, token, NOW)).toBeNull();
    const parts = token.split(".");
    for (const [i, value] of [
      [1, "other"],
      [2, "inst2"],
      [3, String(NOW + 10 * PLUGIN_TOKEN_TTL_MS)],
      [4, "4"],
    ] as const) {
      const forged = [...parts];
      forged[i] = value;
      expect(await verifyPluginToken(SECRET, forged.join("."), NOW), `part ${i}`).toBeNull();
    }
    for (const bad of ["", "ppm_pl", "ppm_pl.a.b.c.d", `${token}.extra`, "ppm_pl.a!.b.1.1.sig"]) {
      expect(await verifyPluginToken(SECRET, bad, NOW), bad).toBeNull();
    }
    expect(isPluginToken("Bearer-ish")).toBe(false);
    expect(unverifiedPluginId("nope")).toBeNull();
  });
});
