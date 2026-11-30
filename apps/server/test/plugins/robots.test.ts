/**
 * Feature 011 T007 (research R3): a plugin's robot member acts like a member but isn't a person.
 * It never follows tasks or gets notifications, has digests off, isn't found by `assignee:`,
 * isn't listed or managed among the deployment's users, and can't be added to other workspaces.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, json, req, signedInUser } from "../support/fixtures";
import { notificationsOf, settle } from "../support/notifications";
import { asPlugin, grantAllScopes, installSample, tokenFor } from "../support/plugins";
import { createProject, createTask, team } from "../support/projects";

async function follows(userId: string) {
  const row = await env.DB.prepare("select count(*) as n from task_follow where user_id = ?")
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

describe("robot members (T007)", () => {
  it("never follow tasks or get notifications, even when assigned or mentioned", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Robots" });
    const installation = await installSample(t);
    const robot = installation.robot.userId;
    await grantAllScopes(installation.id);
    // The robot comments (which follows a person), and a person assigns it.
    const commented = await call(
      asPlugin(
        await tokenFor(installation.id),
        `/api/workspaces/${t.workspaceId}/tasks/${task.ref}/comments`,
        {
          method: "POST",
          body: { body: "From the plugin" },
        },
      ),
    );
    expect(commented.status).toBe(201);
    const assigned = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/assignees`, {
        method: "PUT",
        cookie: t.member.cookie,
        body: { userIds: [robot] },
      }),
    );
    expect(assigned.status).toBe(200);
    await settle();
    expect(await follows(robot)).toBe(0);
    expect(await notificationsOf(robot)).toEqual([]);
  });

  it("has digests off", async () => {
    const t = await team();
    const installation = await installSample(t);
    const row = await env.DB.prepare('select digestFrequency from "user" where id = ?')
      .bind(installation.robot.userId)
      .first<{ digestFrequency: string }>();
    expect(row?.digestFrequency).toBe("off");
  });

  it("isn't a person to the assignee: filter", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Assigned to a robot" });
    const installation = await installSample(t);
    await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/assignees`, {
        method: "PUT",
        cookie: t.member.cookie,
        body: { userIds: [installation.robot.userId] },
      }),
    );
    const res = await call(
      req(
        `/api/search?${new URLSearchParams({ q: "assignee:sample", workspace: t.workspaceId })}`,
        {
          cookie: t.member.cookie,
        },
      ),
    );
    const page = await json<{ items: unknown[]; problems: { code: string }[] }>(res);
    expect(page.items).toEqual([]);
    expect(page.problems.map((p) => p.code)).toEqual(["unknown_person"]);
  });

  it("is left out of the deployment's users and their admin actions", async () => {
    const t = await team();
    const installation = await installSample(t);
    const da = await signedInUser({ role: "deployment_admin" });
    const users = await json<{ users: { id: string }[] }>(
      await call(req("/api/admin/users?query=plugins.invalid", { cookie: da.cookie })),
    );
    expect(users.users).toEqual([]);
    const deactivate = await call(
      req(`/api/admin/users/${installation.robot.userId}/deactivate`, {
        method: "POST",
        cookie: da.cookie,
        body: {},
      }),
    );
    expect(deactivate.status).toBe(404);
    // Nor can it be added to another workspace as a member.
    const other = await team();
    await call(req(`/api/workspaces/${other.workspaceId}`, { cookie: da.cookie }));
    const added = await call(
      req(`/api/workspaces/${other.workspaceId}/members`, {
        method: "POST",
        cookie: da.cookie,
        body: { userId: installation.robot.userId, role: "admin" },
      }),
    );
    expect(added.status).toBe(404);
  });
});
