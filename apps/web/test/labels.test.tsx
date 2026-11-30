/**
 * Feature 009 User Story 1: labels on tasks (FR-002, FR-004, FR-008; contracts/ui-contract.md
 * "Labels on tasks"). The picker filters, toggles and creates; chips show on the task, its card
 * and its list row; viewers only see them; the server's limit message is shown.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callsTo, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers, task } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const TASK = "/api/workspaces/eng/tasks/ONB-1";
const LABELS = [
  { id: "l1", name: "Bug", color: "rose", taskCount: 1 },
  { id: "l2", name: "Design", color: "teal", taskCount: 0 },
];

function open(t = task({ number: 1, title: "Login", labelIds: ["l1"] }), role = "member") {
  let current = t;
  const calls = mockFetch(
    projectHandlers([t], {
      role,
      extra: {
        [`GET ${TASK}`]: () => json({ task: current, projectArchived: false }),
        "GET /api/workspaces/eng/labels": () => json({ labels: LABELS }),
        "GET /api/workspaces/eng/projects/ONB/tasks": () => json({ items: [t], nextCursor: null }),
        [`PUT ${TASK}/labels/l2`]: () => {
          current = { ...current, labelIds: [...current.labelIds, "l2"] };
          return json({ task: current });
        },
        [`DELETE ${TASK}/labels/l1`]: () => {
          current = { ...current, labelIds: current.labelIds.filter((id) => id !== "l1") };
          return json({ task: current });
        },
        "POST /api/workspaces/eng/labels": (body) =>
          json(
            { label: { id: "l3", name: (body as { name: string }).name, color: "neutral" } },
            201,
          ),
        [`PUT ${TASK}/labels/l3`]: () => {
          current = { ...current, labelIds: [...current.labelIds, "l3"] };
          return json({ task: current });
        },
      },
    }),
  );
  renderApp("/workspace/eng/t/ONB-1");
  return { calls, panel: () => screen.findByRole("region", { name: "Properties" }) };
}

describe("labels on a task", () => {
  it("shows the task's labels by name and adds one from the picker", async () => {
    const { calls, panel } = open();
    const box = await panel();
    expect(await within(box).findByText("Bug")).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Add label" }));
    const input = await screen.findByRole("combobox", { name: "Find or create a label" });
    fireEvent.change(input, { target: { value: "des" } });
    fireEvent.click(await screen.findByRole("option", { name: "Design" }));
    await waitFor(() => expect(callsTo(calls, "PUT", `${TASK}/labels/l2`)).toHaveLength(1));
    expect(await within(box).findByText("Design")).toBeTruthy();
  });

  it("offers to create a label no one has, and adds it", async () => {
    const { calls, panel } = open();
    const box = await panel();
    fireEvent.click(await within(box).findByRole("button", { name: "Add label" }));
    const input = await screen.findByRole("combobox", { name: "Find or create a label" });
    fireEvent.change(input, { target: { value: "Vendor" } });
    fireEvent.click(await screen.findByRole("option", { name: "Create label Vendor" }));
    await waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/eng/labels")[0]?.body).toEqual({
        name: "Vendor",
      }),
    );
    await waitFor(() => expect(callsTo(calls, "PUT", `${TASK}/labels/l3`)).toHaveLength(1));
  });

  it("doesn't offer to create a name that exists in another letter case", async () => {
    const { panel } = open();
    const box = await panel();
    fireEvent.click(await within(box).findByRole("button", { name: "Add label" }));
    const input = await screen.findByRole("combobox", { name: "Find or create a label" });
    fireEvent.change(input, { target: { value: "BUG" } });
    expect(await screen.findByRole("option", { name: "Bug" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Create label/ })).toBeNull();
  });

  it("removes a label with its chip's button", async () => {
    const { calls, panel } = open();
    const box = await panel();
    fireEvent.click(await within(box).findByRole("button", { name: "Remove label Bug" }));
    await waitFor(() => expect(callsTo(calls, "DELETE", `${TASK}/labels/l1`)).toHaveLength(1));
    await waitFor(() => expect(within(box).queryByText("Bug")).toBeNull());
  });

  it("shows the server's reason and puts the label back when adding fails", async () => {
    const t = task({ number: 1, title: "Login", labelIds: [] });
    mockFetch(
      projectHandlers([t], {
        extra: {
          [`GET ${TASK}`]: () => json({ task: t, projectArchived: false }),
          "GET /api/workspaces/eng/labels": () => json({ labels: LABELS }),
          [`PUT ${TASK}/labels/l1`]: () =>
            json({ code: "TASK_LABEL_LIMIT", message: "A task can have up to 20 labels." }, 409),
        },
      }),
    );
    renderApp("/workspace/eng/t/ONB-1");
    const box = await screen.findByRole("region", { name: "Properties" });
    fireEvent.click(await within(box).findByRole("button", { name: "Add label" }));
    fireEvent.click(await screen.findByRole("option", { name: "Bug" }));
    expect(await screen.findByText("A task can have up to 20 labels.")).toBeTruthy();
    await waitFor(() =>
      expect(within(box).queryByRole("button", { name: /Remove label/ })).toBeNull(),
    );
  });

  it("lets viewers see labels but not change them", async () => {
    const { panel } = open(undefined, "viewer");
    const box = await panel();
    expect(await within(box).findByText("Bug")).toBeTruthy();
    expect(within(box).queryByRole("button", { name: "Add label" })).toBeNull();
    expect(within(box).queryByRole("button", { name: "Remove label Bug" })).toBeNull();
  });
});

describe("labels on cards and rows", () => {
  it("shows up to three chips on a card, then how many more with their names", async () => {
    const many = [
      ...LABELS,
      { id: "l3", name: "Mobile", color: "neutral", taskCount: 1 },
      { id: "l4", name: "Security", color: "violet", taskCount: 1 },
    ];
    const t = task({ number: 1, title: "Login", labelIds: ["l4", "l1", "l2", "l3"] });
    mockFetch(
      projectHandlers([t], {
        extra: { "GET /api/workspaces/eng/labels": () => json({ labels: many }) },
      }),
    );
    renderApp("/workspace/eng/p/ONB/board");
    const list = await screen.findByRole("list", { name: "Labels" });
    // By name: Bug, Design, Mobile, then "+1" for Security.
    await waitFor(() =>
      expect(
        within(list)
          .getAllByRole("listitem")
          .map((li) => li.textContent),
      ).toEqual(["Bug", "Design", "Mobile", "+1"]),
    );
    expect(within(list).getByRole("img", { name: "1 more label: Security" })).toBeTruthy();
  });
});
