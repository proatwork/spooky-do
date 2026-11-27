/** Feature 003 data-model.md `change_event`: the outbox row written with every change. */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { changeEventInsert } from "../../src/repositories/change-events";
import { getDb } from "../../src/repositories/db";
import { createUser, createWorkspace } from "../support/fixtures";

async function setup() {
  const db = getDb(env.DB);
  const w = await createWorkspace();
  const u = await createUser();
  const input = (subjectId: string) => ({
    workspaceId: w.id,
    projectId: null,
    subject: { type: "task" as const, id: subjectId },
    action: "task.updated" as const,
    actorId: u.id,
    via: "app" as const,
    changes: { title: "New" },
    at: 1_000,
  });
  return { db, w, u, input };
}

describe("change events", () => {
  it("numbers events per subject, starting at 1", async () => {
    const { db, input } = await setup();
    await db.batch([changeEventInsert(db, input("t1")), changeEventInsert(db, input("t1"))]);
    await db.batch([changeEventInsert(db, input("t2"))]);
    const rows = await db.k
      .selectFrom("change_event")
      .select(["subject_id", "sequence", "action", "via", "changes", "delivered_at"])
      .where("subject_id", "in", ["t1", "t2"])
      .orderBy("subject_id")
      .orderBy("sequence")
      .execute();
    expect(rows.map((r) => [r.subject_id, r.sequence])).toEqual([
      ["t1", 1],
      ["t1", 2],
      ["t2", 1],
    ]);
    expect(JSON.parse(rows[0]?.changes as string)).toEqual({ title: "New" });
    expect(rows[0]?.delivered_at).toBeNull();
  });

  it("writes nothing when its guard doesn't hold", async () => {
    const { db, input } = await setup();
    const { sql } = await import("kysely");
    await db.batch([changeEventInsert(db, input("t4"), sql`0`)]);
    const rows = await db.k
      .selectFrom("change_event")
      .select("id")
      .where("subject_id", "=", "t4")
      .execute();
    expect(rows).toEqual([]);
  });

  it("refuses an unknown action before anything is written", async () => {
    const { db, input } = await setup();
    expect(() =>
      changeEventInsert(db, { ...input("t3"), action: "task.exploded" as never }),
    ).toThrow(/Unknown change action/);
  });
});
