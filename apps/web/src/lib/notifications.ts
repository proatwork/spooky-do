/**
 * Notifications in the web app (feature 006 contracts/http-api.md, ui-contract.md): the unread
 * count behind the bell, the inbox pages, read states with optimistic updates, settings, and the
 * sentences each notification reads as (spec Communication).
 */
import {
  type EmailSettings,
  type EmailSettingType,
  type NotificationSettings,
  type NotificationSettingType,
  type NotificationText,
  describeNotification as sharedDescribeNotification,
  eventSentence as sharedEventSentence,
} from "@ppm/shared";
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { api, unwrap } from "./api";
import { type SentenceContext, sharedContext } from "./timeline";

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
  queryFn: () => unwrap<SettingsWithEmail>(api.api.me["notification-settings"].$get()),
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

/** 006's in-app choices with feature 007's email column. */
export type SettingsWithEmail = NotificationSettings & { email: EmailSettings };

export async function updateSettingOptimistically(
  queryClient: QueryClient,
  type: NotificationSettingType,
  on: boolean,
): Promise<void> {
  return writeSettings(queryClient, (s) => ({ ...s, [type]: on }), { [type]: on });
}

/** Feature 007: one type's email choice (FR-011). */
export async function updateEmailSettingOptimistically(
  queryClient: QueryClient,
  type: EmailSettingType,
  on: boolean,
): Promise<void> {
  return writeSettings(queryClient, (s) => ({ ...s, email: { ...s.email, [type]: on } }), {
    email: { [type]: on },
  });
}

async function writeSettings(
  queryClient: QueryClient,
  change: (s: SettingsWithEmail) => SettingsWithEmail,
  json: Record<string, boolean | Partial<EmailSettings>>,
): Promise<void> {
  const write = ++settingsWrite;
  await queryClient.cancelQueries({ queryKey: notificationKeys.settings });
  const before = queryClient.getQueryData<SettingsWithEmail>(notificationKeys.settings);
  if (before) queryClient.setQueryData(notificationKeys.settings, change(before));
  try {
    const next = await unwrap<SettingsWithEmail>(
      api.api.me["notification-settings"].$put({ json }),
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
// Sentences (spec Communication): built in @ppm/shared (feature 007 research R8).

export type { NotificationText };

/** The words for one covered change. */
export function eventSentence(e: InboxEvent, ctx: SentenceContext): string {
  return sharedEventSentence(e, sharedContext(ctx));
}

export function describeNotification(
  n: Pick<InboxNotification, "kind" | "events" | "actorIds" | "eventCount">,
  ctx: SentenceContext,
): NotificationText {
  return sharedDescribeNotification(n, sharedContext(ctx));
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
