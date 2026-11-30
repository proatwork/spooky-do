/** Feature 009 research R2: a column header shows its preset icon and colour beside its name. */
import "../src/i18n";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ColumnHeader } from "../src/components/tasks/ColumnHeader";

describe("ColumnHeader", () => {
  it("shows the column's colour as a preset tint, with its name always beside it", () => {
    const { container } = render(
      <ColumnHeader
        column={{ id: "c1", name: "Review", category: "in_progress", color: "teal", icon: "eye" }}
        nameId="col-c1"
        count={3}
      />,
    );
    expect(screen.getByRole("heading", { name: /Review/ })).toBeTruthy();
    const tint = container.querySelector("[data-accent]");
    expect(tint?.getAttribute("data-accent")).toBe("teal");
    // The icon is decorative; the name carries the meaning.
    expect(tint?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps neutral columns on the page's own colours", () => {
    const { container } = render(
      <ColumnHeader
        column={{
          id: "c2",
          name: "Done",
          category: "done",
          color: "neutral",
          icon: "circle-check",
        }}
        nameId="col-c2"
        count={undefined}
      />,
    );
    expect(container.querySelector("[data-accent]")).toBeNull();
    expect(container.querySelector("svg")).toBeTruthy();
  });
});
