import { describe, expect, it } from "vitest";
import { ACCOUNT_SETTINGS_PATH, deploymentSettingsPath, workspaceSettingsPath } from "../src";

describe("app paths (feature 016)", () => {
  it("puts the account page under Settings", () => {
    expect(ACCOUNT_SETTINGS_PATH).toBe("/settings/account");
  });

  it("builds a workspace settings page and encodes the id", () => {
    expect(workspaceSettingsPath("ws_1", "plugins")).toBe("/settings/workspace/ws_1/plugins");
    expect(workspaceSettingsPath("a/b c", "members")).toBe("/settings/workspace/a%2Fb%20c/members");
  });

  it("builds a deployment settings page", () => {
    expect(deploymentSettingsPath("backups")).toBe("/settings/deployment/backups");
    expect(deploymentSettingsPath("sign-in")).toBe("/settings/deployment/sign-in");
  });
});
