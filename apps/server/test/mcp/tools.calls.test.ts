/**
 * Feature 013 US2 (FR-003, FR-006–FR-011, SC-002–SC-003; research R4, R8): day-to-day work
 * through the tools, as the person, credited "via MCP"; the app's refusals, closed routes,
 * isolation, and the tool-call budget.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { handOff } from "../../src/http/session";
import { app } from "../../src/index";
import { getDb } from "../../src/repositories/db";
import {
  addMember,
  call,
  callWith,
  createWorkspace,
  ORIGIN,
  req,
  signedInUser,
} from "../support/fixtures";
import { callTool, connectClient, rpc, rpcResult } from "../support/mcp";
import { settle } from "../support/notifications";
import { changeEvents, createProject, createTask, team } from "../support/projects";
import { countingD1 } from "../support/query-budget";

type Data = Record<string, unknown>;

function data(result: {
  structuredContent?: Data;
  isError?: boolean;
  content: { text: string }[];
}) {
  if (result.isError) throw new Error(result.content[0]?.text);
  return result.structuredContent as Data;
}

describe("work through the tools (US2)", () => {
  it("does the day-to-day work as the person, credited via MCP", async () => {
    const t = await team();
    const { project, columns } = await createProject(t);
    const { accessToken: token } = await connectClient(t.member.cookie);
    const ws = { workspaceId: t.workspaceId };

    const workspaces = data(await callTool(token, "list_workspaces", {}));
    expect((workspaces.items as Data[]).map((w) => w.id)).toEqual([t.workspaceId]);

    const created = data(
      await callTool(token, "create_task", { ...ws, key: project.key, title: "Write the guide" }),
    );
    const ref = (created.task as Data).ref as string;
    const sub = data(
      await callTool(token, "create_task", {
        ...ws,
        key: project.key,
        title: "Outline",
        parent: ref,
      }),
    );
    const got = data(await callTool(token, "get_task", { ...ws, ref }));
    expect((got.task as Data).title).toBe("Write the guide");

    const done = columns.find((c) => c.category === "done") ?? columns[columns.length - 1];
    const moved = data(
      await callTool(token, "move_task", {
        ...ws,
        ref: (sub.task as Data).ref,
        columnId: done?.id,
      }),
    );
    expect((moved.task as Data).columnId).toBe(done?.id);

    await callTool(token, "set_assignees", { ...ws, ref, userIds: [t.admin.id] });
    await callTool(token, "update_task", { ...ws, ref, priority: "high" });
    const comment = data(
      await callTool(token, "create_comment", {
        ...ws,
        ref,
        body: "The screenshots are attached.",
      }),
    );
    const commentId = (comment.comment as Data).id as string;
    await callTool(token, "create_comment", { ...ws, ref, body: "Thanks", parentId: commentId });
    await callTool(token, "add_reaction", { ...ws, commentId, emoji: "👍" });

    const found = data(await callTool(token, "search", { q: "guide priority:high" }));
    expect(
      (found.items as Data[]).map((i) => (i.task as Data | undefined)?.ref ?? i.ref),
    ).toContain(ref);

    // Every change on the task (comments are the task's events) and on the subtask is the
    // member's, via MCP (SC-003).
    const actions: string[] = [];
    for (const subject of [(created.task as Data).id as string, (sub.task as Data).id as string]) {
      const events = await changeEvents(subject);
      expect(events.length, subject).toBeGreaterThan(0);
      for (const e of events) {
        actions.push(e.action);
        expect(e.via).toBe("mcp");
        expect(e.actor_id).toBe(t.member.id);
      }
    }
    expect(actions).toEqual(
      expect.arrayContaining(["task.created", "task.moved", "comment.created"]),
    );

    // The assignee's notification and the task's activity say "via MCP" too.
    await settle();
    const notified = await getDb(env.DB)
      .k.selectFrom("notification as n")
      .innerJoin("notification_event as ne", "ne.notification_id", "n.id")
      .innerJoin("change_event as ce", "ce.id", "ne.change_event_id")
      .select(["ce.via"])
      .where("n.user_id", "=", t.admin.id)
      .execute();
    expect(notified.length).toBeGreaterThan(0);
    expect(new Set(notified.map((n) => n.via))).toEqual(new Set(["mcp"]));
    const timeline = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${ref}/timeline`, { cookie: t.admin.cookie }),
    );
    const entries = ((await timeline.json()) as { items: Data[] }).items;
    expect(entries.length).toBeGreaterThan(0);
    expect(new Set(entries.map((e) => e.via))).toEqual(new Set(["mcp"]));
  });

  it("lists my tasks, filters search and shows a subtask's parents", async () => {
    const t = await team();
    const { project, columns } = await createProject(t);
    const { accessToken: token } = await connectClient(t.member.cookie);
    const ws = { workspaceId: t.workspaceId };
    const parent = data(
      await callTool(token, "create_task", { ...ws, key: project.key, title: "Launch" }),
    ).task as Data;
    const child = data(
      await callTool(token, "create_task", {
        ...ws,
        key: project.key,
        title: "Draft the post",
        parent: parent.ref,
        assigneeIds: [t.member.id],
      }),
    ).task as Data;
    await callTool(token, "create_task", { ...ws, key: project.key, title: "Someone else's" });

    const mine = data(await callTool(token, "list_my_tasks", ws));
    expect((mine.items as Data[]).map((i) => i.ref)).toEqual([child.ref]);

    const column = columns[0];
    const byFilter = data(
      await callTool(token, "search", {
        q: `assignee:me status:"${column?.name}"`,
        workspace: t.workspaceId,
      }),
    );
    expect(
      (byFilter.items as Data[]).map((i) => (i.task as Data | undefined)?.ref ?? i.ref),
    ).toEqual([child.ref]);

    const got = data(await callTool(token, "get_task", { ...ws, ref: child.ref })).task as Data;
    expect((got.ancestors as Data[]).map((a) => a.ref)).toEqual([parent.ref]);
  });

  it("mentions a person with the token the description gives", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Review" });
    const { accessToken: token } = await connectClient(t.member.cookie);
    const res = data(
      await callTool(token, "create_comment", {
        workspaceId: t.workspaceId,
        ref: task.ref,
        body: `Can you look, @[Admin](mention:${t.admin.id})?`,
      }),
    );
    expect((res.comment as Data).mentions).toEqual([t.admin.id]);
  });

  it("restores an archived task but has no way to archive one", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Old" });
    const archived = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`, {
        method: "POST",
        cookie: t.member.cookie,
        body: {},
      }),
    );
    expect(archived.status).toBe(200);
    const { accessToken: token } = await connectClient(t.member.cookie);
    const restored = data(
      await callTool(token, "restore_task", { workspaceId: t.workspaceId, ref: task.ref }),
    );
    expect(restored.restoredCount).toBe(1);
    const unknown = await rpcResult<{ error?: { message: string } }>(
      await call(
        rpc(token, "tools/call", {
          name: "archive_task",
          arguments: { workspaceId: t.workspaceId, ref: task.ref },
        }),
      ),
    );
    expect(unknown.error?.message).toContain("not found");
  });

  it("returns the API's error code and sentence (FR-009)", async () => {
    const t = await team();
    const { accessToken: token } = await connectClient(t.member.cookie);
    const res = await callTool(token, "get_task", { workspaceId: t.workspaceId, ref: "NOPE-1" });
    expect(res.isError).toBe(true);
    expect(res.structuredContent?.code).toBe("NOT_FOUND");
    expect(res.content[0]?.text).toContain("(NOT_FOUND)");
  });

  it("validates arguments against the tool's schema", async () => {
    const t = await team();
    const { accessToken: token } = await connectClient(t.member.cookie);
    const res = await callTool(token, "update_task", {
      workspaceId: t.workspaceId,
      ref: "X-1",
      priority: "extreme",
    });
    expect(res.isError).toBe(true);
  });
});

describe("refusals as in the app (US2 scenarios 3–4, FR-003, FR-005)", () => {
  it("lets a Viewer read but refuses every write", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const { accessToken: token } = await connectClient(t.viewer.cookie);
    const list = await callTool(token, "list_projects", { workspaceId: t.workspaceId });
    expect(list.isError).toBeFalsy();
    const write = await callTool(token, "create_task", {
      workspaceId: t.workspaceId,
      key: project.key,
      title: "No",
    });
    expect(write.isError).toBe(true);
    expect(write.structuredContent?.code).toBe("FORBIDDEN");
  });

  it("applies removal and role changes on the next call", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const { accessToken: token } = await connectClient(t.member.cookie);
    const db = getDb(env.DB).k;
    await db
      .updateTable("member")
      .set({ role: "viewer" })
      .where("userId", "=", t.member.id)
      .where("organizationId", "=", t.workspaceId)
      .execute();
    const write = await callTool(token, "create_task", {
      workspaceId: t.workspaceId,
      key: project.key,
      title: "No",
    });
    expect(write.structuredContent?.code).toBe("FORBIDDEN");
    await db
      .deleteFrom("member")
      .where("userId", "=", t.member.id)
      .where("organizationId", "=", t.workspaceId)
      .execute();
    const read = await callTool(token, "list_projects", { workspaceId: t.workspaceId });
    expect(read.structuredContent?.code).toBe("NOT_FOUND");
  });

  it("treats a deployment admin as an ordinary member (FR-003)", async () => {
    const admin = await signedInUser({ role: "deployment_admin" });
    const mine = await createWorkspace();
    const other = await createWorkspace();
    await addMember(mine.id, admin.id, "member");
    const { accessToken: token } = await connectClient(admin.cookie);
    const workspaces = data(await callTool(token, "list_workspaces", {}));
    expect((workspaces.items as Data[]).map((w) => w.id)).toEqual([mine.id]);
    const res = await callTool(token, "get_workspace", { workspaceId: other.id });
    expect(res.structuredContent?.code).toBe("NOT_FOUND");
  });

  it("never returns another workspace's data (SC-002)", async () => {
    const a = await team();
    const b = await team();
    const { project } = await createProject(b, b.member);
    await createTask(b, project.key, { title: "Secret" }, b.member);
    // Positive control: B's own client finds it, so an empty answer for A means isolation.
    const { accessToken: bToken } = await connectClient(b.member.cookie);
    const theirs = data(await callTool(bToken, "search", { q: "Secret" }));
    expect((theirs.items as Data[]).length).toBe(1);
    const { accessToken: token } = await connectClient(a.member.cookie);
    const res = await callTool(token, "list_projects", { workspaceId: b.workspaceId });
    expect(res.structuredContent?.code).toBe("NOT_FOUND");
    const found = data(await callTool(token, "search", { q: "Secret" }));
    expect(found.items).toEqual([]);
  });

  it("refuses writes in an archived workspace, as the app does", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const { accessToken: token } = await connectClient(t.member.cookie);
    await getDb(env.DB)
      .k.updateTable("organization")
      .set({ archivedAt: Date.now() })
      .where("id", "=", t.workspaceId)
      .execute();
    const res = await callTool(token, "create_task", {
      workspaceId: t.workspaceId,
      key: project.key,
      title: "No",
    });
    expect(res.structuredContent?.code).toBe("WORKSPACE_ARCHIVED");
  });

  it("refuses a closed route even when a call reaches the API (research R4)", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Keep" });
    const { accessToken } = await connectClient(t.member.cookie);
    expect((await call(rpc(accessToken, "tools/list"))).status).toBe(200);
    const posted = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { body: "Mine" },
      }),
    );
    const commentId = ((await posted.json()) as { comment: Data }).comment.id as string;
    const closed: [string, string][] = [
      ["POST", `/api/workspaces/${t.workspaceId}/tasks/${task.ref}/archive`],
      ["DELETE", `/api/workspaces/${t.workspaceId}/comments/${commentId}`],
      ["GET", "/api/admin/users"],
    ];
    for (const [method, path] of closed) {
      const inner = new Request(`${ORIGIN}${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: method === "GET" ? undefined : "{}",
      });
      handOff(inner, {
        userId: t.member.id,
        name: "M",
        email: t.member.email,
        isDeploymentAdmin: false,
        image: null,
        position: null,
        mustChangePassword: false,
        appearance: { theme: "auto", accent: "blue" },
        digest: { frequency: "off", timeZone: null },
        sessionId: "mcp:test",
        mcp: { clientId: "c" },
      });
      const res = await app.fetch(inner, env, {
        waitUntil: () => {},
        passThroughOnException: () => {},
        props: {},
      } as never);
      expect(res.status, path).toBe(403);
      expect(((await res.json()) as Data).code, path).toBe("MCP_NOT_AVAILABLE");
    }
  });
});

describe("budget (spec: the wrapped route plus the token check)", () => {
  it("costs no more than the same request from the app", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Budget" });
    const { accessToken: token } = await connectClient(t.member.cookie);
    const counter = countingD1(env.DB);
    await callWith(req("/api/me", { cookie: t.member.cookie }), { DB: counter.db });
    await callWith(rpc(token, "tools/list"), { DB: counter.db });

    const before = counter.count();
    await callWith(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}`, { cookie: t.member.cookie }),
      {
        DB: counter.db,
      },
    );
    const viaApp = counter.count() - before;

    const start = counter.count();
    await callWith(
      rpc(token, "tools/call", {
        name: "get_task",
        arguments: { workspaceId: t.workspaceId, ref: task.ref },
      }),
      { DB: counter.db },
    );
    const viaMcp = counter.count() - start;
    // The session lookup (1) is replaced by the token check (1); nothing else is added.
    expect(viaMcp).toBeGreaterThan(0);
    expect(viaMcp).toBeLessThanOrEqual(viaApp);
  });
});
