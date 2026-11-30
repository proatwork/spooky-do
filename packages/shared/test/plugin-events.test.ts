import { describe, expect, it } from "vitest";
import {
  CATALOG_EVENT_NAMES,
  deriveEvents,
  EVENT_CATALOG,
  pluginEventSchema,
  type RecordedChange,
  toPluginEvent,
} from "../src/plugin-events";
import type { StatusCategory } from "../src/projects";

const base: RecordedChange = {
  id: "ce1",
  action: "",
  changes: {},
  sequence: 7,
  workspaceId: "w1",
  projectId: "p1",
  subjectType: "task",
  subjectId: "t1",
  actorId: "u1",
  via: "app",
  createdAt: 1000,
};
const derive = (
  action: string,
  changes: Record<string, unknown>,
  cat: (columnId: string) => StatusCategory | null = () => null,
) => deriveEvents({ ...base, action, changes }, cat).map((e) => [e.name, e.key, e.data]);

describe("the event catalog (constitution V)", () => {
  it("documents every event of constitution V once, each example valid for its schema", () => {
    expect(new Set(CATALOG_EVENT_NAMES).size).toBe(CATALOG_EVENT_NAMES.length);
    for (const name of [
      "project.created",
      "project.updated",
      "project.archived",
      "project.deleted",
      "task.created",
      "task.updated",
      "task.moved",
      "task.reparented",
      "task.assigned",
      "task.unassigned",
      "task.status_changed",
      "task.priority_changed",
      "task.completed",
      "task.reopened",
      "task.deleted",
      "comment.created",
      "comment.updated",
      "comment.deleted",
      "attachment.added",
      "attachment.removed",
      "label.attached",
      "label.detached",
      "member.joined",
      "member.removed",
      "workflow.updated",
      "project.workflow_changed",
      "time_entry.created",
    ]) {
      expect(CATALOG_EVENT_NAMES, name).toContain(name);
    }
    for (const entry of EVENT_CATALOG) {
      expect(entry.data.safeParse(entry.example).success, entry.name).toBe(true);
      expect(entry.scopes.length, entry.name).toBeGreaterThan(0);
    }
  });
});

describe("deriveEvents (research R7)", () => {
  it("raises a move, a status change and a completion when a task enters done", () => {
    expect(
      derive("task.moved", {
        columnId: "c3",
        fromColumnId: "c1",
        category: "done",
        fromCategory: "todo",
      }).map(([n, k]) => [n, k]),
    ).toEqual([
      ["task.moved", "ce1:task.moved"],
      ["task.status_changed", "ce1:task.status_changed"],
      ["task.completed", "ce1:task.completed"],
    ]);
  });

  it("carries the old and new column and category on a status change (012 R13)", () => {
    const status = derive("task.moved", {
      columnId: "c3",
      fromColumnId: "c1",
      category: "done",
      fromCategory: "todo",
    }).find(([n]) => n === "task.status_changed");
    expect(status?.[2]).toEqual({
      taskId: "t1",
      columnId: "c3",
      fromColumnId: "c1",
      fromCategory: "todo",
      category: "done",
    });
  });

  it("carries the parent and depth of a new task, null depth before 012 (R13)", () => {
    expect(derive("task.created", { columnId: "c1", parentId: "t0", depth: 2 })[0]?.[2]).toEqual({
      taskId: "t1",
      columnId: "c1",
      parentId: "t0",
      depth: 2,
    });
    expect(derive("task.created", { columnId: "c1", parentId: null })[0]?.[2]).toMatchObject({
      depth: null,
    });
  });

  it("raises a reopening on leaving done, and nothing more for a reorder", () => {
    expect(
      derive("task.moved", {
        columnId: "c1",
        fromColumnId: "c3",
        category: "todo",
        fromCategory: "cancelled",
      }).map(([n]) => n),
    ).toEqual(["task.moved", "task.status_changed", "task.reopened"]);
    expect(derive("task.moved", { columnId: "c1", fromColumnId: "c1" }).map(([n]) => n)).toEqual([
      "task.moved",
    ]);
  });

  it("reads columns' categories for moves recorded before 011", () => {
    const cat = (c: string): StatusCategory => (c === "c3" ? "done" : "todo");
    expect(
      derive("task.moved", { columnId: "c3", fromColumnId: "c1" }, cat).map(([n]) => n),
    ).toEqual(["task.moved", "task.status_changed", "task.completed"]);
  });

  it("raises one assignment event per person, with a key per person", () => {
    expect(
      derive("task.assignees_changed", { added: ["u2", "u3"], removed: ["u4"] }).map(([n, k]) => [
        n,
        k,
      ]),
    ).toEqual([
      ["task.assigned", "ce1:task.assigned:u2"],
      ["task.assigned", "ce1:task.assigned:u3"],
      ["task.unassigned", "ce1:task.unassigned:u4"],
    ]);
  });

  it("maps updates, priority, comments, labels and projects; ignores the rest", () => {
    expect(
      derive("task.updated", {
        title: "New",
        fromTitle: "Old",
        priority: "high",
        fromPriority: "low",
      }),
    ).toEqual([
      ["task.updated", "ce1:task.updated", { taskId: "t1", changed: ["title", "priority"] }],
      [
        "task.priority_changed",
        "ce1:task.priority_changed",
        { taskId: "t1", priority: "high", fromPriority: "low" },
      ],
    ]);
    // Recorded before 012: no old priority.
    expect(derive("task.updated", { priority: "high" })[1]?.[2]).toEqual({
      taskId: "t1",
      priority: "high",
      fromPriority: null,
    });
    expect(derive("comment.edited", { commentId: "m1" }).map(([n]) => n)).toEqual([
      "comment.updated",
    ]);
    expect(derive("label.detached", { labelId: "l1" }).map(([n]) => n)).toEqual(["label.detached"]);
    expect(derive("task.followed", {})).toEqual([]);
    expect(derive("task.archived", {})).toEqual([]);
  });

  it("builds the envelope the reference documents", () => {
    const change = {
      ...base,
      action: "comment.created",
      changes: { commentId: "m1" },
      subjectRef: "ONB-12",
    };
    const [derived] = deriveEvents(change);
    const event = toPluginEvent(change, derived as never);
    expect(pluginEventSchema.parse(event)).toMatchObject({
      id: "ce1:comment.created",
      name: "comment.created",
      sequence: 7,
      subject: { type: "task", id: "t1", ref: "ONB-12" },
      actor: { userId: "u1", via: "app" },
      data: { taskId: "t1", commentId: "m1" },
    });
  });
});
