import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { initials, UserAvatar } from "../src/components/UserAvatar";

describe("UserAvatar", () => {
  it("derives initials from first and last name", () => {
    expect(initials("Ana Maria Pop")).toBe("AP");
    expect(initials("ana")).toBe("A");
    expect(initials("  ")).toBe("?");
  });

  it("shows initials when there is no image", () => {
    render(<UserAvatar name="Bo Li" image={null} />);
    expect(screen.getByText("BL")).toBeTruthy();
  });
});
