/**
 * The search page (feature 010 User Story 4, FR-004): the query, scope and comments toggle live in
 * the address, so a link reproduces the search. Results in pages of 25, grouped by workspace when
 * searching all of them, with the explanations of anything not understood.
 */
import { PRIORITIES, STATUS_CATEGORIES } from "@ppm/shared";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { type ChipOptions, FilterBar } from "../../components/search/FilterBar";
import { resultLink, SearchResultRow } from "../../components/search/SearchResultRow";
import { Button } from "../../components/ui/button";
import { PageHeader } from "../../components/ui/page-header";
import { usePriorityLabel } from "../../components/ui/priority";
import { ApiError } from "../../lib/api";
import { meQuery } from "../../lib/me";
import { problemText, type SearchResult, searchQuery, useQueryText } from "../../lib/search";

export interface SearchPageSearch {
  q?: string;
  workspace?: string;
  comments?: boolean;
}

export function validateSearchPage(search: Record<string, unknown>): SearchPageSearch {
  return {
    ...(typeof search.q === "string" && search.q ? { q: search.q } : {}),
    ...(typeof search.workspace === "string" && search.workspace
      ? { workspace: search.workspace }
      : {}),
    ...(search.comments === true || search.comments === "true" ? { comments: true } : {}),
  };
}

export const Route = createFileRoute("/_app/search")({
  validateSearch: validateSearchPage,
  component: SearchPage,
});

const ALL = "";

/** Chips that make sense across workspaces: states, priorities, dates and "me" (FR-009). */
function useGlobalChips(): ChipOptions {
  const { t } = useTranslation();
  const priorityLabel = usePriorityLabel();
  return {
    assignee: [{ value: "me", label: t("search.filter.me") }],
    status: STATUS_CATEGORIES.map((c) => ({ value: c, label: t(`workflows.categories.${c}`) })),
    priority: PRIORITIES.map((p) => ({ value: p, label: priorityLabel(p) })),
    due: [
      { value: "today", label: t("search.filter.dueToday") },
      { value: "this-week", label: t("search.filter.dueThisWeek") },
      { value: "overdue", label: t("search.filter.dueOverdue") },
      { value: "none", label: t("search.filter.dueNone") },
    ],
  };
}

function SearchPage() {
  const { t } = useTranslation();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const me = useQuery(meQuery);
  const chips = useGlobalChips();
  // The box and the address stay in step both ways (FR-004).
  const { text, setText } = useQueryText(search.q ?? "", (q) => {
    void navigate({ search: (prev) => ({ ...prev, q: q || undefined }), replace: true });
  });

  const results = useInfiniteQuery({
    ...searchQuery({
      q: search.q ?? "",
      ...(search.workspace ? { workspace: search.workspace } : {}),
      comments: search.comments ?? false,
    }),
    enabled: Boolean(search.q),
  });
  // Nothing typed: nothing shown, not the last search's results (kept as placeholder data).
  const pages = search.q ? (results.data?.pages ?? []) : [];
  const loading = Boolean(search.q) && (!results.data || results.isPlaceholderData);
  // A workspace from an old link that isn't visible any more: search all of them instead.
  useEffect(() => {
    if (search.workspace && results.error instanceof ApiError && results.error.status === 404) {
      void navigate({ search: (prev) => ({ ...prev, workspace: undefined }), replace: true });
    }
  }, [results.error, search.workspace, navigate]);
  const items = pages.flatMap((p) => p.items);
  const first = pages[0];
  const workspaces = me.data?.workspaces ?? [];

  const groups = new Map<string, { name: string; items: SearchResult[] }>();
  for (const item of items) {
    const group = groups.get(item.workspace.id) ?? { name: item.workspace.name, items: [] };
    group.items.push(item);
    groups.set(item.workspace.id, group);
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
      <PageHeader title={t("search.heading")} />
      <FilterBar
        value={text}
        onChange={setText}
        options={chips}
        placeholder={t("search.placeholder")}
        label={t("search.placeholder")}
      />
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="inline-flex items-center gap-2">
          <span className="text-muted">{t("search.scopeLabel")}</span>
          <select
            value={search.workspace ?? ALL}
            onChange={(e) =>
              void navigate({
                search: (prev) => ({ ...prev, workspace: e.target.value || undefined }),
              })
            }
            className="min-h-8 rounded-md border border-line-strong bg-surface-raised px-2 text-ink"
          >
            <option value={ALL}>{t("search.allWorkspaces")}</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-2 text-muted">
          <input
            type="checkbox"
            checked={search.comments ?? false}
            onChange={(e) =>
              void navigate({
                search: (prev) => ({ ...prev, comments: e.target.checked || undefined }),
              })
            }
          />
          {t("search.includeComments")}
        </label>
      </div>
      <p role="status" aria-live="polite" className="text-sm text-muted">
        {!search.q
          ? t("search.hint")
          : results.isError && !results.data
            ? t("common.unexpectedError")
            : loading || !first
              ? t("search.searching")
              : items.length === 0
                ? t("search.noResults")
                : t("search.count", { count: first.total })}
      </p>
      {first && first.problems.length > 0 ? (
        <ul className="text-sm text-muted">
          {first.problems.map((p) => (
            <li key={`${p.code}:${p.raw}`}>{problemText(t, p)}</li>
          ))}
        </ul>
      ) : null}
      {[...groups].map(([id, group]) => (
        <section key={id} aria-label={group.name} className="flex flex-col gap-1">
          {search.workspace ? null : (
            <h2 className="text-sm font-semibold text-ink">{group.name}</h2>
          )}
          <ul className="flex flex-col">
            {group.items.map((item) => (
              <li key={item.task.id}>
                <Link
                  {...resultLink(item)}
                  className="block rounded-md px-3 py-2 no-underline hover:bg-hover"
                >
                  <SearchResultRow result={item} showWorkspace={false} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {results.hasNextPage && !loading ? (
        <div>
          <Button
            variant="secondary"
            onClick={() => void results.fetchNextPage()}
            disabled={results.isFetchingNextPage}
          >
            {t("search.showMore")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
