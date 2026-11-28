/**
 * Notifications in the web app (feature 006 contracts/http-api.md, ui-contract.md): the unread
 * count behind the bell, the inbox pages, read states with optimistic updates, settings, and the
 * sentences each notification reads as (spec Communication).
 */
import type {
  NotificationReason,
  NotificationSettings,
  NotificationSettingType,
} from "@ppm/shared";
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import type { TFunction } from "i18next";
import { api, unwrap } from "./api";
import { type SentenceContext, sentencesFor, viaFor } from "./timeline";

type InboxEndpoint = typeof api.api.me.notifications;
export type InboxPage = InferResponseType<InboxEndpoint["$get"], 200>;
export type InboxNotification = InboxPage["items"][number];
export type InboxEvent = InboxNotification["events"][number];

export const notificationKeys = {
  all: ["notifications"] as const,
  count: ["notifications", "count"] as const,
  inbox: (unreadOnly: boolean) => ["notifications", "inbox", unreadOnly] as const,
  settings: ["notifications", "settings"] as const,
};

export const unreadCountQuery = queryOptions({
  queryKey: notificationKeys.count,
  queryFn: () =>
    unwrap<{ unreadCount: number }>(api.api.me.notifications["unread-count"].$get()).then(
      (r) => r.unreadCount,
    ),
});

export const inboxQuery = (unreadOnly: boolean) =>
  infiniteQueryOptions({
    queryKey: notificationKeys.inbox(unreadOnly),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: InboxPage) => last.nextCursor ?? undefined,
    queryFn: ({ pageParam }) =>
      unwrap<InboxPage>(
        api.api.me.notifications.$get({
          query: {
            ...(pageParam ? { cursor: pageParam } : {}),
            ...(unreadOnly ? { unread: "1" } : {}),
          },
        }),
      ),
  });

export const notificationSettingsQuery = queryOptions({
  queryKey: notificationKeys.settings,
  queryFn: () => unwrap<NotificationSettings>(api.api.me["notification-settings"].$get()),
});

/** data-model.md "Browser state": the inbox's "Unread only" switch. */
export const INBOX_UNREAD_KEY = "ppm.inbox.unreadOnly";

export function rememberedUnreadOnly(): boolean {
  try {
    return localStorage.getItem(INBOX_UNREAD_KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberUnreadOnly(on: boolean) {
  try {
    localStorage.setItem(INBOX_UNREAD_KEY, on ? "1" : "0");
  } catch {
    // Not remembering is harmless: the inbox opens showing everything.
  }
}

// ---------------------------------------------------------------------------------------------
// Read states, optimistic (spec "0.1 seconds")

type Inbox = InfiniteData<InboxPage>;

function patchInboxes(
  queryClient: QueryClient,
  change: (n: InboxNotification) => InboxNotification,
) {
  for (const [key, data] of queryClient.getQueriesData<Inbox>({
    queryKey: ["notifications", "inbox"],
  })) {
    if (!data) continue;
    queryClient.setQueryData<Inbox>(key, {
      ...data,
      pages: data.pages.map((p) => ({ ...p, items: p.items.map(change) })),
    });
  }
}

function snapshot(queryClient: QueryClient) {
  const inboxes = queryClient.getQueriesData<Inbox>({ queryKey: ["notifications", "inbox"] });
  const count = queryClient.getQueryData<number>(notificationKeys.count);
  return () => {
    for (const [key, data] of inboxes) queryClient.setQueryData(key, data);
    queryClient.setQueryData(notificationKeys.count, count);
  };
}

/** Marks one notification read or unread at once; goes back if the server refuses. */
export async function setReadOptimistically(
  queryClient: QueryClient,
  notification: Pick<InboxNotification, "id" | "readAt">,
  read: boolean,
): Promise<void> {
  if ((notification.readAt !== null) === read) return;
  await queryClient.cancelQueries({ queryKey: notificationKeys.all });
  const undo = snapshot(queryClient);
  const at = Date.now();
  patchInboxes(queryClient, (n) =>
    n.id === notification.id ? { ...n, readAt: read ? at : null } : n,
  );
  queryClient.setQueryData<number>(notificationKeys.count, (c) =>
    Math.max(0, (c ?? 0) + (read ? -1 : 1)),
  );
  try {
    const action = read ? "read" : "unread";
    const res = await unwrap<{ unreadCount: number }>(
      api.api.me.notifications[":id"][action].$post({ param: { id: notification.id } }),
    );
    queryClient.setQueryData(notificationKeys.count, res.unreadCount);
  } catch (error) {
    undo();
    throw error;
  }
}

export async function readAllOptimistically(queryClient: QueryClient): Promise<void> {
  await queryClient.cancelQueries({ queryKey: notificationKeys.all });
  const undo = snapshot(queryClient);
  const at = Date.now();
  patchInboxes(queryClient, (n) => (n.readAt === null ? { ...n, readAt: at } : n));
  queryClient.setQueryData(notificationKeys.count, 0);
  try {
    await unwrap(api.api.me.notifications["read-all"].$post());
  } catch (error) {
    undo();
    throw error;
  }
  // An "Unread only" list is now empty for real.
  void queryClient.invalidateQueries({ queryKey: notificationKeys.inbox(true) });
}

/** The latest settings write, so an older answer arriving late doesn't overwrite a newer toggle. */
let settingsWrite = 0;

export async function updateSettingOptimistically(
  queryClient: QueryClient,
  type: NotificationSettingType,
  on: boolean,
): Promise<void> {
  const write = ++settingsWrite;
  await queryClient.cancelQueries({ queryKey: notificationKeys.settings });
  const before = queryClient.getQueryData<NotificationSettings>(notificationKeys.settings);
  if (before) queryClient.setQueryData(notificationKeys.settings, { ...before, [type]: on });
  try {
    const next = await unwrap<NotificationSettings>(
      api.api.me["notification-settings"].$put({ json: { [type]: on } }),
    );
    if (write === settingsWrite) queryClient.setQueryData(notificationKeys.settings, next);
  } catch (error) {
    if (before && write === settingsWrite) {
      queryClient.setQueryData(notificationKeys.settings, before);
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------
// Grouping (spec FR-014): by task, groups ordered by their newest notification

export interface InboxGroup {
  taskId: string;
  task: InboxNotification["task"];
  project: InboxNotification["project"];
  workspace: InboxNotification["workspace"];
  items: InboxNotification[];
}

export function groupByTask(items: readonly InboxNotification[]): InboxGroup[] {
  const groups = new Map<string, InboxGroup>();
  for (const n of items) {
    const g = groups.get(n.task.id);
    if (g) g.items.push(n);
    else {
      groups.set(n.task.id, {
        taskId: n.task.id,
        task: n.task,
        project: n.project,
        workspace: n.workspace,
        items: [n],
      });
    }
  }
  const newest = (g: InboxGroup) => Math.max(...g.items.map((i) => i.lastEventAt));
  for (const g of groups.values()) g.items.sort((a, b) => b.lastEventAt - a.lastEventAt);
  return [...groups.values()].sort((a, b) => newest(b) - newest(a));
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

function nameOf(ctx: SentenceContext, id: string, t: TFunction): string {
  return ctx.people[id]?.name ?? t("timeline.someone");
}

/** The words for one covered change. */
export function eventSentence(e: InboxEvent, ctx: SentenceContext): string {
  const { t } = ctx;
  const person = nameOf(ctx, e.actorId, t);
  switch (e.reason as NotificationReason) {
    case "mention":
      return t("notifications.mentioned", { person });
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
  n: Pick<InboxNotification, "kind" | "events" | "actorIds" | "eventCount">,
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

/** "5 min ago" and the like, in the person's language (spec Edge Cases "Clock in the inbox"). */
export function relativeTime(at: number, now: number, language: string): string {
  const rtf = new Intl.RelativeTimeFormat(language, { numeric: "auto", style: "short" });
  // A client clock a little behind the server's must not say "in 4 sec.".
  const seconds = Math.round((Math.min(at, now) - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return rtf.format(seconds, "second");
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), "hour");
  return rtf.format(Math.round(seconds / 86_400), "day");
}
