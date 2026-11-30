/** Feature 004 FR-013, FR-014 and SC-004: every recorded change reads as a plain sentence. */

import { CHANGE_ACTIONS } from "@ppm/shared";
import { describe, expect, it } from "vitest";
import { i18next } from "../src/i18n";
import { historyColumns, type SentenceContext, sentencesFor, viaFor } from "../src/lib/timeline";
import { COLUMNS } from "./support/projects";
import { PEOPLE } from "./support/timeline";

const ctx: SentenceContext = {
  people: { ...PEOPLE, u3: { id: "u3", name: "Cy Dan", image: null, inWorkspace: false } },
  tasks: { t2: { ref: "ONB-2", title: "Set up accounts" } },
  columns: COLUMNS,
  t: i18next.t,
  language: "en",
};

type Changes = Parameters<typeof sentencesFor>[0]["changes"];
const say = (action: string, changes: Changes = {}, actorId = "u1") =>
  sentencesFor({ action, actorId, changes }, ctx);

describe("change sentences", () => {
  it("has a sentence of its own for every recorded action", () => {
    const generic = say("some.future_action")[0];
    expect(generic).toBe("Ana Pop changed this");
    // Payloads that say what changed; an empty one may fall back on purpose.
    const sample: Record<string, Changes> = {
      "task.updated": { priority: "low" },
      "task.assignees_changed": { added: ["u2"], removed: [] },
      "project.updated": { name: "Hiring" },
      "label.attached": { labelId: "l1", name: "Bug", color: "rose" },
      "label.detached": { labelId: "l1", name: "Bug", color: "rose" },
      "project.workflow_changed": { kind: "linked", toTemplateName: "Delivery" },
    };
    for (const action of CHANGE_ACTIONS) {
      const sentences = say(action, sample[action] ?? {});
      expect(sentences.length, action).toBeGreaterThan(0);
      for (const s of sentences) {
        expect(s, action).not.toMatch(/[{}]|undefined|null|timeline\./);
        expect(s.startsWith("Ana Pop "), action).toBe(true);
        // Its own words, not the fallback for actions nobody wrote a sentence for.
        expect(s, action).not.toBe(generic);
      }
    }
  });

  it("tells the task's story", () => {
    expect(say("task.created")).toEqual(["Ana Pop created this task"]);
    expect(say("task.updated", { title: "New", fromTitle: "Old" })).toEqual([
      'Ana Pop renamed this from "Old" to "New"',
    ]);
    expect(say("task.updated", { descriptionChanged: true })).toEqual([
      "Ana Pop edited the description",
    ]);
    expect(say("task.moved", { columnId: "wfc_in_progress", fromColumnId: "wfc_todo" })).toEqual([
      "Ana Pop moved this from To Do to In Progress",
    ]);
    expect(say("task.updated", { priority: "high" }, "u2")).toEqual([
      "Bo Li set the priority to High",
    ]);
    expect(say("task.updated", { priority: "none" })).toEqual(["Ana Pop cleared the priority"]);
    expect(say("task.updated", { dueDate: "2026-12-04" })).toEqual([
      "Ana Pop set the due date to Dec 4",
    ]);
    expect(say("task.updated", { dueDate: null }, "u2")).toEqual(["Bo Li cleared the due date"]);
    expect(say("task.assignees_changed", { added: ["u2"], removed: [] })).toEqual([
      "Ana Pop assigned Bo Li",
    ]);
    expect(say("task.assignees_changed", { added: ["u2", "u3"], removed: ["u1"] })).toEqual([
      "Ana Pop assigned Bo Li and Cy Dan",
      "Ana Pop unassigned Ana Pop",
    ]);
    expect(say("task.reparented", { parentId: "t2", fromParentId: null })).toEqual([
      "Ana Pop moved this under ONB-2 Set up accounts",
    ]);
    expect(say("task.reparented", { parentId: null, fromParentId: "t2" })).toEqual([
      "Ana Pop moved this to the top level",
    ]);
    expect(say("task.archived", { subtreeCount: 2 })).toEqual(["Ana Pop archived this task"]);
    expect(say("task.archived", { archiveRootId: "t2" })).toEqual([
      "Ana Pop archived ONB-2 Set up accounts with its subtasks",
    ]);
    expect(say("task.restored", {})).toEqual(["Ana Pop restored this task"]);
  });

  it("reads older records, made before the before-values were kept", () => {
    expect(say("task.moved", { columnId: "wfc_done", rank: "a0" })).toEqual([
      "Ana Pop moved this to Done",
    ]);
    expect(say("task.updated", { title: "New" })).toEqual(['Ana Pop renamed this to "New"']);
  });

  it("says several changes made at once as several sentences", () => {
    expect(say("task.updated", { title: "New", fromTitle: "Old", priority: "low" })).toEqual([
      'Ana Pop renamed this from "Old" to "New"',
      "Ana Pop set the priority to Low",
    ]);
  });

  it("names people and tasks it can't find without showing codes", () => {
    expect(say("task.created", {}, "gone")).toEqual(["Someone created this task"]);
    expect(say("task.reparented", { parentId: "t9" })).toEqual(["Ana Pop moved this under a task"]);
    expect(say("task.moved", { columnId: "wfc_gone", fromColumnId: "wfc_todo" })).toEqual([
      "Ana Pop moved this from To Do to a column that no longer exists",
    ]);
  });

  it("tells project-level changes", () => {
    expect(say("project.updated", { name: "Hiring" })).toEqual([
      'Ana Pop renamed the project to "Hiring"',
    ]);
    expect(say("project.updated", { showSubtasksOnBoard: true })).toEqual([
      "Ana Pop turned on subtasks on the board",
    ]);
    expect(say("project.archived", { taskCount: 3 })).toEqual(["Ana Pop archived this project"]);
  });

  it("says how a change was made when it wasn't in the app", () => {
    const t = i18next.t;
    expect(viaFor({ via: "app" }, t)).toBeNull();
    expect(viaFor({ via: "api" }, t)).toBe("via the API");
    expect(viaFor({ via: "mcp" }, t)).toBe("via MCP");
    expect(viaFor({ via: "plugin" }, t)).toBe("via a plugin");
  });
});

describe("feature 009 sentences", () => {
  it("name labels as they were", () => {
    expect(say("label.attached", { labelId: "l1", name: "Bug", color: "rose" })).toEqual([
      "Ana Pop added the label Bug",
    ]);
    expect(say("label.detached", { labelId: "l1", name: "Bug", color: "rose" })).toEqual([
      "Ana Pop removed the label Bug",
    ]);
  });

  it("say why a workflow change moved a task", () => {
    expect(
      say("task.moved", {
        columnId: "wfc_done",
        fromColumnId: "wfc_in_progress",
        reason: "removed",
      }),
    ).toEqual(["Ana Pop removed the column In Progress; this task moved to Done"]);
    expect(
      say("task.moved", { columnId: "wfc_done", fromColumnId: "wfc_todo", reason: "linked" }),
    ).toEqual(["Ana Pop changed the project's workflow; this task moved from To Do to Done"]);
    expect(say("task.moved", { columnId: "x", fromColumnId: "y", reason: "detached" })).toEqual([
      "Ana Pop gave this project its own columns",
    ]);
  });

  it("say what happened to the project's workflow", () => {
    expect(say("project.workflow_changed", { kind: "detached" })).toEqual([
      "Ana Pop gave this project its own columns",
    ]);
    expect(say("project.workflow_changed", { kind: "linked", toTemplateName: "Delivery" })).toEqual(
      ["Ana Pop switched this project to the Delivery workflow"],
    );
  });

  it("name columns gone from the project from the page's names", () => {
    const columns = historyColumns(COLUMNS, {
      wfc_todo: { name: "To Do" },
      gone: { name: "Review" },
    });
    expect(columns.map((c) => c.name)).toEqual([...COLUMNS.map((c) => c.name), "Review"]);
    expect(
      sentencesFor(
        {
          action: "task.moved",
          actorId: "u1",
          changes: { columnId: "wfc_done", fromColumnId: "gone" },
        },
        { ...ctx, columns },
      ),
    ).toEqual(["Ana Pop moved this from Review to Done"]);
  });
});
