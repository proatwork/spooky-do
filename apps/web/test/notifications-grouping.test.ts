/** Feature 006: inbox grouping (FR-014) and My tasks grouping and overdue marking (FR-026, FR-027). */
import { describe, expect, it } from "vitest";
import { groupByProject, isOverdue, localToday } from "../src/lib/my-tasks";
import { groupByTask } from "../src/lib/notifications";
import { notification } from "./support/notifications";

const onTask = (id: string, lastEventAt: number) =>
  notification({
    lastEventAt,
    task: { id, ref: `ONB-${id}`, number: 1, title: id, archived: false },
  });

describe("groupByTask", () => {
  it("groups by task, groups by their newest notification, newest first within a group", () => {
    const groups = groupByTask([onTask("a", 5), onTask("b", 9), onTask("a", 7), onTask("c", 1)]);
    expect(groups.map((g) => g.taskId)).toEqual(["b", "a", "c"]);
    expect(groups[1]?.items.map((n) => n.lastEventAt)).toEqual([7, 5]);
  });
});

describe("my tasks helpers", () => {
  const task = (key: string, name: string, ref: string) =>
    ({ project: { key, name }, ref }) as Parameters<typeof groupByProject>[0][number];

  it("groups by project name, keeping the server's order inside", () => {
    const groups = groupByProject(
      [
        task("ZED", "Zebra", "ZED-2"),
        task("ONB", "Onboarding", "ONB-3"),
        task("ZED", "Zebra", "ZED-1"),
      ],
      "en",
    );
    expect(groups.map((g) => [g.project.name, g.items.map((i) => i.ref)])).toEqual([
      ["Onboarding", ["ONB-3"]],
      ["Zebra", ["ZED-2", "ZED-1"]],
    ]);
  });

  it("marks only past dates overdue", () => {
    expect(isOverdue("2026-11-27", "2026-11-28")).toBe(true);
    expect(isOverdue("2026-11-28", "2026-11-28")).toBe(false);
    expect(isOverdue(null, "2026-11-28")).toBe(false);
    expect(localToday(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});
