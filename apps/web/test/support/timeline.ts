/** Feature 004 web test fixtures: timeline entries and pages as the API returns them. */

export const PEOPLE = {
  u1: { id: "u1", name: "Ana Pop", image: null, inWorkspace: true },
  u2: { id: "u2", name: "Bo Li", image: null, inWorkspace: true },
};

let seq = 100;

export function changeEntry(
  action: string,
  changes: Record<string, unknown> = {},
  overrides: Record<string, unknown> = {},
) {
  seq++;
  return {
    id: `e${seq}`,
    sequence: seq,
    at: Date.UTC(2026, 10, 27, 9, 0) + seq * 60_000,
    kind: "change" as const,
    action,
    actorId: "u1",
    via: "app" as const,
    changes,
    ...overrides,
  };
}

export function commentEntry(
  comment: Partial<{
    id: string;
    authorId: string;
    body: string | null;
    editedAt: number | null;
    deletedAt: number | null;
    deletedBy: string | null;
    parentId: string | null;
    resolved: { by: string; at: number } | null;
    reactions: { emoji: string; userIds: string[] }[];
    attachmentIds: string[];
  }> = {},
  overrides: Record<string, unknown> = {},
) {
  seq++;
  const id = comment.id ?? `c${seq}`;
  const authorId = comment.authorId ?? "u1";
  const at = Date.UTC(2026, 10, 27, 9, 0) + seq * 60_000;
  return {
    ...changeEntry("comment.created", { commentId: id }, { actorId: authorId, at, ...overrides }),
    kind: "comment" as const,
    comment: {
      id,
      taskId: "t1",
      authorId,
      body: "A comment",
      createdAt: at,
      editedAt: null,
      deletedAt: null,
      deletedBy: null,
      mentions: [],
      attachmentIds: [],
      parentId: null,
      resolved: null,
      reactions: [],
      ...comment,
    },
  };
}

/** A page, newest first as the API sends it: pass entries oldest first. */
export function page(
  oldestFirst: unknown[],
  {
    nextCursor = null,
    people = PEOPLE,
    tasks = {},
  }: { nextCursor?: string | null; people?: object; tasks?: object } = {},
) {
  return { items: [...oldestFirst].reverse(), nextCursor, people, tasks };
}
