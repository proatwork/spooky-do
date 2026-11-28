/** The research R4 rule table, row by row (feature 006 spec FR-001–FR-010). */
import type { NotificationSettingType } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { type FanOutContext, type FanOutEvent, fanOut } from "../../src/notifications/fan-out";

const WS = "ws1";
const TASK = "task1";

function ctx(
  opts: {
    followers?: string[];
    unfollowed?: string[];
    members?: string[];
    disabled?: Record<string, NotificationSettingType[]>;
  } = {},
): FanOutContext {
  const members = new Set(opts.members ?? ["ana", "bo", "cy", "dee", "eve"]);
  return {
    followers: new Map([[TASK, new Set(opts.followers ?? [])]]),
    unfollowed: new Map([[TASK, new Set(opts.unfollowed ?? [])]]),
    disabled: new Map(Object.entries(opts.disabled ?? {}).map(([k, v]) => [k, new Set(v)])),
    canNotify: (u, ws) => ws === WS && members.has(u),
  };
}

function ev(action: string, changes: Record<string, unknown> = {}, actorId = "ana"): FanOutEvent {
  return {
    id: "e1",
    workspaceId: WS,
    subjectType: "task",
    subjectId: TASK,
    action,
    actorId,
    changes,
    at: 1000,
  };
}

const told = (r: ReturnType<typeof fanOut>) =>
  r.deliveries.map((d) => `${d.userId}:${d.reason}`).sort();
const followed = (r: ReturnType<typeof fanOut>) => r.follows.map((f) => f.userId).sort();

describe("fanOut", () => {
  it("task.created: the creator and given assignees follow; assignees are told", () => {
    const r = fanOut(ev("task.created", { assigneeIds: ["bo", "ana"] }), ctx());
    expect(followed(r)).toEqual(["ana", "bo"]);
    expect(told(r)).toEqual(["bo:assigned"]);
  });

  it("task.assignees_changed: added follow and are told; removed are told", () => {
    const r = fanOut(ev("task.assignees_changed", { added: ["bo"], removed: ["cy"] }), ctx());
    expect(followed(r)).toEqual(["bo"]);
    expect(told(r)).toEqual(["bo:assigned", "cy:unassigned"]);
  });

  it("assignments reach people who don't follow, even after unfollowing", () => {
    const r = fanOut(
      ev("task.assignees_changed", { added: ["bo"], removed: [] }),
      ctx({ unfollowed: ["bo"] }),
    );
    expect(told(r)).toEqual(["bo:assigned"]);
    expect(followed(r)).toEqual([]);
  });

  it("comment.created: author and mentioned follow; mentioned get a mention, followers a comment", () => {
    const r = fanOut(
      ev("comment.created", { commentId: "c", mentionIds: ["cy"] }),
      ctx({ followers: ["bo", "cy"] }),
    );
    expect(followed(r)).toEqual(["ana"]);
    expect(told(r)).toEqual(["bo:comment", "cy:mention"]);
  });

  it("comment.edited: only added mentions are told", () => {
    const r = fanOut(
      ev("comment.edited", { commentId: "c", addedMentionIds: ["dee"] }),
      ctx({ followers: ["bo"] }),
    );
    expect(told(r)).toEqual(["dee:mention"]);
    expect(followed(r)).toEqual(["dee"]);
  });

  it("status, priority, due date, archive and restore reach followers", () => {
    const f = ctx({ followers: ["bo"] });
    expect(told(fanOut(ev("task.moved", { columnId: "c2", fromColumnId: "c1" }), f))).toEqual([
      "bo:status",
    ]);
    expect(told(fanOut(ev("task.updated", { priority: "high" }), f))).toEqual(["bo:priority"]);
    expect(told(fanOut(ev("task.updated", { dueDate: null }), f))).toEqual(["bo:due_date"]);
    expect(told(fanOut(ev("task.updated", { priority: "low", dueDate: "2026-12-01" }), f))).toEqual(
      ["bo:due_date", "bo:priority"],
    );
    expect(told(fanOut(ev("task.archived", { archiveRootId: "root" }), f))).toEqual([
      "bo:archived",
    ]);
    expect(told(fanOut(ev("task.restored"), f))).toEqual(["bo:restored"]);
  });

  it("reorders, titles, descriptions, parents, edits, deletions and follows tell nobody", () => {
    const f = ctx({ followers: ["bo"] });
    for (const [action, changes] of [
      ["task.moved", { columnId: "c1", fromColumnId: "c1" }],
      ["task.updated", { title: "New", fromTitle: "Old" }],
      ["task.updated", { descriptionChanged: true }],
      ["task.reparented", { parentId: "p" }],
      ["comment.edited", { commentId: "c", addedMentionIds: [] }],
      ["comment.deleted", { commentId: "c" }],
      ["task.followed", {}],
      ["task.unfollowed", {}],
    ] as const) {
      expect(told(fanOut(ev(action, changes), f)), action).toEqual([]);
    }
  });

  it("never tells the actor, non-members or deactivated people", () => {
    const r = fanOut(
      ev("comment.created", { commentId: "c", mentionIds: ["ana", "zed"] }),
      ctx({ followers: ["ana", "zed", "bo"] }),
    );
    expect(told(r)).toEqual(["bo:comment"]);
    expect(followed(r)).toEqual([]);
  });

  it("a setting turned off drops that update type only", () => {
    const f = ctx({ followers: ["bo"], disabled: { bo: ["status", "archived"] } });
    expect(told(fanOut(ev("task.moved", { columnId: "c2", fromColumnId: "c1" }), f))).toEqual([]);
    expect(told(fanOut(ev("task.restored"), f))).toEqual([]);
    expect(told(fanOut(ev("task.updated", { priority: "high" }), f))).toEqual(["bo:priority"]);
    const g = ctx({ disabled: { bo: ["comment", "status", "priority", "due_date", "archived"] } });
    expect(told(fanOut(ev("task.assignees_changed", { added: ["bo"], removed: [] }), g))).toEqual([
      "bo:assigned",
    ]);
  });

  it("someone told directly isn't also told as a follower (FR-009)", () => {
    const r = fanOut(
      ev("comment.created", { commentId: "c", mentionIds: ["bo"] }),
      ctx({ followers: ["bo"] }),
    );
    expect(told(r)).toEqual(["bo:mention"]);
  });

  it("doesn't re-follow someone who unfollowed, but still tells them of mentions", () => {
    const r = fanOut(
      ev("comment.created", { commentId: "c", mentionIds: ["cy"] }, "bo"),
      ctx({ unfollowed: ["bo", "cy"] }),
    );
    expect(followed(r)).toEqual([]);
    expect(told(r)).toEqual(["cy:mention"]);
  });

  it("project events tell nobody", () => {
    const r = fanOut(
      { ...ev("project.updated", { name: "X" }), subjectType: "project" },
      ctx({ followers: ["bo"] }),
    );
    expect(r).toEqual({ follows: [], deliveries: [] });
  });
});
