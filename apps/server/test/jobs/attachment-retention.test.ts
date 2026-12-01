/**
 * Feature 008 FR-010 and research R11: removed files go for good after 35 days, drafts and
 * unfinished uploads after a day, content first, and a store that fails keeps its rows.
 */
import { env } from "cloudflare:workers";
import { ABANDONED_UPLOAD_MS, REMOVED_FILE_KEEP_MS } from "@ppm/shared";
import { expect, it } from "vitest";
import { attachmentKey } from "../../src/attachments/stores";
import { purgeAttachments } from "../../src/jobs/attachment-retention";
import { newId } from "../../src/lib/ids";
import { deletePurged } from "../../src/repositories/attachments";
import { createProject, createTask, team } from "../support/projects";

const NOW = Date.UTC(2027, 0, 31);

it("purges what is due, keeps what isn't, and leaves rows a store couldn't delete", async () => {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Old files" });
  const projectId = (
    await env.DB.prepare("select project_id from task where id = ?")
      .bind(task.id)
      .first<{ project_id: string }>()
  )?.project_id as string;
  const location = newId();
  await env.DB.prepare(
    "insert into storage_location (id, endpoint, region, bucket, access_key_id, secret_key_enc, created_by, created_at, tested_at) values (?, 'https://s3.example.com', 'auto', 'b', 'k', '$ba$x', ?, 0, 0)",
  )
    .bind(location, t.admin.id)
    .run();

  const file = async (f: {
    status?: string;
    createdAt?: number;
    removedAt?: number | null;
    locationId?: string | null;
  }) => {
    const id = newId();
    const key = attachmentKey(t.workspaceId, id);
    await env.ATTACHMENTS.put(key, "content");
    await env.DB.prepare(
      `insert into attachment (id, workspace_id, project_id, task_id, kind, status, name, size,
        location_id, object_key, created_by, created_at, removed_at, removed_by)
        values (?, ?, ?, ?, 'file', ?, 'f.txt', 7, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        t.workspaceId,
        projectId,
        task.id,
        f.status ?? "ready",
        f.locationId ?? null,
        key,
        t.member.id,
        f.createdAt ?? NOW,
        f.removedAt ?? null,
        f.removedAt ? t.member.id : null,
      )
      .run();
    return { id, key };
  };

  const oldRemoved = await file({ removedAt: NOW - REMOVED_FILE_KEEP_MS - 1 });
  const recentRemoved = await file({ removedAt: NOW - REMOVED_FILE_KEEP_MS + 60_000 });
  const live = await file({ createdAt: 0 });
  const oldDraft = await file({ status: "draft", createdAt: NOW - ABANDONED_UPLOAD_MS - 1 });
  const newDraft = await file({ status: "draft", createdAt: NOW - 60_000 });
  const oldPending = await file({
    status: "pending",
    createdAt: NOW - ABANDONED_UPLOAD_MS - 1,
    locationId: location,
  });
  // The draft's bytes still count toward the workspace until it's purged.
  await env.DB.prepare("insert into workspace_file_usage (workspace_id, bytes) values (?, 21)")
    .bind(t.workspaceId)
    .run();

  const result = await purgeAttachments(env, NOW);
  // The connected bucket's keys can't be read here, so its row stays for next time; and a
  // location that still holds a file is never deleted.
  expect(result).toEqual({ purged: 2, failed: 1, locations: 0 });

  const ids = (
    await env.DB.prepare("select id from attachment where task_id = ? order by id")
      .bind(task.id)
      .all<{ id: string }>()
  ).results.map((r) => r.id);
  expect(ids.sort()).toEqual([recentRemoved.id, live.id, newDraft.id, oldPending.id].sort());
  expect(await env.ATTACHMENTS.head(oldRemoved.key)).toBeNull();
  expect(await env.ATTACHMENTS.head(oldDraft.key)).toBeNull();
  expect(await env.ATTACHMENTS.head(recentRemoved.key)).not.toBeNull();
  expect(await env.ATTACHMENTS.head(live.key)).not.toBeNull();
  const usage = await env.DB.prepare(
    "select bytes from workspace_file_usage where workspace_id = ?",
  )
    .bind(t.workspaceId)
    .first<{ bytes: number }>();
  expect(usage?.bytes).toBe(14);

  // A replaced bucket goes once none of its files are left (FR-026).
  const empty = newId();
  await env.DB.prepare(
    "insert into storage_location (id, endpoint, region, bucket, access_key_id, secret_key_enc, created_by, created_at, tested_at, retired_at) values (?, 'https://s3.example.com', 'auto', 'b', 'k', '$ba$x', ?, 0, 0, 1)",
  )
    .bind(empty, t.admin.id)
    .run();
  await env.DB.prepare("update storage_location set retired_at = 1 where id = ?")
    .bind(location)
    .run();
  expect((await purgeAttachments(env, NOW)).locations).toBe(1);
  const left = await env.DB.prepare("select id from storage_location where id in (?, ?)")
    .bind(empty, location)
    .all<{ id: string }>();
  expect(left.results.map((r) => r.id)).toEqual([location]);
});

it("keeps a draft that was posted after it was picked for purging", async () => {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Posted late" });
  const projectId = (
    await env.DB.prepare("select project_id from task where id = ?")
      .bind(task.id)
      .first<{ project_id: string }>()
  )?.project_id as string;
  const id = newId();
  await env.DB.prepare(
    `insert into attachment (id, workspace_id, project_id, task_id, kind, status, name, size,
      object_key, created_by, created_at) values (?, ?, ?, ?, 'file', 'ready', 'f', 1, 'k', ?, 0)`,
  )
    .bind(id, t.workspaceId, projectId, task.id, t.member.id)
    .run();
  // Picked while it was an old draft; its comment was posted before the delete ran.
  await deletePurged(env.DB, [id], {
    unfinishedBefore: NOW - ABANDONED_UPLOAD_MS,
    removedBefore: NOW - REMOVED_FILE_KEEP_MS,
  });
  const row = await env.DB.prepare("select id from attachment where id = ?").bind(id).first();
  expect(row).not.toBeNull();
});
