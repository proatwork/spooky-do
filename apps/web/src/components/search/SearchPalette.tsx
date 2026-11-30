/**
 * Global search (feature 010 User Story 1, FR-001, FR-007, research R9): a dialog with a combobox
 * over the results. Arrow keys move, Enter opens the active option, Escape closes. A task number
 * that resolves is the first option. Results come in as you type (debounced), and only the
 * current query's results are ever shown or opened.
 */
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { MAX_QUERY_LENGTH } from "@ppm/shared";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { problemText, searchQuery, useDebounced } from "../../lib/search";
import { resultLink, SearchResultRow } from "./SearchResultRow";

const OPTION_CLASS = "cursor-default rounded-md px-3 py-2";
const ACTIVE_CLASS = "bg-hover outline-2 outline-focus outline-solid -outline-offset-2";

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
  // Whether the last move came from the pointer, which shouldn't scroll the list.
  const [pointer, setPointer] = useState(false);
  const q = useDebounced(text.trim());
  const results = useInfiniteQuery({
    ...searchQuery({ q, comments }),
    enabled: open && q !== "",
  });
  // Only the query typed now, never an earlier one kept as placeholder (spec Edge Cases).
  const current =
    q !== "" && q === text.trim() && !results.isPlaceholderData
      ? results.data?.pages[0]
      : undefined;
  const jump = current?.jump ?? null;
  const items = current?.items ?? [];
  const offset = jump ? 1 : 0;
  const optionCount = items.length + offset;
  const activeIndex = Math.min(active, Math.max(optionCount - 1, 0));
  const optionId = (i: number) => `${listId}-${i}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new search starts at the top
  useEffect(() => setActive(0), [q, comments]);
  useEffect(() => {
    if (!open) setText("");
  }, [open]);
  // Keyboard moves keep the active option in sight (WCAG 2.4.11).
  useEffect(() => {
    if (pointer || optionCount === 0) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView?.({ block: "nearest" });
  });

  function close() {
    onOpenChange(false);
  }

  function openOption(index: number) {
    if (jump && index === 0) {
      close();
      void navigate({
        to: "/workspace/$id/t/$ref",
        params: { id: jump.workspaceId, ref: jump.ref },
      });
      return;
    }
    const chosen = items[index - offset];
    if (!chosen) return;
    close();
    void navigate(resultLink(chosen));
  }

  const status =
    q === ""
      ? t("search.hint")
      : results.isError && !results.isFetching
        ? t("common.unexpectedError")
        : !current
          ? t("search.searching")
          : optionCount === 0
            ? t("search.noResults")
            : t("search.count", { count: current.total + offset });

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
              aria-expanded={optionCount > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={optionCount > 0 ? optionId(activeIndex) : undefined}
              aria-label={t("search.placeholder")}
              placeholder={t("search.placeholder")}
              maxLength={MAX_QUERY_LENGTH}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // An IME confirming a word isn't a choice.
                if (e.nativeEvent.isComposing) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setPointer(false);
                  setActive(Math.min(activeIndex + 1, Math.max(optionCount - 1, 0)));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setPointer(false);
                  setActive(Math.max(activeIndex - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  openOption(activeIndex);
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
              {text.trim() ? (
                <Link
                  to="/search"
                  search={{ q: text.trim(), ...(comments ? { comments: true } : {}) }}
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
            {jump ? (
              <div
                id={optionId(0)}
                role="option"
                aria-selected={activeIndex === 0}
                tabIndex={-1}
                onMouseMove={() => {
                  setPointer(true);
                  setActive(0);
                }}
                onClick={() => openOption(0)}
                onKeyDown={() => {}}
                className={`${OPTION_CLASS} ${activeIndex === 0 ? ACTIVE_CLASS : ""}`}
              >
                <span className="font-mono text-sm">{jump.ref}</span>
              </div>
            ) : null}
            {items.map((result, i) => {
              const index = i + offset;
              return (
                <div
                  key={result.task.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === activeIndex}
                  tabIndex={-1}
                  onMouseMove={() => {
                    setPointer(true);
                    setActive(index);
                  }}
                  onClick={() => openOption(index)}
                  onKeyDown={() => {}}
                  className={`${OPTION_CLASS} ${index === activeIndex ? ACTIVE_CLASS : ""}`}
                >
                  <SearchResultRow result={result} showWorkspace />
                </div>
              );
            })}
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

/**
 * `mod+K` anywhere, and `/` outside text fields, open the palette (spec FR-001). `open` is null
 * where there's no palette (onboarding), so the keys keep their usual meaning there.
 */
export function useSearchHotkeys(open: (() => void) | null) {
  useEffect(() => {
    if (!open) return;
    const openPalette = open;
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette();
      } else if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target)) {
        e.preventDefault();
        openPalette();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}
