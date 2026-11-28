/** Burst merging (feature 006 research R5, spec FR-012). */
import { MERGE_MAX_MS, MERGE_QUIET_MS, type NotificationReason } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import type { Delivery } from "../../src/notifications/fan-out";
import { planMerge } from "../../src/notifications/merge";

let seq = 0;
const ids = () => `n${++seq}`;
const d = (
  at: number,
  reason: NotificationReason = "status",
  userId = "bo",
  taskId = "t1",
): Delivery => ({
  userId,
  taskId,
  workspaceId: "ws",
  eventId: `e${at}-${reason}`,
  reason,
  at,
});

describe("planMerge", () => {
  it("merges changes within 5 quiet minutes into one notification", () => {
    const p = planMerge([d(0), d(60_000, "priority"), d(120_000, "due_date")], [], ids);
    expect(p.created).toHaveLength(1);
    expect(p.created[0]).toMatchObject({ eventCount: 3, firstEventAt: 0, lastEventAt: 120_000 });
    expect(new Set(p.events.map((e) => e.targetId)).size).toBe(1);
  });

  it("starts a new one after 5 quiet minutes", () => {
    const p = planMerge([d(0), d(MERGE_QUIET_MS)], [], ids);
    expect(p.created).toHaveLength(2);
  });

  it("stops growing an hour after the first event", () => {
    const steps = Array.from({ length: 16 }, (_, i) => d(i * 4 * 60_000));
    const p = planMerge(steps, [], ids);
    expect(p.created).toHaveLength(2);
    expect(p.created[0]?.lastEventAt).toBeLessThan(MERGE_MAX_MS);
  });

  it("keeps direct and update kinds apart, and people and tasks apart", () => {
    const p = planMerge(
      [
        d(0, "status"),
        d(1, "mention"),
        d(2, "assigned"),
        d(3, "status", "cy"),
        d(4, "status", "bo", "t2"),
      ],
      [],
      ids,
    );
    expect(
      p.created.map((c) => `${c.userId}/${c.taskId}/${c.kind}/${c.eventCount}`).sort(),
    ).toEqual(["bo/t1/direct/2", "bo/t1/update/1", "bo/t2/update/1", "cy/t1/update/1"]);
  });

  it("extends an open notification, with a fallback in case it's read meanwhile", () => {
    const open = [
      {
        id: "old",
        userId: "bo",
        taskId: "t1",
        kind: "update" as const,
        firstEventAt: 0,
        lastEventAt: 60_000,
      },
    ];
    const p = planMerge([d(120_000), d(180_000)], open, ids);
    expect(p.created).toEqual([]);
    expect(p.extended).toHaveLength(1);
    expect(p.extended[0]).toMatchObject({
      id: "old",
      addCount: 2,
      firstAddedAt: 120_000,
      lastEventAt: 180_000,
    });
    expect(
      p.events.every((e) => e.targetId === "old" && e.fallbackId === p.extended[0]?.fallbackId),
    ).toBe(true);
  });

  it("doesn't extend an open notification past its window", () => {
    const open = [
      {
        id: "old",
        userId: "bo",
        taskId: "t1",
        kind: "update" as const,
        firstEventAt: 0,
        lastEventAt: 0,
      },
    ];
    const p = planMerge([d(MERGE_QUIET_MS + 1)], open, ids);
    expect(p.extended).toEqual([]);
    expect(p.created).toHaveLength(1);
  });
});
