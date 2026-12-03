/** Feature 016 FR-011, data-model.md "Browser state": the remembered collapsed groups. */
import "../src/i18n";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  NavGroup,
  rememberedGroups,
  SIDEBAR_GROUPS_KEY,
  useCollapsedGroups,
} from "../src/components/shell/NavGroup";

const ALL_OPEN = { projects: false, account: false, workspace: false, deployment: false };

beforeEach(() => localStorage.clear());

describe("rememberedGroups", () => {
  it("opens every group when nothing is stored", () => {
    expect(rememberedGroups()).toEqual(ALL_OPEN);
  });

  it("opens every group when the stored value is unreadable", () => {
    localStorage.setItem(SIDEBAR_GROUPS_KEY, "{not json");
    expect(rememberedGroups()).toEqual(ALL_OPEN);
    localStorage.setItem(SIDEBAR_GROUPS_KEY, "null");
    expect(rememberedGroups()).toEqual(ALL_OPEN);
  });

  it("keeps a value from before feature 016 and ignores its Overview field", () => {
    localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify({ overview: true, projects: true }));
    expect(rememberedGroups()).toEqual({ ...ALL_OPEN, projects: true });
  });
});

function Groups() {
  const { collapsed, toggle } = useCollapsedGroups();
  return (
    <NavGroup
      title="Workspace · Marketing"
      collapsed={collapsed.workspace}
      onToggle={() => toggle("workspace")}
    >
      <a href="/x">Labels</a>
    </NavGroup>
  );
}

describe("NavGroup", () => {
  it("collapses, says so, and remembers it for the next visit", () => {
    const { unmount } = render(<Groups />);
    const toggle = screen.getByRole("button", { name: "Collapse Workspace · Marketing" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(
      screen
        .getByRole("button", { name: "Expand Workspace · Marketing" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    expect(screen.queryByRole("link", { name: "Labels" })).toBeNull();
    expect(JSON.parse(localStorage.getItem(SIDEBAR_GROUPS_KEY) ?? "{}")).toEqual({
      ...ALL_OPEN,
      workspace: true,
    });
    unmount();
    render(<Groups />);
    expect(screen.getByRole("button", { name: "Expand Workspace · Marketing" })).toBeTruthy();
  });
});
