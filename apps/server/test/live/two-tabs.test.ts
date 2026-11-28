/** Two tabs of one browser share a session: both get notification pushes (feature 006 US4). */
import { expect, it } from "vitest";
import { comment, mention } from "../support/comments";
import { openLive } from "../support/live";
import { settle } from "../support/notifications";
import { createProject, createTask, team } from "../support/projects";

it("delivers NOTIFICATIONS_CHANGED to every socket of the same session", async () => {
  const t = await team();
  const { project } = await createProject(t);
  const task = await createTask(t, project.key, { title: "Tabs" });
  await settle();
  const one = await openLive(t.admin.cookie);
  const two = await openLive(t.admin.cookie);
  await comment(t, task.ref, `Hi ${mention(t.admin)}`);
  await settle();
  for (const s of [one, two]) {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && !s.messages.some((m) => m.type === "NOTIFICATIONS_CHANGED")) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(s.messages.map((m) => m.type)).toContain("NOTIFICATIONS_CHANGED");
  }
});
