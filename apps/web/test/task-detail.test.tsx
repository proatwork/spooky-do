/** Feature 003 User Story 2: a task edited in place (FR-008–FR-010, FR-012). */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderMarkdown } from "../src/components/ui/inline-markdown";
import { todayIso } from "../src/lib/due-date";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
});

function open(t: ReturnType<typeof task>, extra = {}, role = "member") {
  const calls = mockFetch(
    projectHandlers([t], {
      role,
      extra: {
        "GET /api/workspaces/eng/tasks/ONB-1": () => json({ task: t, projectArchived: false }),
        ...extra,
      },
    }),
  );
  renderApp("/workspace/eng/t/ONB-1");
  return calls;
}

describe("task detail", () => {
  it("shows every field, with the title as the h1 and a breadcrumb back to the project", async () => {
    open(
      task({ number: 1, title: "Prepare laptop", description: "**Order** it", priority: "high" }),
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Prepare laptop" })).toBeTruthy();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByRole("link", { name: "Onboarding" })).toBeTruthy();
    expect(screen.getByText("Order").tagName).toBe("STRONG");
    const properties = screen.getByRole("region", { name: "Properties" });
    expect(within(properties).getByRole("button", { name: "Priority: High" })).toBeTruthy();
    expect(within(properties).getByRole("button", { name: "Status: To Do" })).toBeTruthy();
  });

  it("edits the title in place and saves it without a Save button", async () => {
    const calls = open(task({ number: 1, title: "Prepare laptop" }), {
      "PATCH /api/workspaces/eng/tasks/ONB-1": (body: unknown) =>
        json({ task: task({ number: 1, ...(body as object) }) }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Edit Title" }));
    const input = screen.getByRole("textbox", { name: "Title" });
    fireEvent.change(input, { target: { value: "Prepare the laptop" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(
      await screen.findByRole("heading", { level: 1, name: "Prepare the laptop" }),
    ).toBeTruthy();
    expect(callsTo(calls, "PATCH", "/api/workspaces/eng/tasks/ONB-1")[0]?.body).toEqual({
      title: "Prepare the laptop",
    });
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("puts the old value back and says so when a save fails", async () => {
    open(task({ number: 1, title: "Prepare laptop" }), {
      "PATCH /api/workspaces/eng/tasks/ONB-1": () =>
        json({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, 500),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Edit Title" }));
    const input = screen.getByRole("textbox", { name: "Title" });
    fireEvent.change(input, { target: { value: "Something else" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText("Something went wrong on our side.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Prepare laptop" })).toBeTruthy();
  });

  it("changes the priority and reverts it if the save fails", async () => {
    const calls = open(task({ number: 1 }), {
      "PATCH /api/workspaces/eng/tasks/ONB-1": () =>
        json({ code: "INTERNAL_ERROR", message: "Something went wrong on our side." }, 500),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Priority: No priority" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Urgent" }));
    expect(await screen.findByText("Something went wrong on our side.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Priority: No priority" })).toBeTruthy();
    expect(callsTo(calls, "PATCH", "/api/workspaces/eng/tasks/ONB-1")[0]?.body).toEqual({
      priority: "urgent",
    });
  });

  it("marks an overdue date with the word Overdue", async () => {
    open(task({ number: 1, dueDate: "2000-01-01" }));
    expect(await screen.findAllByText("Overdue")).not.toHaveLength(0);
    expect(todayIso() > "2000-01-01").toBe(true);
  });

  it("shows Viewers the task without editing controls", async () => {
    open(task({ number: 1, title: "Prepare laptop" }), {}, "viewer");
    expect(await screen.findByRole("heading", { level: 1, name: "Prepare laptop" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit Title" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Priority:/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
    expect(
      within(screen.getByRole("region", { name: "Properties" })).getByText("No priority"),
    ).toBeTruthy();
    expect(
      screen.getByText("You're a Viewer here, so you can see tasks but not change them."),
    ).toBeTruthy();
  });
});

describe("Markdown descriptions (research R12)", () => {
  it("renders formatting but never raw HTML or script links", () => {
    const html = renderMarkdown(
      '# Title\n<script>alert(1)</script><img src=x onerror="alert(1)">\n[click](javascript:alert(1)) [ok](https://example.com)',
    );
    expect(html).toContain("<h1>Title</h1>");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
});
