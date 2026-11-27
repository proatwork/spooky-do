import { describe, expect, it } from "vitest";
import { firstOpenStep, nextStep } from "../src/lib/onboarding";

describe("firstOpenStep", () => {
  it("starts at the first step not done", () => {
    expect(
      firstOpenStep([
        { id: "workspace", done: false },
        { id: "invite", done: false },
      ]),
    ).toBe("workspace");
    expect(
      firstOpenStep([
        { id: "workspace", done: true },
        { id: "invite", done: false },
      ]),
    ).toBe("invite");
  });

  it("follows onboarding order, not the response order", () => {
    expect(
      firstOpenStep([
        { id: "invite", done: true },
        { id: "workspace", done: false },
      ]),
    ).toBe("workspace");
  });

  it("is done when every step is", () => {
    expect(
      firstOpenStep([
        { id: "workspace", done: true },
        { id: "invite", done: true },
      ]),
    ).toBe("done");
  });
});

describe("nextStep", () => {
  it("walks workspace, invite, done and stays on done", () => {
    expect(nextStep("workspace")).toBe("invite");
    expect(nextStep("invite")).toBe("done");
    expect(nextStep("done")).toBe("done");
  });
});
