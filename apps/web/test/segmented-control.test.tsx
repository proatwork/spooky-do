/** Feature 016 research R7: the compact segmented control keeps its accessible names. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SegmentedControl } from "../src/components/ui/segmented-control";

const OPTIONS = [
  { value: "light", label: "Light", visual: <svg /> },
  { value: "dark", label: "Dark", visual: <svg /> },
] as const;

describe("SegmentedControl compact", () => {
  it("hides the texts visually but keeps them as names and tooltips", () => {
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        compact
        label="Theme"
        value="light"
        onValueChange={onValueChange}
        options={OPTIONS}
      />,
    );
    const group = screen.getByRole("radiogroup", { name: "Theme" });
    expect(screen.getByText("Theme").className).toContain("sr-only");
    const dark = screen.getByRole("radio", { name: "Dark" });
    expect(dark.getAttribute("title")).toBe("Dark");
    expect(screen.getByText("Dark").className).toContain("sr-only");
    expect(screen.getByRole("radio", { name: "Light" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(dark);
    expect(onValueChange).toHaveBeenCalledWith("dark");
    expect(group).toBeTruthy();
  });

  it("shows the label and texts when not compact", () => {
    render(
      <SegmentedControl label="Theme" value="light" onValueChange={() => {}} options={OPTIONS} />,
    );
    expect(screen.getByText("Theme").className).not.toContain("sr-only");
    expect(screen.getByRole("radio", { name: "Dark" }).getAttribute("title")).toBeNull();
  });
});
