/**
 * Feature 008 User Story 1 (FR-001–FR-009, SC-002, SC-003): files on tasks in built-in storage.
 * Tests come from the spec's acceptance scenarios and contracts/http-api.md "Files".
 */
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import {
  type ApiAttachment,
  DEFAULT_LIMITS,
  setFileLimits,
  storedKeys,
  uploadRequest,
} from "../support/attachments";
import { call, callWith, json, req } from "../support/fixtures";
import { ascii, bytes, PNG_BYTES } from "../support/images";
import { createProject, createTask, type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

afterEach(() => setFileLimits(DEFAULT_LIMITS));

async function setting() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Files task" });
  return { t, project, task };
}

async function upload(
  t: Team,
  ref: string,
  content: Uint8Array | string,
  opts: Parameters<typeof uploadRequest>[4] = {},
  cookie = t.member.cookie,
) {
  return call(uploadRequest(t.workspaceId, ref, cookie, content, opts));
}

async function uploaded(t: Team, ref: string, content: Uint8Array | string, name = "file.bin") {
  const res = await upload(t, ref, content, { name });
  expect(res.status).toBe(201);
  return (await json<{ attachment: ApiAttachment }>(res)).attachment;
}

const list = async (t: Team, ref: string, cookie = t.member.cookie) =>
  call(req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/attachments`, { cookie }));

const download = (t: Team, id: string, cookie = t.viewer.cookie, headers = {}) =>
  call(req(`/api/workspaces/${t.workspaceId}/attachments/${id}/content`, { cookie, headers }));

const remove = (t: Team, id: string, cookie = t.member.cookie) =>
  call(req(`/api/workspaces/${t.workspaceId}/attachments/${id}`, { method: "DELETE", cookie }));

const PNG = new Uint8Array([...PNG_BYTES, ...new Array(50).fill(7)]);

describe("uploading and listing (US1 scenarios 1–3)", () => {
  it("stores a member's file and lists it for everyone in the workspace, newest first", async () => {
    const { t, task } = await setting();
    const first = await uploaded(t, task.ref, "contract text", "contract.pdf");
    const second = await uploaded(t, task.ref, PNG, "screen.png");
    expect(first).toMatchObject({
      kind: "file",
      name: "contract.pdf",
      size: 13,
      previewType: null,
      commentId: null,
      createdBy: t.member.id,
      url: null,
    });
    expect(second.previewType).toBe("image/png");
    const viewerList = await json<{ files: ApiAttachment[]; usage: unknown }>(
      await list(t, task.ref, t.viewer.cookie),
    );
    expect(viewerList.files.map((f) => f.id)).toEqual([second.id, first.id]);
    expect(viewerList.usage).toBeNull();
    const adminList = await json<{ usage: { used: number; quota: number }; maxFileBytes: number }>(
      await list(t, task.ref, t.admin.cookie),
    );
    expect(adminList.usage).toEqual({ used: 13 + PNG.length, quota: DEFAULT_LIMITS.quotaBytes });
    expect(adminList.maxFileBytes).toBe(DEFAULT_LIMITS.maxFileBytes);
  });

  it("keeps the file's name safe and refuses Viewers and outsiders", async () => {
    const { t, task } = await setting();
    const named = await uploaded(t, task.ref, "x", "../../secret\u0000.txt");
    expect(named.name).toBe("secret.txt");
    expect((await upload(t, task.ref, "x", {}, t.viewer.cookie)).status).toBe(403);
    expect((await upload(t, task.ref, "x", {}, t.outsider.cookie)).status).toBe(404);
    expect((await list(t, task.ref, t.outsider.cookie)).status).toBe(404);
    expect((await download(t, named.id, t.outsider.cookie)).status).toBe(404);
  });

  it("answers NOT_FOUND for a task that doesn't exist", async () => {
    const { t, project } = await setting();
    expect((await list(t, `${project.key}-999`)).status).toBe(404);
    expect((await upload(t, `${project.key}-999`, "x")).status).toBe(404);
  });
});

describe("downloads (FR-005, research R4, SC-003)", () => {
  it("shows a real image inline and nothing else", async () => {
    const { t, task } = await setting();
    const png = await uploaded(t, task.ref, PNG, "screen.png");
    const res = await download(t, png.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-disposition")).toMatch(/^inline; filename="screen.png"/);
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
  });

  it.each([
    ["an HTML page named as a PDF", "<!doctype html><script>alert(1)</script>", "invoice.pdf"],
    ["an SVG", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "a.svg"],
    ["a GIF-looking text", "GIF8 not really", "fake.gif"],
  ])("only ever downloads %s", async (_, content, name) => {
    const { t, task } = await setting();
    const file = await uploaded(t, task.ref, content, name);
    expect(file.previewType).toBeNull();
    const res = await download(t, file.id);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; /);
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(await res.text()).toBe(content);
  });

  it("previews a real GIF and keeps the uploader's type for display only", async () => {
    const { t, task } = await setting();
    const res = await upload(t, task.ref, bytes(...ascii("GIF89a"), 1, 0, 1, 0), {
      name: "x.gif",
      type: "text/html",
    });
    const file = (await json<{ attachment: ApiAttachment }>(res)).attachment;
    expect(file).toMatchObject({ previewType: "image/gif", type: "text/html" });
    expect((await download(t, file.id)).headers.get("content-type")).toBe("image/gif");
  });

  it("answers 304 to a matching ETag, and 410 when the content is gone", async () => {
    const { t, task } = await setting();
    const file = await uploaded(t, task.ref, "hello");
    const first = await download(t, file.id);
    const etag = first.headers.get("etag") as string;
    await first.arrayBuffer();
    expect((await download(t, file.id, t.viewer.cookie, { "if-none-match": etag })).status).toBe(
      304,
    );
    await env.ATTACHMENTS.delete(`att/${t.workspaceId}/${file.id}`);
    const gone = await download(t, file.id);
    expect(gone.status).toBe(410);
    expect((await json<{ code: string; message: string }>(gone)).message).toBe(
      "This file is no longer available.",
    );
  });
});

describe("limits (US1 scenarios 4–5, FR-003)", () => {
  it("refuses a file over the per-file limit before storing it", async () => {
    const { t, task } = await setting();
    await setFileLimits({ maxFileBytes: 10 });
    const res = await upload(t, task.ref, "eleven char");
    expect(res.status).toBe(413);
    const body = await json<{ code: string; message: string; details: { limit: number } }>(res);
    expect(body).toMatchObject({ code: "FILE_TOO_LARGE", details: { limit: 10 } });
    expect(body.message).toBe("This file is too large. Files can be up to 10 byte.");
    expect(await storedKeys(t.workspaceId)).toEqual([]);
  });

  it("refuses an upload past the workspace quota, and counts removals back", async () => {
    const { t, task } = await setting();
    await setFileLimits({ quotaBytes: 10 });
    const six = await uploaded(t, task.ref, "123456");
    const res = await upload(t, task.ref, "12345");
    expect(res.status).toBe(409);
    expect((await json<{ code: string; message: string }>(res)).message).toBe(
      "This workspace has used its 10 byte of file storage. Remove files or ask your deployment admin for more.",
    );
    expect((await remove(t, six.id)).status).toBe(204);
    expect((await upload(t, task.ref, "12345")).status).toBe(201);
  });

  it("lets only one of two racing uploads take the last bytes, and deletes the loser's content", async () => {
    const { t, task } = await setting();
    await setFileLimits({ quotaBytes: 10 });
    const results = await Promise.all([
      upload(t, task.ref, "abcdefg"),
      upload(t, task.ref, "hijklmn"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await storedKeys(t.workspaceId)).toHaveLength(1);
    const usage = await env.DB.prepare(
      "select bytes from workspace_file_usage where workspace_id = ?",
    )
      .bind(t.workspaceId)
      .first<{ bytes: number }>();
    expect(usage?.bytes).toBe(7);
  });

  it("refuses a body shorter than announced and stores nothing", async () => {
    const { t, task } = await setting();
    const res = await upload(t, task.ref, "short", { length: 10 });
    expect([409, 422]).toContain(res.status);
    expect(await storedKeys(t.workspaceId)).toEqual([]);
    expect((await json<{ files: unknown[] }>(await list(t, task.ref))).files).toEqual([]);
  });
});

describe("failures leave nothing behind (review findings)", () => {
  it("reports a failing store as unavailable, not as a wrong size", async () => {
    const { t, task } = await setting();
    const broken = {
      ...env.ATTACHMENTS,
      put: async () => {
        throw new Error("R2 is down");
      },
      delete: async () => {},
    };
    const res = await callWith(uploadRequest(t.workspaceId, task.ref, t.member.cookie, "abc"), {
      ATTACHMENTS: broken,
    });
    expect(res.status).toBe(503);
    expect((await json<{ code: string }>(res)).code).toBe("STORAGE_UNAVAILABLE");
  });

  it("deletes the stored content when recording the file fails", async () => {
    const { t, task } = await setting();
    const failingBatch = new Proxy(env.DB, {
      get(target, prop) {
        if (prop === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            if (statements.length === 5) throw new Error("D1 timed out");
            return target.batch(statements);
          };
        }
        const value = Reflect.get(target, prop);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const res = await callWith(uploadRequest(t.workspaceId, task.ref, t.member.cookie, "abc"), {
      DB: failingBatch,
    });
    expect(res.status).toBe(500);
    expect(await storedKeys(t.workspaceId)).toEqual([]);
  });

  it("refuses a body longer than announced and stores nothing", async () => {
    const { t, task } = await setting();
    const res = await upload(t, task.ref, "longer than five", { length: 5 });
    expect((await json<{ code: string }>(res)).code).toBe("UPLOAD_MISMATCH");
    expect(await storedKeys(t.workspaceId)).toEqual([]);
  });

  it("accepts an empty file", async () => {
    const { t, task } = await setting();
    const empty = await uploaded(t, task.ref, "", ".gitkeep");
    expect(empty.size).toBe(0);
    expect(await (await download(t, empty.id)).text()).toBe("");
  });

  it("lets only one of two racing uploads take a comment's last free place", async () => {
    const { t, task } = await setting();
    const posted = await json<{ comment: { id: string } }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { body: "Many files" },
        }),
      ),
    );
    const commentId = posted.comment.id;
    for (let i = 0; i < 19; i++) {
      expect((await upload(t, task.ref, `f${i}`, { commentId })).status).toBe(201);
    }
    const racing = await Promise.all([
      upload(t, task.ref, "x", { commentId }),
      upload(t, task.ref, "y", { commentId }),
    ]);
    expect(racing.map((r) => r.status).sort()).toEqual([201, 422]);
    const full = await upload(t, task.ref, "z", { commentId });
    expect((await json<{ details: { reason: string } }>(full)).details.reason).toBe("tooManyFiles");
  });

  it("answers 304 to a weak or listed ETag", async () => {
    const { t, task } = await setting();
    const file = await uploaded(t, task.ref, "cache me");
    const etag = `"${file.id}"`;
    for (const header of [`W/${etag}`, `"other", ${etag}`, "*"]) {
      expect(
        (await download(t, file.id, t.viewer.cookie, { "if-none-match": header })).status,
      ).toBe(304);
    }
  });
});

describe("removal (US1 scenario 6, FR-006, FR-009)", () => {
  it("lets the uploader and Admins remove a file, and nobody else", async () => {
    const { t, task } = await setting();
    const a = await uploaded(t, task.ref, "a", "a.txt");
    const b = await uploaded(t, task.ref, "b", "b.txt");
    expect((await remove(t, a.id, t.viewer.cookie)).status).toBe(403);
    const otherMember = await call(
      req(`/api/workspaces/${t.workspaceId}/attachments/${a.id}`, {
        method: "DELETE",
        cookie: t.admin.cookie,
      }),
    );
    expect(otherMember.status).toBe(204);
    expect((await remove(t, b.id)).status).toBe(204);
    expect((await remove(t, b.id)).status).toBe(404);
    expect((await json<{ files: unknown[] }>(await list(t, task.ref))).files).toEqual([]);
    expect((await download(t, b.id)).status).toBe(404);
  });

  it("records adding and removing as changes on the task, with the file's name", async () => {
    const { t, task } = await setting();
    const file = await uploaded(t, task.ref, "x", "plan.pdf");
    await remove(t, file.id);
    const rows = await env.DB.prepare(
      "select action, actor_id, changes from change_event where subject_id = ? and action like 'attachment.%' order by sequence",
    )
      .bind(task.id)
      .all<{ action: string; actor_id: string; changes: string }>();
    expect(rows.results.map((r) => [r.action, JSON.parse(r.changes)])).toEqual([
      [
        "attachment.added",
        { attachmentId: file.id, name: "plan.pdf", kind: "file", commentId: null },
      ],
      [
        "attachment.removed",
        { attachmentId: file.id, name: "plan.pdf", kind: "file", commentId: null },
      ],
    ]);
    const timeline = await json<{ items: { action: string }[] }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/timeline`, {
          cookie: t.viewer.cookie,
        }),
      ),
    );
    expect(timeline.items.map((e) => e.action)).toEqual(
      expect.arrayContaining(["attachment.added", "attachment.removed"]),
    );
  });

  it("refuses removal by someone else's comment upload: only the comment's author attaches to it", async () => {
    const { t, task } = await setting();
    const posted = await json<{ comment: { id: string } }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
          method: "POST",
          cookie: t.admin.cookie,
          body: { body: "Admin's comment" },
        }),
      ),
    );
    const res = await upload(t, task.ref, "x", { commentId: posted.comment.id });
    expect(res.status).toBe(403);
    const own = await upload(t, task.ref, "x", { commentId: posted.comment.id }, t.admin.cookie);
    expect(own.status).toBe(201);
    expect((await json<{ attachment: ApiAttachment }>(own)).attachment.commentId).toBe(
      posted.comment.id,
    );
  });
});

describe("archives (US1 scenario 7, FR-008)", () => {
  it("keeps files downloadable on an archived task and refuses adding or removing", async () => {
    const { t, task } = await setting();
    const file = await uploaded(t, task.ref, "keep me");
    const archived = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
      }),
    );
    expect(archived.status).toBe(200);
    expect(await (await download(t, file.id)).text()).toBe("keep me");
    const add = await upload(t, task.ref, "more");
    expect(add.status).toBe(409);
    expect((await json<{ code: string }>(add)).code).toBe("TASK_ARCHIVED");
    const del = await remove(t, file.id);
    expect((await json<{ code: string }>(del)).code).toBe("TASK_ARCHIVED");
  });
});

describe("query budgets (spec Performance)", () => {
  it("uploads in 5, lists in 3, downloads in 3 and removes in 5", async () => {
    const { t, task } = await setting();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.member.cookie }));
    const res = await expectBudget(counter, 5, () =>
      run(uploadRequest(t.workspaceId, task.ref, t.member.cookie, "budget", { name: "b.txt" })),
    );
    expect(res.status).toBe(201);
    const { attachment } = await json<{ attachment: ApiAttachment }>(res);
    const listed = await expectBudget(counter, 3, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/attachments`, {
          cookie: t.member.cookie,
        }),
      ),
    );
    expect(listed.status).toBe(200);
    const got = await expectBudget(counter, 3, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/attachments/${attachment.id}/content`, {
          cookie: t.member.cookie,
        }),
      ),
    );
    expect(await got.text()).toBe("budget");
    const removed = await expectBudget(counter, 5, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/attachments/${attachment.id}`, {
          method: "DELETE",
          cookie: t.member.cookie,
        }),
      ),
    );
    expect(removed.status).toBe(204);
  });
});
