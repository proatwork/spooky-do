/**
 * One search result (feature 010 FR-013): reference and highlighted title, where it lives, its
 * ancestor chain, a description or comment excerpt, and "Archived" in words.
 */
import { useTranslation } from "react-i18next";
import type { SearchResult } from "../../lib/search";
import { StatusIcon } from "../icons";
import { Highlighted } from "./Highlighted";

export function SearchResultRow({
  result,
  showWorkspace,
}: {
  result: SearchResult;
  /** Global search names the workspace; a workspace's own search doesn't need to. */
  showWorkspace: boolean;
}) {
  const { t } = useTranslation();
  const place = [showWorkspace ? result.workspace.name : null, result.project.name]
    .filter(Boolean)
    .join(" · ");
  return (
    <span className="flex min-w-0 flex-col gap-0.5 text-left">
      <span className="flex min-w-0 items-center gap-2 text-sm text-ink">
        <StatusIcon category={result.task.statusCategory} className="shrink-0 text-muted" />
        <span className="shrink-0 font-mono text-xs text-muted">{result.task.ref}</span>
        <span className="min-w-0 truncate">
          <Highlighted segments={result.title} />
        </span>
        {result.task.archivedAt !== null ? (
          <span className="shrink-0 rounded-sm border border-line px-1 text-xs text-muted">
            {t("search.archived")}
          </span>
        ) : null}
      </span>
      <span className="truncate text-xs text-muted">
        {place}
        {result.ancestors.length > 0
          ? ` · ${result.ancestors.map((a) => `${a.ref} ${a.title}`).join(" › ")}`
          : ""}
      </span>
      {result.comment ? (
        <span className="truncate text-xs text-muted">
          {t("search.inComment")}
          <Highlighted segments={result.comment.excerpt} />
        </span>
      ) : result.excerpt ? (
        <span className="truncate text-xs text-muted">
          <Highlighted segments={result.excerpt} />
        </span>
      ) : null}
    </span>
  );
}

/** Where a result opens: its task, at the matching comment when it was found by one (006 R7). */
export function resultLink(result: SearchResult) {
  return {
    to: "/workspace/$id/t/$ref" as const,
    params: { id: result.workspace.id, ref: result.task.ref },
    search:
      result.comment?.eventId && result.comment.sequence !== null
        ? { highlight: result.comment.eventId, through: result.comment.sequence }
        : {},
  };
}
