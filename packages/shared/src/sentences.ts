/**
 * The words for recorded changes and notifications (features 004 and 006 Communication), shared
 * by the web app's timeline and inbox and the server's email digests, so a digest says exactly
 * what the inbox says (feature 007 research R8, FR-016). Keys come from the web catalogue.
 */
import { ACTIVITY_EXCERPT_LENGTH, MENTION_PATTERN } from "./comments";
import type { NotificationReason } from "./notifications";
import type { ChangeAction } from "./projects";

/** "4 Dec" in the person's language, from `YYYY-MM-DD`, without a time-zone shift. */
export function formatDueDate(dueDate: string, locale?: string): string {
  const [y, m, d] = dueDate.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(
    new Date(y, m - 1, d),
  );
}

// ---------------------------------------------------------------------------------------------
// Sentences (spec Communication "Change sentences")

/**
 * The translate function the builders need. The web app passes i18next's typed `t`; the server
 * passes one loaded from the web catalogue, so both read the same words (research R8).
 */
export type Translate = (key: string, options?: Record<string, unknown>) => string;

export interface SentencePerson {
  name: string;
}

export interface SentenceContext {
  people: Readonly<Record<string, SentencePerson>>;
  tasks: Readonly<Record<string, { ref: string; title: string }>>;
  columns: readonly { id: string; name: string }[];
  t: Translate;
  language: string;
}

/** A recorded change as the timeline and the inbox carry it. */
export interface SentenceEntry {
  action: string;
  actorId: string;
  changes: Record<string, unknown>;
}

type Entry = SentenceEntry;
type Sentences = (entry: Entry, ctx: SentenceContext, person: string) => string[];

const str = (value: unknown) => (typeof value === "string" ? value : null);
const ids = (value: unknown) =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

function personName(ctx: SentenceContext, id: string): string {
  return ctx.people[id]?.name ?? ctx.t("timeline.someone");
}

function taskName(ctx: SentenceContext, id: string | null): string {
  const task = id ? ctx.tasks[id] : undefined;
  return task ? `${task.ref} ${task.title}` : ctx.t("timeline.aTask");
}

function columnName(ctx: SentenceContext, id: string | null): string {
  return ctx.columns.find((c) => c.id === id)?.name ?? ctx.t("timeline.unknownColumn");
}

function peopleList(ctx: SentenceContext, list: string[]): string {
  const names = list.map((id) => personName(ctx, id));
  return new Intl.ListFormat(ctx.language, { style: "long", type: "conjunction" }).format(names);
}

/**
 * One builder per recorded action. Typed over every action, so a feature that adds one can't
 * forget its sentence (SC-004).
 */
const SENTENCES: Record<ChangeAction, Sentences> = {
  "task.created": (_e, { t }, person) => [t("timeline.created", { person })],
  "task.updated": ({ changes: c }, { t, language }, person) => {
    const out: string[] = [];
    const title = str(c.title);
    const fromTitle = str(c.fromTitle);
    if (title !== null) {
      out.push(
        fromTitle !== null
          ? t("timeline.renamed", { person, old: fromTitle, new: title })
          : t("timeline.renamedTo", { person, new: title }),
      );
    }
    if (c.descriptionChanged) out.push(t("timeline.description", { person }));
    if (str(c.priority) !== null) {
      out.push(
        c.priority === "none"
          ? t("timeline.priorityCleared", { person })
          : t("timeline.priority", {
              person,
              priority: t(`tasks.priorities.${c.priority as "low"}`),
            }),
      );
    }
    if ("dueDate" in c) {
      const date = str(c.dueDate);
      out.push(
        date === null
          ? t("timeline.dueDateCleared", { person })
          : t("timeline.dueDate", { person, date: formatDueDate(date, language) }),
      );
    }
    return out.length > 0 ? out : [t("timeline.change", { person })];
  },
  "task.moved": ({ changes: c }, ctx, person) => {
    const to = columnName(ctx, str(c.columnId));
    const from = str(c.fromColumnId);
    // Feature 009: moved by a workflow change rather than by hand (research R5).
    switch (c.reason) {
      case "removed":
        return [ctx.t("timeline.columnRemoved", { person, column: columnName(ctx, from), to })];
      case "detached":
        return [ctx.t("timeline.workflowDetached", { person })];
      case "linked":
        return [ctx.t("timeline.workflowLinked", { person, from: columnName(ctx, from), to })];
    }
    return [
      from === null
        ? ctx.t("timeline.movedTo", { person, to })
        : ctx.t("timeline.moved", { person, from: columnName(ctx, from), to }),
    ];
  },
  "task.reparented": ({ changes: c }, ctx, person) => {
    const parent = str(c.parentId);
    return [
      parent === null
        ? ctx.t("timeline.topLevel", { person })
        : ctx.t("timeline.reparented", { person, task: taskName(ctx, parent) }),
    ];
  },
  "task.archived": ({ changes: c }, ctx, person) => {
    const root = str(c.archiveRootId);
    return [
      root === null
        ? ctx.t("timeline.archived", { person })
        : ctx.t("timeline.archivedWith", { person, task: taskName(ctx, root) }),
    ];
  },
  // A subtask restored with its parent says the same; the parent's own entry names it.
  "task.restored": (_e, { t }, person) => [t("timeline.restored", { person })],
  "task.assignees_changed": ({ changes: c }, ctx, person) => {
    const out: string[] = [];
    const added = ids(c.added);
    const removed = ids(c.removed);
    if (added.length > 0)
      out.push(ctx.t("timeline.assigned", { person, people: peopleList(ctx, added) }));
    if (removed.length > 0) {
      out.push(ctx.t("timeline.unassigned", { person, people: peopleList(ctx, removed) }));
    }
    return out.length > 0 ? out : [ctx.t("timeline.change", { person })];
  },
  "comment.created": (_e, { t }, person) => [t("timeline.commented", { person })],
  "comment.edited": (_e, { t }, person) => [t("timeline.commentEdited", { person })],
  "comment.deleted": (_e, { t }, person) => [t("timeline.commentDeleted", { person })],
  // Never listed (feature 006 research R11); worded anyway so no action is left without words.
  "task.followed": (_e, { t }, person) => [t("timeline.followed", { person })],
  "task.unfollowed": (_e, { t }, person) => [t("timeline.unfollowed", { person })],
  "project.created": (_e, { t }, person) => [t("timeline.projectCreated", { person })],
  "project.updated": ({ changes: c }, { t }, person) => {
    const out: string[] = [];
    const name = str(c.name);
    if (name !== null) out.push(t("timeline.projectRenamed", { person, name }));
    if ("description" in c) out.push(t("timeline.projectDescription", { person }));
    if (typeof c.showSubtasksOnBoard === "boolean") {
      out.push(
        t(
          c.showSubtasksOnBoard
            ? "timeline.projectSubtasksShown"
            : "timeline.projectSubtasksHidden",
          {
            person,
          },
        ),
      );
    }
    return out.length > 0 ? out : [t("timeline.change", { person })];
  },
  "project.archived": (_e, { t }, person) => [t("timeline.projectArchived", { person })],
  // Feature 009: the label's name and the template's name as they were (research R1, R10).
  "label.attached": ({ changes: c }, { t }, person) => [
    t("timeline.labelAdded", { person, label: str(c.name) ?? "" }),
  ],
  "label.detached": ({ changes: c }, { t }, person) => [
    t("timeline.labelRemoved", { person, label: str(c.name) ?? "" }),
  ],
  "project.workflow_changed": ({ changes: c }, { t }, person) => [
    c.kind === "detached"
      ? t("timeline.projectDetached", { person })
      : t("timeline.projectLinked", { person, template: str(c.toTemplateName) ?? "" }),
  ],
  "project.restored": (_e, { t }, person) => [t("timeline.projectRestored", { person })],
  // Feature 008: the file's name as it was, so the sentence outlives the file (research R10).
  "attachment.added": ({ changes: c }, { t }, person) => [
    t("timeline.attached", { person, name: str(c.name) ?? "" }),
  ],
  "attachment.removed": ({ changes: c }, { t }, person) => [
    t("timeline.fileRemoved", { person, name: str(c.name) ?? "" }),
  ],
  "comment.resolved": (_e, { t }, person) => [t("timeline.threadResolved", { person })],
  "comment.reopened": (_e, { t }, person) => [t("timeline.threadReopened", { person })],
};

/** The plain sentences for a recorded change, each naming who did it (FR-013). */
export function sentencesFor(entry: Entry, ctx: SentenceContext): string[] {
  const person = personName(ctx, entry.actorId);
  const build = SENTENCES[entry.action as ChangeAction];
  return build ? build(entry, ctx, person) : [ctx.t("timeline.change", { person })];
}

/** "via the API", "via MCP" or "via a plugin"; nothing for the app itself (FR-014). */
export function viaFor(entry: { via: string }, t: Translate): string | null {
  return entry.via === "app" ? null : t(`timeline.via.${entry.via}`);
}

/** A cut-off mention token at the end of an excerpt, e.g. `@[Ana Po`. */
const PARTIAL_MENTION = /@\[[^\]\n]*(\]\([^)\s]*)?$/;

/**
 * A comment's start as plain text for the project's activity (FR-018): mentions read as
 * "@{current name}", and a cut-off one is dropped. "…" when the comment goes on.
 */
export function excerptText(
  excerpt: string,
  people: Readonly<Record<string, SentencePerson>>,
): string {
  const cut = [...excerpt].length >= ACTIVITY_EXCERPT_LENGTH;
  const whole = cut ? excerpt.replace(PARTIAL_MENTION, "") : excerpt;
  const text = whole.replace(MENTION_PATTERN, (_m, label: string, id: string) => {
    return `@${people[id]?.name ?? label}`;
  });
  return cut ? `${text.trimEnd()}…` : text;
}

/** One covered change of a notification (feature 006 contracts "NotificationEvent"). */
export interface SentenceEvent extends SentenceEntry {
  reason: string;
  via: string;
}

// ---------------------------------------------------------------------------------------------
// Sentences (spec Communication)

export interface NotificationText {
  /** The headline: who did what. */
  summary: string;
  /** Each covered change in the timeline's words, for a merged notification's disclosure. */
  details: string[];
  /** "via the API" and the like, when every change came that way. */
  via: string | null;
}

function nameOf(ctx: SentenceContext, id: string, t: Translate): string {
  return ctx.people[id]?.name ?? t("timeline.someone");
}

/** The words for one covered change. */
export function eventSentence(e: SentenceEvent, ctx: SentenceContext): string {
  const { t } = ctx;
  const person = nameOf(ctx, e.actorId, t);
  switch (e.reason as NotificationReason) {
    case "mention":
      return t("notifications.mentioned", { person });
    case "reply":
      return t("notifications.replied", { person });
    case "assigned":
      return t("notifications.assigned", { person });
    case "unassigned":
      return t("notifications.unassigned", { person });
    default: {
      // A `task.updated` that changed priority and due date at once is two notification events,
      // one per reason; each reads as the sentence for its own field.
      const only: Record<string, string> = { priority: "priority", due_date: "dueDate" };
      const field = only[e.reason];
      const value = field ? e.changes[field] : undefined;
      const changes =
        e.action === "task.updated" && field && value !== undefined
          ? { [field]: value }
          : e.changes;
      return sentencesFor({ ...e, changes }, ctx)[0] ?? t("timeline.change", { person });
    }
  }
}

export function describeNotification(
  n: {
    kind: string;
    events: readonly SentenceEvent[];
    actorIds: readonly string[];
    eventCount: number;
  },
  ctx: SentenceContext,
): NotificationText {
  const { t } = ctx;
  const details = n.events.map((e) => eventSentence(e, ctx));
  const vias = new Set(n.events.map((e) => viaFor(e, t)));
  const via = vias.size === 1 ? ([...vias][0] ?? null) : null;
  const first = n.actorIds[0] ?? n.events[0]?.actorId ?? "";
  const person = nameOf(ctx, first, t);

  if (n.eventCount <= 1) return { summary: details[0] ?? "", details: [], via };

  if (n.kind === "direct") {
    const reasons = new Set(n.events.map((e) => e.reason));
    if (reasons.size === 1 && reasons.has("mention") && n.actorIds.length === 1) {
      return {
        summary: t("notifications.mentionedTimes", { person, count: n.eventCount }),
        details,
        via,
      };
    }
    const sequence = n.events.map((e) => e.reason).join(",");
    if (sequence === "assigned,unassigned" && n.actorIds.length === 1) {
      return { summary: t("notifications.assignedThenUnassigned", { person }), details: [], via };
    }
  }
  const others = n.actorIds.length - 1;
  const summary =
    others <= 0
      ? t("notifications.changes", { person, count: n.eventCount })
      : t("notifications.changesOthers", {
          person,
          others: t("notifications.others", { count: others }),
          count: n.eventCount,
        });
  return { summary, details, via };
}
