import { describe, expect, it } from "vitest";
import { decideRedirect, safeNext } from "../src/lib/guards";

const base = { signedIn: true, mustChangePassword: false };

describe("decideRedirect", () => {
  it("shows only /setup on an unclaimed deployment", () => {
    expect(decideRedirect({ ...base, setupState: "unclaimed", path: "/sign-in" })).toBe("/setup");
    expect(decideRedirect({ ...base, setupState: "no_code", path: "/" })).toBe("/setup");
    expect(decideRedirect({ ...base, setupState: "unclaimed", path: "/setup" })).toBeNull();
  });

  it("never shows /setup once claimed", () => {
    expect(decideRedirect({ ...base, setupState: "claimed", path: "/setup" })).toBe("/sign-in");
  });

  it("sends signed-out people to sign-in with the page they wanted", () => {
    expect(
      decideRedirect({
        ...base,
        signedIn: false,
        setupState: "claimed",
        path: "/settings/workspace/w1/members",
      }),
    ).toBe("/sign-in?next=%2Fsettings%2Fworkspace%2Fw1%2Fmembers");
  });

  it("keeps the query string, so a shared task drawer link survives sign-in (feature 005)", () => {
    const target = decideRedirect({
      ...base,
      signedIn: false,
      setupState: "claimed",
      path: "/workspace/w1/p/ONB/board",
      search: "?task=ONB-4",
    });
    expect(target).toBe("/sign-in?next=%2Fworkspace%2Fw1%2Fp%2FONB%2Fboard%3Ftask%3DONB-4");
    expect(safeNext(new URLSearchParams((target ?? "").split("?")[1]).get("next"))).toBe(
      "/workspace/w1/p/ONB/board?task=ONB-4",
    );
  });

  it("leaves public pages alone", () => {
    for (const path of ["/sign-in", "/reset-password", "/invitation/abc"]) {
      expect(decideRedirect({ ...base, signedIn: false, setupState: "claimed", path })).toBeNull();
    }
  });

  it("forces a password change first", () => {
    expect(
      decideRedirect({ ...base, mustChangePassword: true, setupState: "claimed", path: "/" }),
    ).toBe("/change-password");
    expect(
      decideRedirect({
        ...base,
        mustChangePassword: true,
        setupState: "claimed",
        path: "/change-password",
      }),
    ).toBeNull();
  });
});

describe("safeNext", () => {
  it("accepts same-origin paths only", () => {
    expect(safeNext("/workspace/w1")).toBe("/workspace/w1");
    expect(safeNext("//evil.example")).toBeNull();
    expect(safeNext("https://evil.example")).toBeNull();
    expect(safeNext("/\\evil.example")).toBeNull();
    expect(safeNext(null)).toBeNull();
    expect(safeNext("/\t/evil.com")).toBeNull();
    expect(safeNext("/\n/evil.com")).toBeNull();
    expect(safeNext("/workspace/w1?tab=members#x")).toBe("/workspace/w1?tab=members#x");
  });
});
