import { describe, expect, it } from "vitest";
import { landingWorkspaceId } from "../src/lib/landing";

const eng = { id: "eng", archived: false };
const hr = { id: "hr", archived: false };
const old = { id: "old", archived: true };

describe("landingWorkspaceId", () => {
  it("opens the last-used workspace", () => {
    expect(landingWorkspaceId([eng, hr], "hr")).toBe("hr");
  });

  it("opens the last-used workspace even when it is archived", () => {
    expect(landingWorkspaceId([eng, old], "old")).toBe("old");
  });

  it("opens the only workspace when none was used yet", () => {
    expect(landingWorkspaceId([eng], null)).toBe("eng");
    expect(landingWorkspaceId([eng], undefined)).toBe("eng");
  });

  it("falls back to the first active workspace when the last-used one is gone", () => {
    expect(landingWorkspaceId([eng, hr], "removed")).toBe("eng");
  });

  it("skips archived workspaces when nothing was remembered", () => {
    expect(landingWorkspaceId([old, hr], null)).toBe("hr");
  });

  it("gives the empty state without an active workspace", () => {
    expect(landingWorkspaceId([], null)).toBeNull();
    expect(landingWorkspaceId([old], null)).toBeNull();
  });
});
