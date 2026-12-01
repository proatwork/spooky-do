/**
 * Projects and tasks (feature 003 data-model.md). These lists are the one source of truth: the
 * migration's CHECK lists are tested against them, and the server and web app validate with them.
 */
import { z } from "zod";

/** data-model.md `workflow_column.category` and `task.status_category`. */
export const STATUS_CATEGORIES = ["backlog", "todo", "in_progress", "done", "cancelled"] as const;
export type StatusCategory = (typeof STATUS_CATEGORIES)[number];
/** Categories that count as finished for progress and open-task counts (spec FR-017). */
export const DONE_CATEGORIES: readonly StatusCategory[] = ["done", "cancelled"];
export const isDoneCategory = (category: StatusCategory) => DONE_CATEGORIES.includes(category);

/** data-model.md `task.priority`. */
export const PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const prioritySchema = z.enum(PRIORITIES);

/** data-model.md `task.depth`: a top-level task plus 4 levels of subtasks (constitution XII). */
export const MAX_DEPTH = 5;

/**
 * data-model.md `change_event.action`. Not a CHECK in the migration: the list grows with every
 * feature (research R8), so the repository validates against this list instead.
 */
export const CHANGE_ACTIONS = [
  "project.created",
  "project.updated",
  "project.archived",
  "project.restored",
  "task.created",
  "task.updated",
  "task.moved",
  "task.reparented",
  "task.archived",
  "task.restored",
  "task.assignees_changed",
  // Feature 004: recorded on the task the comment belongs to (research R2).
  "comment.created",
  "comment.edited",
  "comment.deleted",
  // Feature 006: manual follow and unfollow (research R11). Not listed in timelines or activity.
  "task.followed",
  "task.unfollowed",
  // Feature 009 (data-model.md "change_event").
  "label.attached",
  "label.detached",
  "project.workflow_changed",
  // Feature 008 research R10: files on a task and its comments (listed), and resolving a thread
  // (not listed: the thread itself shows it).
  "attachment.added",
  "attachment.removed",
  "comment.resolved",
  "comment.reopened",
] as const;
export type ChangeAction = (typeof CHANGE_ACTIONS)[number];

/** data-model.md `change_event.via`. */
export const CHANGE_VIA = ["app", "api", "mcp", "plugin"] as const;
export type ChangeVia = (typeof CHANGE_VIA)[number];

/** data-model.md `change_event.subject_type`. */
export const CHANGE_SUBJECTS = ["project", "task"] as const;
export type ChangeSubject = (typeof CHANGE_SUBJECTS)[number];

/** data-model.md `project.key`: 2–6 capital letters or digits, starting with a letter. */
export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/;
export const projectKeySchema = z.string().trim().regex(PROJECT_KEY_PATTERN, {
  error: "PROJECT_KEY_INVALID",
});

/** data-model.md `project.name`. */
export const MAX_PROJECT_NAME_LENGTH = 80;
export const projectNameSchema = z.string().trim().min(1).max(MAX_PROJECT_NAME_LENGTH);

/** data-model.md `project.description`. */
export const MAX_PROJECT_DESCRIPTION_LENGTH = 2_000;
export const projectDescriptionSchema = z.string().trim().max(MAX_PROJECT_DESCRIPTION_LENGTH);

/** data-model.md `task.title`. */
export const MAX_TASK_TITLE_LENGTH = 300;
export const taskTitleSchema = z.string().trim().min(1).max(MAX_TASK_TITLE_LENGTH);

/** data-model.md `task.description` (Markdown). */
export const MAX_TASK_DESCRIPTION_LENGTH = 50_000;
export const taskDescriptionSchema = z.string().max(MAX_TASK_DESCRIPTION_LENGTH);

/** data-model.md `task.due_date`: a calendar date, `YYYY-MM-DD`, that really exists. */
export const dueDateSchema = z.iso.date();

/** A task reference such as `ENG-42`. Case-insensitive on input, always returned upper-case. */
const TASK_REF_PATTERN = /^([A-Za-z][A-Za-z0-9]{1,5})-([1-9][0-9]{0,8})$/;

export interface TaskRef {
  key: string;
  number: number;
}

export function parseTaskRef(ref: string): TaskRef | null {
  const match = TASK_REF_PATTERN.exec(ref.trim());
  if (!match) return null;
  return { key: (match[1] as string).toUpperCase(), number: Number(match[2]) };
}

export function formatTaskRef(key: string, number: number): string {
  return `${key}-${number}`;
}

export const taskRefSchema = z
  .string()
  .refine((value) => parseTaskRef(value) !== null, { error: "TASK_REF_INVALID" });
