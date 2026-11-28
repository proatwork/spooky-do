/**
 * Feature 004 FR-004 and research R4: once a comment is deleted, its text can't be read by anyone,
 * through any endpoint or the change records.
 */
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import { comment, deleteComment, editComment, mention } from "../support/comments";
import { call, req } from "../support/fixtures";
import { columnTasks, createProject, createTask, team } from "../support/projects";

const SECRET = "the-vault-code-is-4417";
const EARLIER = "first-draft-word-xyzzy";
const PLAIN = "never-edited-word-plugh";

it("leaves no trace of a deleted comment's text anywhere", async () => {
  const t = await team();
  const { project, columns } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Vault" });
  const c = await comment(t, task.ref, `${EARLIER} ${mention(t.admin)}`);
  expect((await editComment(t, c.id, `${SECRET} ${mention(t.admin)}`)).status).toBe(200);
  // The endpoints below do show comment text while it's there.
  const ws0 = `/api/workspaces/${t.workspaceId}`;
  for (const path of [
    `${ws0}/tasks/${task.ref}/timeline`,
    `${ws0}/projects/${project.key}/activity`,
  ]) {
    expect(await (await call(req(path, { cookie: t.member.cookie }))).text(), path).toContain(
      SECRET,
    );
  }
  const plain = await comment(t, task.ref, PLAIN);
  expect((await deleteComment(t, plain.id)).status).toBe(200);
  const deleted = await deleteComment(t, c.id, t.admin);
  expect(deleted.status).toBe(200);
  const bodies = [await deleted.text()];

  const ws = `/api/workspaces/${t.workspaceId}`;
  for (const filter of ["all", "comments"]) {
    for (const path of [
      `${ws}/tasks/${task.ref}/timeline?filter=${filter}`,
      `${ws}/projects/${project.key}/activity?filter=${filter}`,
    ]) {
      const res = await call(req(path, { cookie: t.member.cookie }));
      expect(res.status, path).toBe(200);
      bodies.push(await res.text());
    }
  }
  bodies.push(
    await (await call(req(`${ws}/tasks/${task.ref}`, { cookie: t.member.cookie }))).text(),
  );
  bodies.push(
    await (
      await call(req(`${ws}/projects/${project.key}/tasks`, { cookie: t.member.cookie }))
    ).text(),
  );
  bodies.push(JSON.stringify(await columnTasks(t, project.key, (columns[0] as { id: string }).id)));
  for (const body of bodies) {
    expect(body).not.toContain(SECRET);
    expect(body).not.toContain(EARLIER);
    expect(body).not.toContain(PLAIN);
  }

  const db = getDb(env.DB).k;
  const events = await db.selectFrom("change_event").select("changes").execute();
  expect(
    events.some((e) => [SECRET, EARLIER, PLAIN].some((text) => e.changes.includes(text))),
  ).toBe(false);
  const row = await db
    .selectFrom("comment")
    .selectAll()
    .where("id", "=", c.id)
    .executeTakeFirstOrThrow();
  expect(row.body).toBeNull();
  // A deleted comment mentions nobody.
  const mentions = await db
    .selectFrom("comment_mention")
    .select("user_id")
    .where("comment_id", "=", c.id)
    .execute();
  expect(mentions).toEqual([]);
});
