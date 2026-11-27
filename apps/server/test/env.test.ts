import { describe, expect, it } from "vitest";
import { ConfigError, readConfig } from "../src/env";

const GOOD = "x".repeat(44);

describe("readConfig", () => {
  it("fails fast when AUTH_SECRET is missing", () => {
    expect(() => readConfig({ SECRETS_KEY: GOOD })).toThrow(ConfigError);
    expect(() => readConfig({ SECRETS_KEY: GOOD })).toThrow(/AUTH_SECRET/);
  });

  it("fails fast when SECRETS_KEY is missing or too short", () => {
    expect(() => readConfig({ AUTH_SECRET: GOOD })).toThrow(/SECRETS_KEY/);
    expect(() => readConfig({ AUTH_SECRET: GOOD, SECRETS_KEY: "short" })).toThrow(
      /32 random bytes/,
    );
  });

  it("treats SETUP_CODE as optional", () => {
    expect(readConfig({ AUTH_SECRET: GOOD, SECRETS_KEY: GOOD }).setupCode).toBeUndefined();
    expect(
      readConfig({ AUTH_SECRET: GOOD, SECRETS_KEY: GOOD, SETUP_CODE: "" }).setupCode,
    ).toBeUndefined();
    expect(readConfig({ AUTH_SECRET: GOOD, SECRETS_KEY: GOOD, SETUP_CODE: "abc" }).setupCode).toBe(
      "abc",
    );
  });

  it("never includes secret values in its errors", () => {
    try {
      readConfig({ AUTH_SECRET: GOOD, SECRETS_KEY: "tiny-secret" });
    } catch (e) {
      expect(String(e)).not.toContain("tiny-secret");
    }
  });
});
