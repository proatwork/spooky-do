/**
 * Comment writes (feature 004 contracts/http-api.md) with optimistic updates: the person's own
 * comment, edit or deletion shows at once (SC-003) and goes back if the server refuses it. Every
 * cached copy of the task's timeline, and the task's comment count on cards and rows, follows.
 */
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";
import { type TaskDetail, type TaskPage, taskKeys } from "./tasks";
import type { TimelineComment, TimelineEntry, TimelinePage } from "./timeline";
import { timelineKeys } from "./timeline";

export type Comment = TimelineComment;

export function postComment(workspaceId: string, ref: string, body: string) {
  return unwrap<{ comment: Comment; task: { commentCount: number } }>(
    api.api.workspaces[":id"].tasks[":ref"].comments.$post({
      param: { id: workspaceId, ref },
      json: { body },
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
        items: page.items.map((e) =>
          e.comment?.id === commentId ? { ...e, comment: change(e.comment) } : e,
        ),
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
    const saved = await postComment(place.workspaceId, place.ref, body);
    updateComment(queryClient, place, id, () => saved.comment);
    cacheCommentCount(queryClient, place, saved.task.commentCount);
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
    void queryClient.invalidateQueries({
      queryKey: timelineKeys.project(place.workspaceId, place.projectKey),
    });
  } catch (error) {
    restore(queryClient, snapshot);
    throw error;
  }
}
