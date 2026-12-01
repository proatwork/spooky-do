/**
 * Comment writes (feature 004 contracts/http-api.md) with optimistic updates: the person's own
 * comment, edit or deletion shows at once (SC-003) and goes back if the server refuses it. Every
 * cached copy of the task's timeline, and the task's comment count on cards and rows, follows.
 */
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";
import { attachmentKeys } from "./attachments";
import { type TaskDetail, type TaskPage, taskKeys } from "./tasks";
import type { TimelineComment, TimelineEntry, TimelinePage } from "./timeline";
import { timelineKeys } from "./timeline";

export type Comment = TimelineComment;

/** Text as a Markdown quote, for "Quote" (feature 008 FR-014), with a blank line after it. */
export function quoteMarkdown(text: string): string {
  const lines = text.trim().split(/\r?\n/);
  return `${lines.map((line) => (line ? `> ${line}` : ">")).join("\n")}\n\n`;
}

export function postComment(
  workspaceId: string,
  ref: string,
  body: string,
  attachmentIds: readonly string[] = [],
  parentId: string | null = null,
) {
  return unwrap<{ comment: Comment; task: { commentCount: number } }>(
    api.api.workspaces[":id"].tasks[":ref"].comments.$post({
      param: { id: workspaceId, ref },
      json: {
        body,
        ...(attachmentIds.length > 0 ? { attachmentIds: [...attachmentIds] } : {}),
        ...(parentId ? { parentId } : {}),
      },
    }),
  );
}

export function patchComment(workspaceId: string, commentId: string, body: string) {
  return unwrap<{ comment: Comment }>(
    api.api.workspaces[":id"].comments[":commentId"].$patch({
      param: { id: workspaceId, commentId },
      json: { body },
    }),
  );
}

export function removeComment(workspaceId: string, commentId: string) {
  return unwrap<{ comment: Comment; task: { commentCount: number } }>(
    api.api.workspaces[":id"].comments[":commentId"].$delete({
      param: { id: workspaceId, commentId },
    }),
  );
}

/** Where a comment lives in the cache: its workspace, project and task. */
export interface CommentPlace {
  workspaceId: string;
  projectKey: string;
  ref: string;
}

type Timeline = InfiniteData<TimelinePage>;
type Snapshot = [readonly unknown[], Timeline | undefined][];

/** Every cached page set of this task's timeline (each filter has its own). */
function timelines(queryClient: QueryClient, place: CommentPlace): Snapshot {
  return queryClient.getQueriesData<Timeline>({
    queryKey: timelineKeys.task(place.workspaceId, place.ref),
  });
}

function restore(queryClient: QueryClient, snapshot: Snapshot) {
  for (const [key, data] of snapshot) queryClient.setQueryData(key, data);
}

/** Applies `change` to the comment `commentId` wherever this task's timeline holds it. */
function updateComment(
  queryClient: QueryClient,
  place: CommentPlace,
  commentId: string,
  change: (comment: Comment) => Comment,
) {
  for (const [key, data] of timelines(queryClient, place)) {
    if (!data) continue;
    queryClient.setQueryData<Timeline>(key, {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        items: page.items.map((e) => {
          const own =
            e.comment?.id === commentId && e.comment ? { comment: change(e.comment) } : {};
          // A reply lives under its thread (feature 008 research R6).
          const replies = e.replies?.some((r) => r.comment?.id === commentId)
            ? {
                replies: e.replies.map((r) =>
                  r.comment?.id === commentId ? { ...r, comment: change(r.comment) } : r,
                ),
              }
            : {};
          return { ...e, ...own, ...replies };
        }),
      })),
    });
  }
}

/** The task's count on its own page and on every loaded card and row (FR-007). */
export function cacheCommentCount(
  queryClient: QueryClient,
  place: CommentPlace,
  commentCount: number,
) {
  const ref = place.ref.toUpperCase();
  queryClient.setQueryData<TaskDetail>(taskKeys.one(place.workspaceId, ref), (old) =>
    old ? { ...old, task: { ...old.task, commentCount } } : old,
  );
  for (const [key, data] of queryClient.getQueriesData<InfiniteData<TaskPage>>({
    queryKey: taskKeys.project(place.workspaceId, place.projectKey),
  })) {
    if (!data?.pages.every((p) => Array.isArray(p.items))) continue;
    queryClient.setQueryData<InfiniteData<TaskPage>>(key, {
      ...data,
      pages: data.pages.map((p) => ({
        ...p,
        items: p.items.map((i) => (i.ref === ref ? { ...i, commentCount } : i)),
      })),
    });
  }
}

let pendingSeq = 0;

/** The id of an entry shown before the server has answered. */
export const isPending = (entry: Pick<TimelineEntry, "id">) => entry.id.startsWith("pending:");

/**
 * Posts a comment, showing it at the end of the timeline at once. Rejects (with the timeline as
 * it was) when the server refuses, so the composer can put the text back.
 */
export async function createCommentOptimistically(
  queryClient: QueryClient,
  place: CommentPlace,
  author: { id: string; name: string; image: string | null },
  body: string,
  /** The comment box's drafts the comment claims (feature 008 research R5). */
  attachmentIds: readonly string[] = [],
): Promise<Comment> {
  await queryClient.cancelQueries({ queryKey: timelineKeys.task(place.workspaceId, place.ref) });
  const snapshot = timelines(queryClient, place);
  const id = `pending:${++pendingSeq}`;
  const now = Date.now();
  const entry: TimelineEntry = {
    id,
    sequence: Number.MAX_SAFE_INTEGER,
    at: now,
    kind: "comment",
    action: "comment.created",
    actorId: author.id,
    via: "app",
    changes: {},
    comment: {
      id,
      taskId: "",
      authorId: author.id,
      body: body.trim(),
      createdAt: now,
      editedAt: null,
      deletedAt: null,
      deletedBy: null,
      mentions: [],
      attachmentIds: [...attachmentIds],
      parentId: null,
      resolved: null,
      reactions: [],
    },
  };
  for (const [key, data] of snapshot) {
    if (!data || data.pages.length === 0) continue;
    const [first, ...rest] = data.pages as [TimelinePage, ...TimelinePage[]];
    queryClient.setQueryData<Timeline>(key, {
      ...data,
      pages: [
        {
          ...first,
          items: [entry, ...first.items],
          people: { ...first.people, [author.id]: { ...author, inWorkspace: true } },
        },
        ...rest,
      ],
    });
  }
  try {
    const saved = await postComment(place.workspaceId, place.ref, body, attachmentIds);
    updateComment(queryClient, place, id, () => saved.comment);
    cacheCommentCount(queryClient, place, saved.task.commentCount);
    // Claimed drafts are the comment's files now (feature 008 research R5).
    if (attachmentIds.length > 0) refreshFiles(queryClient, place);
    void queryClient.invalidateQueries({
      queryKey: timelineKeys.task(place.workspaceId, place.ref),
    });
    void queryClient.invalidateQueries({
      queryKey: timelineKeys.project(place.workspaceId, place.projectKey),
    });
    return saved.comment;
  } catch (error) {
    restore(queryClient, snapshot);
    throw error;
  }
}

/** Adds or removes the person's reaction (feature 008 FR-015), then shows the comment's new set. */
export async function reactToComment(
  queryClient: QueryClient,
  place: CommentPlace,
  commentId: string,
  emoji: string,
  on: boolean,
): Promise<void> {
  const route = api.api.workspaces[":id"].comments[":commentId"].reactions[":emoji"];
  const param = { id: place.workspaceId, commentId, emoji };
  const { reactions } = await unwrap<{ reactions: Comment["reactions"] }>(
    on ? route.$put({ param }) : route.$delete({ param }),
  );
  updateComment(queryClient, place, commentId, (c) => ({ ...c, reactions }));
}

/** Resolves (`on`) or reopens a thread (feature 008 FR-016), then shows its new state. */
export async function resolveThread(
  queryClient: QueryClient,
  place: CommentPlace,
  commentId: string,
  on: boolean,
): Promise<void> {
  const route = api.api.workspaces[":id"].comments[":commentId"].resolved;
  const param = { id: place.workspaceId, commentId };
  const { comment } = await unwrap<{ comment: Comment }>(
    on ? route.$put({ param }) : route.$delete({ param }),
  );
  updateComment(queryClient, place, commentId, (c) => ({ ...c, resolved: comment.resolved }));
}

/**
 * Posts a reply under a thread (feature 008 FR-013). Not shown ahead of the server: the thread
 * reloads with it, a moment later, in its place among the replies.
 */
export async function createReply(
  queryClient: QueryClient,
  place: CommentPlace,
  parentId: string,
  body: string,
  attachmentIds: readonly string[] = [],
): Promise<Comment> {
  const saved = await postComment(place.workspaceId, place.ref, body, attachmentIds, parentId);
  cacheCommentCount(queryClient, place, saved.task.commentCount);
  if (attachmentIds.length > 0) refreshFiles(queryClient, place);
  await queryClient.invalidateQueries({
    queryKey: timelineKeys.task(place.workspaceId, place.ref),
  });
  void queryClient.invalidateQueries({
    queryKey: timelineKeys.project(place.workspaceId, place.projectKey),
  });
  return saved.comment;
}

function refreshFiles(queryClient: QueryClient, place: CommentPlace) {
  void queryClient.invalidateQueries({
    queryKey: attachmentKeys.task(place.workspaceId, place.ref),
  });
}

/** Saves an edit, showing the new text at once and the old one again if it fails. */
export async function editCommentOptimistically(
  queryClient: QueryClient,
  place: CommentPlace,
  commentId: string,
  body: string,
): Promise<Comment> {
  // A refetch already on its way would bring back the state from before this change.
  await queryClient.cancelQueries({ queryKey: timelineKeys.task(place.workspaceId, place.ref) });
  const snapshot = timelines(queryClient, place);
  updateComment(queryClient, place, commentId, (c) => ({
    ...c,
    body: body.trim(),
    editedAt: Date.now(),
  }));
  try {
    const saved = await patchComment(place.workspaceId, commentId, body);
    updateComment(queryClient, place, commentId, () => saved.comment);
    void queryClient.invalidateQueries({
      queryKey: timelineKeys.project(place.workspaceId, place.projectKey),
    });
    return saved.comment;
  } catch (error) {
    restore(queryClient, snapshot);
    throw error;
  }
}

/** Deletes a comment, showing the placeholder at once and the comment again if it fails. */
export async function deleteCommentOptimistically(
  queryClient: QueryClient,
  place: CommentPlace,
  commentId: string,
  by: string,
): Promise<void> {
  // A refetch already on its way would bring back the state from before this change.
  await queryClient.cancelQueries({ queryKey: timelineKeys.task(place.workspaceId, place.ref) });
  const snapshot = timelines(queryClient, place);
  updateComment(queryClient, place, commentId, (c) => ({
    ...c,
    body: null,
    mentions: [],
    deletedAt: Date.now(),
    deletedBy: by,
  }));
  try {
    const saved = await removeComment(place.workspaceId, commentId);
    updateComment(queryClient, place, commentId, () => saved.comment);
    cacheCommentCount(queryClient, place, saved.task.commentCount);
    // Its files went with it (feature 008 FR-007).
    refreshFiles(queryClient, place);
    void queryClient.invalidateQueries({
      queryKey: timelineKeys.project(place.workspaceId, place.projectKey),
    });
  } catch (error) {
    restore(queryClient, snapshot);
    throw error;
  }
}
