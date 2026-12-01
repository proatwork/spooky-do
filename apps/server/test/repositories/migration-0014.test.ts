/**
 * Feature 008 migration (data-model.md):
 * - the `attachment` checks: a file has a key and a size and no address, a Dropbox link is the
 *   reverse and is always ready, and removal records who;
 * - only the six reactions;
 * - the deployment limits with their defaults and the 100 MB cap;
 * - `comment` gains its columns without breaking 0008's search triggers;
 * - `notification_event` is rebuilt with every row.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import migration from "../../migrations/0014_attachments.sql?raw";
import { newId } from "../../src/lib/ids";
import { call, json, req } from "../support/fixtures";
import { createProject, createTask, team } from "../support/projects";

function statements(sql: string): string[] {
  return sql
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

const section = (from: string, to?: string) =>
  statements(migration.slice(migration.indexOf(from), to ? migration.indexOf(to) : undefined));

async function setting() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Migration task" });
  const row = await env.DB.prepare("select project_id from task where id = ?")
    .bind(task.id)
    .first<{ project_id: string }>();
  return { t, task, projectId: row?.project_id as string };
}

describe("0014_attachments.sql", () => {
  it("keeps files and Dropbox links apart, and records who removed a file", async () => {
    const { t, task, projectId } = await setting();
    const insert = (fields: Record<string, unknown>) => {
      const row = {
        id: newId(),
        workspace_id: t.workspaceId,
        project_id: projectId,
        task_id: task.id,
        kind: "file",
        status: "ready",
        name: "a.pdf",
        size: 10,
        object_key: "att/x",
        url: null,
        created_by: t.member.id,
        created_at: 0,
        ...fields,
      };
      const cols = Object.keys(row);
      return env.DB.prepare(
        `insert into attachment (${cols.join(", ")}) values (${cols.map(() => "?").join(", ")})`,
      )
        .bind(...Object.values(row))
        .run();
    };
    await insert({});
    await insert({ kind: "dropbox", size: null, object_key: null, url: "https://dropbox.com/s/x" });
    await expect(insert({ object_key: null })).rejects.toThrow(/CHECK constraint failed/);
    await expect(insert({ url: "https://dropbox.com/s/x" })).rejects.toThrow(/CHECK/);
    await expect(
      insert({ kind: "dropbox", size: null, object_key: null, url: "x", status: "pending" }),
    ).rejects.toThrow(/CHECK/);
    await expect(
      insert({ kind: "dropbox", size: null, object_key: null, url: null }),
    ).rejects.toThrow(/CHECK/);
    await expect(insert({ preview_type: "image/svg+xml" })).rejects.toThrow(/CHECK/);
    await expect(insert({ name: "" })).rejects.toThrow(/CHECK/);
    await expect(insert({ name: "a".repeat(256) })).rejects.toThrow(/CHECK/);
    await expect(insert({ status: "uploaded" })).rejects.toThrow(/CHECK/);
    await expect(insert({ removed_at: 1 })).rejects.toThrow(/CHECK/);
    await insert({ removed_at: 1, removed_by: t.member.id });
  });

  it("accepts only the six reactions", async () => {
    const { t, task } = await setting();
    const posted = await json<{ comment: { id: string } }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { body: "React to me" },
        }),
      ),
    );
    const react = (emoji: string) =>
      env.DB.prepare(
        "insert into comment_reaction (comment_id, user_id, emoji, workspace_id, created_at) values (?, ?, ?, ?, 0)",
      )
        .bind(posted.comment.id, t.member.id, emoji, t.workspaceId)
        .run();
    for (const emoji of ["👍", "👎", "😄", "🎉", "❤️", "👀"]) await react(emoji);
    await expect(react("👍")).rejects.toThrow(/UNIQUE|PRIMARY KEY/);
    await expect(react("🔥")).rejects.toThrow(/CHECK constraint failed/);
  });

  it("gives the deployment its file limits, capped at 100 MB per file", async () => {
    const row = await env.DB.prepare(
      "select max_file_bytes, workspace_quota_bytes, storage_location_id from deployment_settings",
    ).first();
    expect(row).toEqual({
      max_file_bytes: 25_000_000,
      workspace_quota_bytes: 5_000_000_000,
      storage_location_id: null,
    });
    await expect(
      env.DB.prepare("update deployment_settings set max_file_bytes = ?").bind(100_000_001).run(),
    ).rejects.toThrow(/CHECK constraint failed/);
  });

  it("adds the reply and resolve columns while comment search still indexes new comments", async () => {
    const { t, task } = await setting();
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { body: "Quixotic marmalade" },
      }),
    );
    const hits = await env.DB.prepare(
      "select s.comment_id from comment_fts f join comment_search s on s.rowid = f.rowid where comment_fts match 'marmalade'",
    ).all();
    expect(hits.results).toHaveLength(1);
    const columns = await env.DB.prepare("select name from pragma_table_info('comment')").all<{
      name: string;
    }>();
    expect(columns.results.map((c) => c.name)).toEqual(
      expect.arrayContaining(["parent_id", "resolved_at", "resolved_by"]),
    );
  });

  it("rebuilds notification_event with every row and accepts the reply reason", async () => {
    const before = await env.DB.prepare("select count(*) as n from notification_event").first<{
      n: number;
    }>();
    const rebuild = section("-- [OWN] notification_event");
    await env.DB.batch(rebuild.map((s) => env.DB.prepare(s)));
    const after = await env.DB.prepare("select count(*) as n from notification_event").first<{
      n: number;
    }>();
    expect(after?.n).toBe(before?.n);
    const check = await env.DB.prepare(
      "select sql from sqlite_master where name = 'notification_event'",
    ).first<{ sql: string }>();
    expect(check?.sql).toContain("'reply'");
  });
});
