/**
 * Global search (feature 010 User Story 1, FR-001, research R9): a dialog with a combobox over
 * the results. Arrow keys move, Enter opens, Escape closes. A query that is only a task number
 * opens that task. Results come in as you type (debounced), and only the latest query's results
 * are ever shown.
 */
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { MAX_QUERY_LENGTH } from "@ppm/shared";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { problemText, searchQuery, useDebounced } from "../../lib/search";
import { resultLink, SearchResultRow } from "./SearchResultRow";

export function SearchPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const listId = useId();
  const [text, setText] = useState("");
  const [comments, setComments] = useState(false);
  const [active, setActive] = useState(0);
  const q = useDebounced(text.trim());
  const results = useInfiniteQuery({
    ...searchQuery({ q, comments }),
    enabled: open && q !== "",
  });
  const page = results.data?.pages[0];
  // Shown only for the query typed now (spec Edge Cases "Typing fast").
  const current = q === text.trim() ? page : undefined;
  const items = current?.items ?? [];
  const jump = current?.jump ?? null;

  // A new query or toggle starts again at the first result.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the search changes
  useEffect(() => setActive(0), [q, comments]);
  useEffect(() => {
    if (!open) setText("");
  }, [open]);

  function close() {
    onOpenChange(false);
  }

  function openActive() {
    if (jump) {
      close();
      void navigate({
        to: "/workspace/$id/t/$ref",
        params: { id: jump.workspaceId, ref: jump.ref },
      });
      return;
    }
    const chosen = items[active];
    if (!chosen) return;
    close();
    void navigate(resultLink(chosen));
  }

  const optionId = (i: number) => `${listId}-${i}`;
  const status =
    q === ""
      ? t("search.hint")
      : !current
        ? t("search.searching")
        : items.length === 0 && !jump
          ? t("search.noResults")
          : t("search.count", { count: current.total });

  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-backdrop" />
        <BaseDialog.Popup className="fixed top-[10vh] left-1/2 z-50 flex max-h-[75dvh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 flex-col rounded-xl border border-line bg-surface-raised text-ink shadow-xl">
          <BaseDialog.Title className="sr-only">{t("search.heading")}</BaseDialog.Title>
          <div className="flex flex-col gap-2 border-b border-line p-3">
            <input
              // biome-ignore lint/a11y/noAutofocus: the dialog exists to type a search
              autoFocus
              role="combobox"
              aria-expanded={items.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={items.length > 0 ? optionId(active) : undefined}
              aria-label={t("search.placeholder")}
              placeholder={t("search.placeholder")}
              maxLength={MAX_QUERY_LENGTH}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((i) => Math.min(i + 1, Math.max(items.length - 1, 0)));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  openActive();
                }
              }}
              className="min-h-10 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-muted"
            />
            <div className="flex items-center justify-between gap-3 text-sm">
              <label className="inline-flex items-center gap-2 text-muted">
                <input
                  type="checkbox"
                  checked={comments}
                  onChange={(e) => setComments(e.target.checked)}
                />
                {t("search.includeComments")}
              </label>
              {q ? (
                <Link
                  to="/search"
                  search={{ q, ...(comments ? { comments: true } : {}) }}
                  onClick={close}
                  className="text-accent"
                >
                  {t("search.seeAll")}
                </Link>
              ) : null}
            </div>
          </div>
          <p role="status" aria-live="polite" className="px-4 pt-2 text-xs text-muted">
            {status}
          </p>
          {current && current.problems.length > 0 ? (
            <ul className="px-4 pt-1 text-xs text-muted">
              {current.problems.map((p) => (
                <li key={`${p.code}:${p.raw}`}>{problemText(t, p)}</li>
              ))}
            </ul>
          ) : null}
          <div
            id={listId}
            role="listbox"
            aria-label={t("search.resultsLabel")}
            className="min-h-0 flex-1 overflow-y-auto p-2"
          >
            {items.map((result, i) => (
              <div
                key={result.task.id}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
                onMouseMove={() => setActive(i)}
                onClick={() => {
                  setActive(i);
                  close();
                  void navigate(resultLink(result));
                }}
                onKeyDown={() => {}}
                className={`cursor-default rounded-md px-3 py-2 ${i === active ? "bg-hover outline-2 outline-focus outline-solid -outline-offset-2" : ""}`}
              >
                <SearchResultRow result={result} showWorkspace />
              </div>
            ))}
          </div>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

/** Whether a key press happened while typing somewhere, where `/` must stay a character. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

/** `mod+K` anywhere, and `/` outside text fields, open the palette (spec FR-001). */
export function useSearchHotkeys(open: () => void) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open();
      } else if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target)) {
        e.preventDefault();
        open();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}
