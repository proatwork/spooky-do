/**
 * Feature 008 User Story 9 (FR-029, FR-030, research R13): Dropbox links as files. Only Dropbox's
 * addresses are taken; the link is shown to members, and never to plugins or in events.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { ApiAttachment } from "../support/attachments";
import { call, callWith, json, req, type TestUser } from "../support/fixtures";
import { asPlugin, grantAllScopes, installSample, tokenFor } from "../support/plugins";
import { changeEvents, createProject, createTask, type Team, team } from "../support/projects";
import { countingD1, expectBudget } from "../support/query-budget";

const LINK = "https://www.dropbox.com/scl/fi/abc123/Brand%20guide.pdf?rlkey=xyz&dl=0";

async function setting() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Brand" });
  return { t, project, task };
}

const add = (t: Team, ref: string, body: unknown, as: TestUser = t.member) =>
  call(
    req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/attachments/links`, {
      method: "POST",
      cookie: as.cookie,
      body,
    }),
  );

const list = async (t: Team, ref: string) =>
  json<{ files: ApiAttachment[] }>(
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/attachments`, { cookie: t.viewer.cookie }),
    ),
  );

describe("Dropbox links (US9 scenarios 1–4)", () => {
  it("adds a link named from its last part, lists it for members, and uses no quota", async () => {
    const { t, task } = await setting();
    const res = await add(t, task.ref, { url: LINK });
    expect(res.status, await res.clone().text()).toBe(201);
    const { attachment } = await json<{ attachment: ApiAttachment }>(res);
    expect(attachment).toMatchObject({
      kind: "dropbox",
      name: "Brand guide.pdf",
      url: LINK,
      size: null,
      previewType: null,
    });
    expect((await list(t, task.ref)).files).toMatchObject([{ id: attachment.id, url: LINK }]);
    const usage = await env.DB.prepare(
      "select coalesce(sum(bytes), 0) as n from workspace_file_usage where workspace_id = ?",
    )
      .bind(t.workspaceId)
      .first<{ n: number }>();
    expect(usage?.n).toBe(0);
    // Nothing to download: PPM never fetches or keeps the file.
    const content = await call(
      req(`/api/workspaces/${t.workspaceId}/attachments/${attachment.id}/content`, {
        cookie: t.viewer.cookie,
      }),
    );
    expect(content.status).toBe(404);
  });

  it("takes the name the member typed", async () => {
    const { t, task } = await setting();
    const res = await add(t, task.ref, { url: LINK, name: "  Brand book  " });
    expect((await json<{ attachment: ApiAttachment }>(res)).attachment.name).toBe("Brand book");
  });

  it.each([
    ["another host", "https://evil.example.com/s/abc/file.pdf"],
    ["a lookalike host", "https://dropbox.com.evil.example/s/abc/file.pdf"],
    ["plain http", "http://www.dropbox.com/s/abc/file.pdf"],
    ["a non-shared path", "https://www.dropbox.com/home/file.pdf"],
  ])("refuses %s", async (_, url) => {
    const { t, task } = await setting();
    const res = await add(t, task.ref, { url });
    expect(res.status).toBe(422);
    expect(await json(res)).toMatchObject({
      code: "NOT_A_DROPBOX_LINK",
      message: "That isn't a Dropbox link.",
    });
  });

  it("records it like a file, without the address, and removes it like one", async () => {
    const { t, task } = await setting();
    const { attachment } = await json<{ attachment: ApiAttachment }>(
      await add(t, task.ref, { url: LINK }),
    );
    const removed = await call(
      req(`/api/workspaces/${t.workspaceId}/attachments/${attachment.id}`, {
        method: "DELETE",
        cookie: t.member.cookie,
      }),
    );
    expect(removed.status).toBe(204);
    const events = (await changeEvents(task.id)).filter((e) => e.action.startsWith("attachment."));
    expect(events.map((e) => e.action)).toEqual(["attachment.added", "attachment.removed"]);
    for (const e of events) {
      expect(e.changes).not.toContain("dropbox.com");
      expect(JSON.parse(e.changes as string)).toMatchObject({ kind: "dropbox" });
    }
  });

  it("is refused for Viewers, outsiders and archived tasks", async () => {
    const { t, task } = await setting();
    expect((await add(t, task.ref, { url: LINK }, t.viewer)).status).toBe(403);
    expect((await add(t, task.ref, { url: LINK }, t.outsider)).status).toBe(404);
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
      }),
    );
    const archived = await add(t, task.ref, { url: LINK });
    expect((await json<{ code: string }>(archived)).code).toBe("TASK_ARCHIVED");
  });

  it("never shows a plugin where the link points (FR-030)", async () => {
    const { t, task } = await setting();
    await add(t, task.ref, { url: LINK });
    const installation = await installSample(t);
    await grantAllScopes(installation.id);
    const res = await call(
      asPlugin(
        await tokenFor(installation.id),
        `/api/workspaces/${t.workspaceId}/tasks/${task.ref}/attachments`,
      ),
    );
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).not.toContain("dropbox.com");
    expect(JSON.parse(body).files).toMatchObject([{ kind: "dropbox", url: null }]);
  });
});

describe("query budgets (spec Performance)", () => {
  it("adds a Dropbox link in 4", async () => {
    const { t, task } = await setting();
    const counter = countingD1(env.DB);
    const run = (r: Request) => callWith(r, { DB: counter.db });
    await run(req("/api/me", { cookie: t.member.cookie }));
    const res = await expectBudget(counter, 4, () =>
      run(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/attachments/links`, {
          method: "POST",
          cookie: t.member.cookie,
          body: { url: LINK },
        }),
      ),
    );
    expect(res.status).toBe(201);
  });
});
