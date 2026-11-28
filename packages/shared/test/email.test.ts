import { describe, expect, it } from "vitest";
import {
  digestSettingsPatchSchema,
  EMAIL_SETTING_TYPES,
  emailSetupInputSchema,
  emailTypeFor,
  isValidTimeZone,
  normalizeAppUrl,
  reasonsFor,
} from "../src/email";
import { NOTIFICATION_REASONS } from "../src/notifications";

describe("email types", () => {
  it("maps every notification reason to an email choice, and back", () => {
    for (const reason of NOTIFICATION_REASONS) {
      const type = emailTypeFor(reason);
      expect(EMAIL_SETTING_TYPES).toContain(type);
      expect(reasonsFor(type)).toContain(reason);
    }
    expect(emailTypeFor("unassigned")).toBe("assignment");
    expect(emailTypeFor("restored")).toBe("archived");
    expect(new Set(EMAIL_SETTING_TYPES.flatMap(reasonsFor))).toEqual(new Set(NOTIFICATION_REASONS));
  });
});

describe("normalizeAppUrl", () => {
  it.each([
    ["https://pm.example.com", "https://pm.example.com"],
    ["https://pm.example.com/", "https://pm.example.com"],
    ["https://pm.example.com:8443", "https://pm.example.com:8443"],
    ["http://localhost:8787", "http://localhost:8787"],
    ["http://127.0.0.1:5173/", "http://127.0.0.1:5173"],
  ])("accepts %s", (input, expected) => {
    expect(normalizeAppUrl(input)).toBe(expected);
  });

  it.each([
    "http://pm.example.com",
    "https://pm.example.com/app",
    "https://pm.example.com/?x=1",
    "https://user:pw@pm.example.com",
    "ftp://pm.example.com",
    "not a url",
    `https://${"a".repeat(200)}.com`,
  ])("refuses %s", (input) => {
    expect(normalizeAppUrl(input)).toBeNull();
  });
});

describe("schemas", () => {
  const good = {
    provider: "resend",
    apiKey: "re_123",
    fromName: "PPM",
    fromAddress: " Digest@Example.com ",
    appUrl: "https://pm.example.com/",
  };

  it("normalises the setup form", () => {
    expect(emailSetupInputSchema.parse(good)).toEqual({
      ...good,
      fromAddress: "digest@example.com",
      appUrl: "https://pm.example.com",
    });
  });

  it("refuses bad setup values", () => {
    for (const bad of [
      { ...good, provider: "smtp" },
      { ...good, fromName: " " },
      { ...good, fromAddress: "nope" },
      { ...good, appUrl: "https://pm.example.com/path" },
      { ...good, extra: 1 },
    ]) {
      expect(emailSetupInputSchema.safeParse(bad).success).toBe(false);
    }
    const { apiKey: _key, ...withoutKey } = good;
    expect(emailSetupInputSchema.safeParse(withoutKey).success).toBe(true);
  });

  it("checks time zones with Intl", () => {
    expect(isValidTimeZone("Europe/Bucharest")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(digestSettingsPatchSchema.safeParse({ timeZone: "Nowhere/City" }).success).toBe(false);
    expect(digestSettingsPatchSchema.safeParse({ frequency: "hourly" }).success).toBe(false);
    expect(digestSettingsPatchSchema.parse({ frequency: "weekly", timeZone: "UTC" })).toEqual({
      frequency: "weekly",
      timeZone: "UTC",
    });
  });
});
