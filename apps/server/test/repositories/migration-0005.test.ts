/**
 * Feature 006 migration (data-model.md, research R3): history isn't replayed, creators and
 * assignees of open tasks follow them, and the CHECKs hold. The data statements are re-run here
 * on rows made to look like pre-0005 data, since every test file starts fully migrated.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0005_notifications.sql?raw";
import { call, req } from "../support/fixtures";
import { createProject, createTask, team } from "../support/projects";

/** Everything after the tables: the delivered mark and the follow backfill. */
function dataStatements(): string[] {
  const start = migration.indexOf("-- History before this feature");
  return migration
    .slice(start)
    .split(";")
    .map((s) =>
      s
        .split("\n")
        .filter((l) => !l.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter(Boolean);
}

async function follows(taskId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    "select user_id from task_follow where task_id = ? and state = 'following' order by user_id",
  )
    .bind(taskId)
    .all<{ user_id: string }>();
  return results.map((r) => r.user_id);
}

describe("0005_notifications.sql", () => {
  it("marks history delivered and backfills follows for open tasks only", async () => {
    const t = await team();
    const { project, columns } = await createProject(t);
    const done = columns.find((c) => c.category === "done");
    const open = await createTask(t, project.key, { title: "Open" });
    const finished = await createTask(t, project.key, { title: "Done" });
    const archived = await createTask(t, project.key, { title: "Archived" });
    const ws = t.workspaceId;
    expect(
      (
        await call(
          req(`/api/workspaces/${ws}/tasks/${open.ref}/assignees`, {
            method: "PUT",
            cookie: t.member.cookie,
            body: { userIds: [t.viewer.id] },
          }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          req(`/api/workspaces/${ws}/tasks/${finished.ref}/move`, {
            method: "POST",
            cookie: t.member.cookie,
            body: { columnId: done?.id },
          }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          req(`/api/workspaces/${ws}/tasks/${archived.ref}/archive`, {
            method: "POST",
            cookie: t.member.cookie,
          }),
        )
      ).status,
    ).toBe(200);

    // Make it look like data written before 0005.
    await env.DB.batch([
      env.DB.prepare("update change_event set delivered_at = null"),
      env.DB.prepare("delete from task_follow"),
    ]);
    await env.DB.batch(dataStatements().map((s) => env.DB.prepare(s)));

    const undelivered = await env.DB.prepare(
      "select count(*) as n from change_event where delivered_at is null",
    ).first<{ n: number }>();
    expect(undelivered?.n).toBe(0);
    const mismatched = await env.DB.prepare(
      "select count(*) as n from change_event where delivered_at != created_at",
    ).first<{ n: number }>();
    expect(mismatched?.n).toBe(0);

    expect(await follows(open.id)).toEqual([t.member.id, t.viewer.id].sort());
    expect(await follows(finished.id)).toEqual([]);
    expect(await follows(archived.id)).toEqual([]);
  });

  it("rejects bad kinds, reasons, states and setting types", async () => {
    const bad = [
      "insert into task_follow values ('t', 'u', 'w', 'watching', 0, 0)",
      "insert into notification (id, user_id, workspace_id, task_id, kind, first_event_at, last_event_at, event_count, created_at) values ('n', 'u', 'w', 't', 'loud', 0, 0, 1, 0)",
      "insert into notification (id, user_id, workspace_id, task_id, kind, first_event_at, last_event_at, event_count, created_at) values ('n', 'u', 'w', 't', 'direct', 0, 0, 0, 0)",
      "insert into notification (id, user_id, workspace_id, task_id, kind, first_event_at, last_event_at, event_count, read_at, ever_read, created_at) values ('n', 'u', 'w', 't', 'direct', 0, 0, 1, 5, 0, 0)",
      "insert into notification_event values ('n', 'e', 'title', 0)",
      "insert into notification_setting values ('u', 'mention', 0)",
    ];
    for (const sql of bad) {
      await expect(env.DB.prepare(sql).run(), sql).rejects.toThrow(/CHECK constraint failed/);
    }
  });
});
