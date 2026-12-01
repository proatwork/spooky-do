/**
 * Feature 008 User Story 2 (FR-007, FR-011, research R5): files on comments, composer drafts a
 * posted comment claims, and deleting a comment removes its files.
 */
import { env } from "cloudflare:workers";
import { ABANDONED_UPLOAD_MS } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { type ApiAttachment, uploadRequest } from "../support/attachments";
import { type ApiComment, commentsPath, deleteComment } from "../support/comments";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { changeEvents, createProject, createTask, type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

async function setting() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Images task" });
  return { t, project, task };
}

/** A composer upload before the comment exists. */
async function draft(t: Team, ref: string, content: string, as: TestUser = t.member) {
  const res = await call(
    uploadRequest(t.workspaceId, ref, as.cookie, content, { name: "shot.png", draft: true }),
  );
  expect(res.status, await res.clone().text()).toBe(201);
  return (await json<{ attachment: ApiAttachment }>(res)).attachment;
}

function post(t: Team, ref: string, body: string, attachmentIds: string[], as = t.member) {
  return call(
    req(commentsPath(t, ref), { method: "POST", cookie: as.cookie, body: { body, attachmentIds } }),
  );
}

const files = async (t: Team, ref: string) =>
  (
    await json<{ files: ApiAttachment[] }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/attachments`, {
          cookie: t.viewer.cookie,
        }),
      ),
    )
  ).files;

async function usage(workspaceId: string): Promise<number> {
  const row = await env.DB.prepare("select bytes from workspace_file_usage where workspace_id = ?")
    .bind(workspaceId)
    .first<{ bytes: number }>();
  return row?.bytes ?? 0;
}

const actions = async (taskId: string) => (await changeEvents(taskId)).map((e) => e.action);

describe("composer drafts (US2 scenarios 1–2)", () => {
  it("holds a draft unlisted and unrecorded, then the posted comment claims it", async () => {
    const { t, task } = await setting();
    const d = await draft(t, task.ref, "png-ish");
    expect(d).toMatchObject({ commentId: null, name: "shot.png" });
    expect(await files(t, task.ref)).toEqual([]);
    expect(await actions(task.id)).not.toContain("attachment.added");
    // The draft counts against the quota from the moment it's stored.
    expect(await usage(t.workspaceId)).toBe(7);

    const res = await post(t, task.ref, `Cut off here ![shot.png](attachment:${d.id})`, [d.id]);
    expect(res.status, await res.clone().text()).toBe(201);
    const { comment } = await json<{ comment: ApiComment }>(res);
    expect(comment.attachmentIds).toEqual([d.id]);
    expect(await files(t, task.ref)).toMatchObject([{ id: d.id, commentId: comment.id }]);
    expect(await usage(t.workspaceId)).toBe(7);

    const events = await changeEvents(task.id);
    const added = events.filter((e) => e.action === "attachment.added");
    expect(added.map((e) => JSON.parse(e.changes as string))).toEqual([
      { attachmentId: d.id, name: "shot.png", kind: "file", commentId: comment.id },
    ]);
    // The comment's own record comes last, so it heads the timeline.
    expect(events.at(-1)?.action).toBe("comment.created");
  });

  it("claims several drafts, each with its own record and sequence", async () => {
    const { t, task } = await setting();
    const a = await draft(t, task.ref, "a");
    const b = await draft(t, task.ref, "bb");
    const res = await post(t, task.ref, "Two shots", [a.id, b.id, a.id]);
    expect(res.status).toBe(201);
    const { comment } = await json<{ comment: ApiComment }>(res);
    expect(comment.attachmentIds).toEqual([a.id, b.id]);
    const events = await changeEvents(task.id);
    const sequences = events.map((e) => e.sequence);
    expect(new Set(sequences).size).toBe(sequences.length);
    expect(events.filter((e) => e.action === "attachment.added")).toHaveLength(2);
  });

  it("shows the comment's files on its timeline entry", async () => {
    const { t, task } = await setting();
    const d = await draft(t, task.ref, "x");
    expect((await post(t, task.ref, "See", [d.id])).status).toBe(201);
    const page = await json<{ items: { kind: string; comment?: ApiComment }[] }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/timeline`, {
          cookie: t.viewer.cookie,
        }),
      ),
    );
    const entry = page.items.find((i) => i.kind === "comment");
    expect(entry?.comment?.attachmentIds).toEqual([d.id]);
  });

  it("refuses a draft that names a comment", async () => {
    const { t, task } = await setting();
    const res = await call(
      uploadRequest(t.workspaceId, task.ref, t.member.cookie, "x", {
        draft: true,
        commentId: "anything",
      }),
    );
    expect(res.status).toBe(422);
  });
});

describe("claims the comment refuses (contracts: VALIDATION_FAILED)", () => {
  async function refused(
    t: Team,
    ref: string,
    taskId: string,
    ids: string[],
    as: TestUser = t.member,
  ) {
    const before = (await changeEvents(taskId)).length;
    const res = await post(t, ref, "Claim", ids, as);
    expect(res.status).toBe(422);
    expect(await json<{ code: string; details: unknown }>(res)).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { reason: "attachmentsUnavailable" },
    });
    // Nothing was written: no comment, no record.
    expect((await changeEvents(taskId)).length).toBe(before);
  }

  it("refuses someone else's draft", async () => {
    const { t, task } = await setting();
    const theirs = await draft(t, task.ref, "x", t.admin);
    await refused(t, task.ref, task.id, [theirs.id]);
  });

  it("refuses a draft from another task, a task file and a claimed draft", async () => {
    const { t, project, task } = await setting();
    const other = await createTask(t, project.key, { title: "Other" });
    const elsewhere = await draft(t, other.ref, "x");
    await refused(t, task.ref, task.id, [elsewhere.id]);

    const res = await call(uploadRequest(t.workspaceId, task.ref, t.member.cookie, "x"));
    const taskFile = (await json<{ attachment: ApiAttachment }>(res)).attachment;
    await refused(t, task.ref, task.id, [taskFile.id]);

    const d = await draft(t, task.ref, "x");
    expect((await post(t, task.ref, "First", [d.id])).status).toBe(201);
    await refused(t, task.ref, task.id, [d.id]);
  });

  it("lets only one of two posts racing for a draft claim it", async () => {
    const { t, task } = await setting();
    const d = await draft(t, task.ref, "x");
    const results = await Promise.all([
      post(t, task.ref, "First", [d.id]),
      post(t, task.ref, "Second", [d.id]),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
    const added = (await actions(task.id)).filter((a) => a === "attachment.added");
    expect(added).toHaveLength(1);
  });

  it("refuses a draft past the purge cutoff, and an unknown ID", async () => {
    const { t, task } = await setting();
    const d = await draft(t, task.ref, "x");
    await env.DB.prepare("update attachment set created_at = ? where id = ?")
      .bind(Date.now() - ABANDONED_UPLOAD_MS - 1000, d.id)
      .run();
    await refused(t, task.ref, task.id, [d.id]);
    await refused(t, task.ref, task.id, ["no-such-file"]);
  });
});

describe("deleting a comment removes its files (US2 scenario 6, FR-007)", () => {
  it("removes each file, records it, and releases its bytes", async () => {
    const { t, task } = await setting();
    const a = await draft(t, task.ref, "aaaa");
    const b = await draft(t, task.ref, "bb");
    const keep = await call(uploadRequest(t.workspaceId, task.ref, t.member.cookie, "task file"));
    expect(keep.status).toBe(201);
    const { comment } = await json<{ comment: ApiComment }>(
      await post(t, task.ref, "Files", [a.id, b.id]),
    );
    expect(await usage(t.workspaceId)).toBe(6 + 9);

    const res = await deleteComment(t, comment.id);
    expect(res.status).toBe(200);
    expect((await json<{ comment: ApiComment }>(res)).comment.attachmentIds).toEqual([]);
    expect((await files(t, task.ref)).map((f) => f.name)).toEqual(["file.bin"]);
    expect(await usage(t.workspaceId)).toBe(9);

    const events = await changeEvents(task.id);
    const removed = events.filter((e) => e.action === "attachment.removed");
    expect(removed.map((e) => JSON.parse(e.changes as string).attachmentId).sort()).toEqual(
      [a.id, b.id].sort(),
    );
    expect(events.at(-1)?.action).toBe("comment.deleted");
    const download = await call(
      req(`/api/workspaces/${t.workspaceId}/attachments/${a.id}/content`, {
        cookie: t.member.cookie,
      }),
    );
    expect(download.status).toBe(404);
  });

  it("removes a Dropbox link on the comment without releasing any bytes", async () => {
    const { t, task } = await setting();
    const d = await draft(t, task.ref, "abc");
    const { comment } = await json<{ comment: ApiComment }>(await post(t, task.ref, "F", [d.id]));
    const linkId = "d".repeat(32);
    await env.DB.prepare(
      `insert into attachment (id, workspace_id, project_id, task_id, comment_id, kind, status,
        name, url, created_by, created_at)
       select ?, workspace_id, project_id, task_id, ?, 'dropbox', 'ready', 'Brand', ?, ?, ?
       from attachment where id = ?`,
    )
      .bind(
        linkId,
        comment.id,
        "https://www.dropbox.com/s/x/brand.pdf",
        t.member.id,
        Date.now(),
        d.id,
      )
      .run();
    expect(await usage(t.workspaceId)).toBe(3);
    expect((await deleteComment(t, comment.id)).status).toBe(200);
    expect(await usage(t.workspaceId)).toBe(0);
    const removed = (await changeEvents(task.id))
      .filter((e) => e.action === "attachment.removed")
      .map((e) => JSON.parse(e.changes as string));
    expect(removed).toEqual(
      expect.arrayContaining([expect.objectContaining({ attachmentId: linkId, kind: "dropbox" })]),
    );
  });

  it("records nothing twice when the delete is repeated", async () => {
    const { t, task } = await setting();
    const d = await draft(t, task.ref, "x");
    const { comment } = await json<{ comment: ApiComment }>(await post(t, task.ref, "F", [d.id]));
    expect((await deleteComment(t, comment.id)).status).toBe(200);
    expect((await deleteComment(t, comment.id)).status).toBe(409);
    const removed = (await actions(task.id)).filter((a) => a === "attachment.removed");
    expect(removed).toHaveLength(1);
  });
});

describe("query budgets (spec Performance)", () => {
  it("posts a comment that claims drafts in 4", async () => {
    const { t, task } = await setting();
    const a = await draft(t, task.ref, "a");
    const b = await draft(t, task.ref, "b");
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.member.cookie }));
    const res = await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { body: "Budget", attachmentIds: [a.id, b.id] },
        }),
      ),
    );
    expect(res.status).toBe(201);
    const { comment } = await json<{ comment: ApiComment }>(res);
    const deleted = await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/comments/${comment.id}`, {
          method: "DELETE",
          cookie: t.member.cookie,
        }),
      ),
    );
    expect(deleted.status).toBe(200);
  });
});
