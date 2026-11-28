/** Feature 004 User Story 3: mentions stored as references (FR-009–FR-011, research R6). */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb } from "../../src/repositories/db";
import {
  type ApiComment,
  comment,
  deleteComment,
  editComment,
  mention,
  postComment,
} from "../support/comments";
import { json, signedInUser } from "../support/fixtures";
import { changeEvents, createProject, createTask, team } from "../support/projects";

async function setup() {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Mentions" });
  return { t, task };
}

const stored = async (commentId: string) =>
  (
    await getDb(env.DB)
      .k.selectFrom("comment_mention")
      .select(["user_id", "workspace_id"])
      .where("comment_id", "=", commentId)
      .orderBy("user_id")
      .execute()
  ).map((r) => r.user_id);

describe("mentions", () => {
  it("stores each mentioned person once, scoped to the workspace", async () => {
    const { t, task } = await setup();
    const c = await comment(
      t,
      task.ref,
      `${mention(t.admin)} and ${mention(t.viewer)}, again ${mention(t.admin)}`,
    );
    expect(c.mentions).toEqual([t.admin.id, t.viewer.id].sort());
    expect(await stored(c.id)).toEqual([t.admin.id, t.viewer.id].sort());
    const rows = await getDb(env.DB)
      .k.selectFrom("comment_mention")
      .select("workspace_id")
      .where("comment_id", "=", c.id)
      .execute();
    expect(rows.every((r) => r.workspace_id === t.workspaceId)).toBe(true);
  });

  it("keeps plain @text as text, storing nothing", async () => {
    const { t, task } = await setup();
    const c = await comment(t, task.ref, "@zzz and @[nobody](mention:short)");
    expect(c.mentions).toEqual([]);
    expect(await stored(c.id)).toEqual([]);
  });

  it("replaces mentions on edit and removes them on delete", async () => {
    const { t, task } = await setup();
    const c = await comment(t, task.ref, `${mention(t.admin)} ${mention(t.viewer)}`);
    const res = await editComment(t, c.id, `Only ${mention(t.viewer)}`);
    expect((await json<{ comment: ApiComment }>(res)).comment.mentions).toEqual([t.viewer.id]);
    expect(await stored(c.id)).toEqual([t.viewer.id]);
    await deleteComment(t, c.id);
    expect(await stored(c.id)).toEqual([]);
  });

  it("refuses people outside the workspace, naming them", async () => {
    const { t, task } = await setup();
    const res = await postComment(t, task.ref, `Hey ${mention(t.outsider)} ${mention(t.admin)}`);
    expect(res.status).toBe(422);
    expect(await json(res)).toMatchObject({
      code: "NOT_A_MEMBER",
      details: { userIds: [t.outsider.id] },
    });
    // Nobody who doesn't exist, either.
    const ghost = "G".repeat(32);
    const none = await postComment(t, task.ref, `Hi @[Ghost](mention:${ghost})`);
    expect(await json(none)).toMatchObject({ code: "NOT_A_MEMBER", details: { userIds: [ghost] } });
    // A refused comment leaves nothing behind.
    const db = getDb(env.DB).k;
    expect(
      await db.selectFrom("comment").select("id").where("task_id", "=", task.id).execute(),
    ).toEqual([]);
    const row = await db
      .selectFrom("task")
      .select("comment_count")
      .where("id", "=", task.id)
      .executeTakeFirstOrThrow();
    expect(row.comment_count).toBe(0);
    const events = await db
      .selectFrom("change_event")
      .select("action")
      .where("subject_id", "=", task.id)
      .execute();
    expect(events.map((e) => e.action)).toEqual(["task.created"]);
  });

  it("lets an edit keep someone who has since left, but not add them back", async () => {
    const { t, task } = await setup();
    const c = await comment(t, task.ref, `Thanks ${mention(t.viewer)}`);
    const other = await comment(t, task.ref, "No mention yet");
    await getDb(env.DB)
      .k.deleteFrom("member")
      .where("organizationId", "=", t.workspaceId)
      .where("userId", "=", t.viewer.id)
      .execute();
    expect((await editComment(t, c.id, `Thanks again ${mention(t.viewer)}`)).status).toBe(200);
    expect(await stored(c.id)).toEqual([t.viewer.id]);
    const added = await editComment(t, other.id, `Now ${mention(t.viewer)}`);
    expect(added.status).toBe(422);
    expect((await json(added)).code).toBe("NOT_A_MEMBER");
    // The refused edit changed nothing.
    const kept = await getDb(env.DB)
      .k.selectFrom("comment")
      .select(["body", "edited_at"])
      .where("id", "=", other.id)
      .executeTakeFirstOrThrow();
    expect(kept).toEqual({ body: "No mention yet", edited_at: null });
    expect(await stored(other.id)).toEqual([]);
  });

  it("allows mentioning deployment admins, who have no member row", async () => {
    const { t, task } = await setup();
    const da = await signedInUser({ role: "deployment_admin" });
    const c = await comment(t, task.ref, `Escalating to ${mention(da)}`);
    expect(c.mentions).toEqual([da.id]);
  });
});

describe("mention IDs in change records (feature 006 research R4)", () => {
  it("records who a new comment mentions, and only the people an edit adds", async () => {
    const { t, task } = await setup();
    const c = await comment(t, task.ref, `${mention(t.admin)} and ${mention(t.viewer)}`);
    const created = (await changeEvents(task.id)).at(-1);
    expect(created?.action).toBe("comment.created");
    expect(JSON.parse(created?.changes as string).mentionIds.sort()).toEqual(
      [t.admin.id, t.viewer.id].sort(),
    );

    expect(
      (await editComment(t, c.id, `${mention(t.viewer)} and ${mention(t.member)}`)).status,
    ).toBe(200);
    const edited = (await changeEvents(task.id)).at(-1);
    expect(edited?.action).toBe("comment.edited");
    expect(JSON.parse(edited?.changes as string)).toEqual({
      commentId: c.id,
      addedMentionIds: [t.member.id],
    });
  });
});
