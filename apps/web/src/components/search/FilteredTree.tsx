/**
 * The list view while filtered (feature 010 FR-016): each matching task under its ancestors, the
 * ancestors that don't match shown dimmed and marked, so the tree's shape stays readable.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { problemText, type SearchResult, searchQuery } from "../../lib/search";
import { TaskDrawerLink } from "../../lib/task-drawer";
import { taskKeys } from "../../lib/tasks";
import { StatusIcon } from "../icons";
import { Button } from "../ui/button";
import { Highlighted } from "./Highlighted";

interface Node {
  id: string;
  ref: string;
  title: string;
  match: SearchResult | null;
  children: Node[];
}

/** The matches and their ancestor chains as one tree, in result order. */
export function buildTree(items: readonly SearchResult[]): Node[] {
  const nodes = new Map<string, Node>();
  const roots: Node[] = [];
  const node = (id: string, ref: string, title: string) => {
    let n = nodes.get(id);
    if (!n) {
      n = { id, ref, title, match: null, children: [] };
      nodes.set(id, n);
    }
    return n;
  };
  for (const item of items) {
    const chain = [
      ...item.ancestors.map((a) => node(a.id, a.ref, a.title)),
      node(item.task.id, item.task.ref, item.task.title),
    ];
    const self = chain.at(-1) as Node;
    self.match = item;
    chain.forEach((n, i) => {
      const parent = chain[i - 1];
      const siblings = parent ? parent.children : roots;
      if (!siblings.includes(n)) siblings.push(n);
    });
  }
  return roots;
}

function Row({ node, depth }: { node: Node; depth: number }) {
  const { t } = useTranslation();
  const match = node.match;
  return (
    <li>
      <div
        className={`flex min-w-0 items-center gap-2 py-1.5 pr-3 ${match ? "" : "opacity-60"}`}
        style={{ paddingLeft: `${0.75 + depth * 1.5}rem` }}
      >
        {match ? (
          <StatusIcon category={match.task.statusCategory} className="shrink-0 text-muted" />
        ) : null}
        <TaskDrawerLink
          taskRef={node.ref}
          className="min-w-0 flex-1 text-sm text-ink no-underline hover:underline"
        >
          <span className="mr-1.5 font-mono text-xs text-muted">{node.ref}</span>{" "}
          {match ? <Highlighted segments={match.title} /> : <span>{node.title}</span>}
          {match ? null : <span className="sr-only"> ({t("search.doesntMatch")})</span>}
        </TaskDrawerLink>
      </div>
      {node.children.length > 0 ? (
        <ul>
          {node.children.map((child) => (
            <Row key={child.id} node={child} depth={depth + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function FilteredTree({
  workspaceId,
  projectKey,
  q,
}: {
  workspaceId: string;
  projectKey: string;
  q: string;
}) {
  const { t } = useTranslation();
  // Kept under the project's task keys, so edits and live updates that refresh the project's
  // tasks refresh the filtered list too.
  const results = useInfiniteQuery(
    searchQuery({
      q,
      workspace: workspaceId,
      project: projectKey,
      under: taskKeys.project(workspaceId, projectKey),
    }),
  );
  const pages = results.data?.pages ?? [];
  const items = pages.flatMap((p) => p.items);
  const first = pages[0];
  const roots = buildTree(items);
  return (
    <div className="flex flex-col gap-2">
      <p role="status" aria-live="polite" className="text-sm text-muted">
        {!first
          ? t("search.searching")
          : items.length === 0
            ? t("search.filter.none")
            : t("search.count", { count: first.total })}
      </p>
      {first && first.problems.length > 0 ? (
        <ul className="text-sm text-muted">
          {first.problems.map((p) => (
            <li key={`${p.code}:${p.raw}`}>{problemText(t, p)}</li>
          ))}
        </ul>
      ) : null}
      <ul
        aria-label={t("search.resultsLabel")}
        className="rounded-lg border border-line bg-surface-raised"
      >
        {roots.map((node) => (
          <Row key={node.id} node={node} depth={0} />
        ))}
      </ul>
      {results.hasNextPage ? (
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
