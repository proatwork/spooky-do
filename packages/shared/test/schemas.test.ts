import { describe, expect, it } from "vitest";
import {
  autoJoinRoleSchema,
  companyDomainSchema,
  companyDomainsSchema,
  emailDomain,
  emailSchema,
  nameSchema,
  passwordSchema,
  workspaceNameSchema,
} from "../src/schemas";

describe("emailSchema", () => {
  it("trims and lowercases, keeping dots and +tags", () => {
    expect(emailSchema.parse("  Ana.Maria+hr@ACME.com ")).toBe("ana.maria+hr@acme.com");
  });
  it("rejects non-emails", () => {
    expect(emailSchema.safeParse("not-an-email").success).toBe(false);
  });
  it("takes the domain after the last @", () => {
    expect(emailDomain("weird@name@Acme.COM")).toBe("acme.com");
  });
});

describe("passwordSchema (FR-008a)", () => {
  it("accepts 12 characters with no complexity rules", () => {
    expect(passwordSchema.safeParse("aaaaaaaaaaaa").success).toBe(true);
  });
  it("rejects 11 characters with PASSWORD_TOO_SHORT", () => {
    const r = passwordSchema.safeParse("aaaaaaaaaaa");
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe("PASSWORD_TOO_SHORT");
  });
});

describe("names", () => {
  it("requires 1–100 characters after trimming", () => {
    expect(nameSchema.safeParse("   ").success).toBe(false);
    expect(nameSchema.parse("  Ana ")).toBe("Ana");
    expect(nameSchema.safeParse("x".repeat(101)).success).toBe(false);
  });
  it("limits workspace names to 80 characters", () => {
    expect(workspaceNameSchema.safeParse("x".repeat(80)).success).toBe(true);
    expect(workspaceNameSchema.safeParse("x".repeat(81)).success).toBe(false);
  });
});

describe("company domains", () => {
  it("normalizes case and a leading @", () => {
    expect(companyDomainSchema.parse("@ACME.com")).toBe("acme.com");
  });
  it("converts internationalized names to punycode", () => {
    expect(companyDomainSchema.parse("bücher.de")).toBe("xn--bcher-kva.de");
  });
  it("rejects paths, ports, spaces and single labels", () => {
    for (const bad of ["acme.com/x", "acme.com:80", "ac me.com", "localhost", "-acme.com"]) {
      expect(companyDomainSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
  it("allows at most 20 and removes duplicates", () => {
    expect(companyDomainsSchema.parse(["a.com", "A.com"])).toEqual(["a.com"]);
    const many = Array.from({ length: 21 }, (_, i) => `d${i}.com`);
    expect(companyDomainsSchema.safeParse(many).success).toBe(false);
  });
});

describe("autoJoinRoleSchema", () => {
  it("never allows admin", () => {
    expect(autoJoinRoleSchema.safeParse("admin").success).toBe(false);
    expect(autoJoinRoleSchema.parse("viewer")).toBe("viewer");
  });
});
