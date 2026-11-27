/** Feature 002 FR-011, FR-028: the shared button's variants and its working state. */
import "../src/i18n";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "../src/components/ui/button";

describe("Button", () => {
  it("is a plain button by default, never an accidental submit", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" }).getAttribute("type")).toBe("button");
  });

  it.each([
    ["primary", "bg-accent"],
    ["secondary", "border-line-strong"],
    ["danger", "bg-danger"],
    ["ghost", "hover:not-disabled:bg-hover"],
  ] as const)("styles the %s variant with tokens", (variant, token) => {
    render(<Button variant={variant}>Go</Button>);
    expect(screen.getByRole("button", { name: "Go" }).className).toContain(token);
  });

  it("meets the 24 px minimum target in both sizes", () => {
    render(
      <>
        <Button>Medium</Button>
        <Button size="sm">Small</Button>
      </>,
    );
    // min-h-9 is 36 px and min-h-7 is 28 px.
    expect(screen.getByRole("button", { name: "Medium" }).className).toContain("min-h-9");
    expect(screen.getByRole("button", { name: "Small" }).className).toContain("min-h-7");
  });

  it("while pending, keeps its name and focus, announces busy and refuses presses", () => {
    const onClick = vi.fn();
    render(
      <Button pending onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    button.focus();
    expect(document.activeElement).toBe(button);

    fireEvent.click(button);
    fireEvent.click(button);

    expect(onClick).not.toHaveBeenCalled();
  });

  it("doesn't submit its form a second time while pending", () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" pending>
          Send
        </Button>
      </form>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("presses normally once the server has answered", () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <Button pending onClick={onClick}>
        Save
      </Button>,
    );
    rerender(<Button onClick={onClick}>Save</Button>);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("aria-busy")).toBe(false);
  });

  it("can be disabled", () => {
    render(<Button disabled>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
  });
});
