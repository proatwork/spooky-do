/**
 * Stable links to tasks and comments (constitution XIII; feature 014 research R4). A comment's link
 * is the task's link with the comment highlighted, as a notification opens it (feature 006 R7).
 * Both survive the sign-in redirect, which keeps the path and query.
 */

/** The task's full-page address, absolute, optionally pointing at one timeline entry. */
export function taskLink(
  workspaceId: string,
  ref: string,
  entry?: { id: string; sequence: number },
): string {
  const url = new URL(
    `/workspace/${encodeURIComponent(workspaceId)}/t/${encodeURIComponent(ref)}`,
    window.location.origin,
  );
  if (entry) {
    url.searchParams.set("highlight", entry.id);
    url.searchParams.set("through", String(entry.sequence));
  }
  return url.toString();
}
