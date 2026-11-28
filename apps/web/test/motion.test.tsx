/**
 * Feature 005 FR-020 and US5 AC3: drawers and dialogs appear without sliding or fading when the
 * device asks for reduced motion, through their own `motion-reduce:` classes and styles.css's
 * global rule.
 */
import "../src/i18n";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AlertDialog, Dialog } from "../src/components/ui/dialog";
import { SidePanel } from "../src/components/ui/drawer";

const css = readFileSync(resolve(import.meta.dirname, "../src/styles.css"), "utf8");

/** Every element inside `root` that animates has a reduced-motion opt-out. */
function animatedWithoutOptOut(root: HTMLElement): string[] {
  return [root, ...root.querySelectorAll<HTMLElement>("*")]
    .filter((el) => /\btransition-(opacity|transform)\b/.test(el.className))
    .filter((el) => !el.className.includes("motion-reduce:transition-none"))
    .map((el) => el.className);
}

describe("reduced motion", () => {
  it("turns off every transition when the device asks for less", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*transition-duration: 0s !important/,
    );
  });

  it("stops the task drawer's slide and fade", async () => {
    render(
      <SidePanel open onOpenChange={() => {}} title="Prepare laptop">
        <p>Body</p>
      </SidePanel>,
    );
    const panel = await screen.findByRole("dialog", { name: "Prepare laptop" });
    expect(panel.className).toContain("transition-transform");
    expect(animatedWithoutOptOut(document.body)).toEqual([]);
  });

  it("stops the dialog's fade", async () => {
    render(
      <Dialog open onOpenChange={() => {}} title="ONB › New task">
        <p>Body</p>
      </Dialog>,
    );
    await screen.findByRole("dialog", { name: "ONB › New task" });
    expect(document.body.querySelectorAll("[class*='transition-opacity']").length).toBeGreaterThan(
      0,
    );
    expect(animatedWithoutOptOut(document.body)).toEqual([]);
  });

  it("stops the alert dialog's fade", async () => {
    render(
      <AlertDialog
        open
        message="Discard this task? What you've typed will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    await screen.findByRole("alertdialog");
    expect(document.body.querySelectorAll("[class*='transition-opacity']").length).toBeGreaterThan(
      0,
    );
    expect(animatedWithoutOptOut(document.body)).toEqual([]);
  });
});
