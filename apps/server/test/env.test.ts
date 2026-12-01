import { describe, expect, it } from "vitest";
import {
  ConfigError,
  checkBindings,
  DEFAULT_APP_NAME,
  MAX_APP_NAME_LENGTH,
  readConfig,
} from "../src/env";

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

  describe("APP_NAME (feature 002 FR-008a)", () => {
    const base = { AUTH_SECRET: GOOD, SECRETS_KEY: GOOD };

    it("defaults to PPM when it isn't set", () => {
      expect(readConfig(base).appName).toBe(DEFAULT_APP_NAME);
      expect(DEFAULT_APP_NAME).toBe("PPM");
    });

    it("uses a valid name, trimmed", () => {
      expect(readConfig({ ...base, APP_NAME: "  Acme Projects " }).appName).toBe("Acme Projects");
      const longest = "a".repeat(MAX_APP_NAME_LENGTH);
      expect(readConfig({ ...base, APP_NAME: longest }).appName).toBe(longest);
    });

    it("fails fast on a blank name", () => {
      expect(() => readConfig({ ...base, APP_NAME: "" })).toThrow(ConfigError);
      expect(() => readConfig({ ...base, APP_NAME: "   " })).toThrow(/APP_NAME/);
    });

    it("fails fast on a name that is too long", () => {
      expect(() => readConfig({ ...base, APP_NAME: "a".repeat(MAX_APP_NAME_LENGTH + 1) })).toThrow(
        /1 to 40 characters/,
      );
    });

    it("fails fast on a value that isn't text", () => {
      expect(() => readConfig({ ...base, APP_NAME: 42 })).toThrow(ConfigError);
    });
  });
});

describe("checkBindings", () => {
  const bucket = { put: () => {}, get: () => {} };

  it("fails fast when the ATTACHMENTS bucket is missing", () => {
    expect(() => checkBindings({})).toThrow(ConfigError);
    expect(() => checkBindings({})).toThrow(/ATTACHMENTS/);
    expect(() => checkBindings({ ATTACHMENTS: "not a bucket" })).toThrow(/ATTACHMENTS/);
  });

  it("accepts an R2 bucket", () => {
    expect(() => checkBindings({ ATTACHMENTS: bucket })).not.toThrow();
  });
});
