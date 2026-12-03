/**
 * The sidebar's search box (feature 016 FR-002, research R6): it looks like a field and opens the
 * existing search palette, which "/" and ⌘K also open (feature 010).
 */
import { useTranslation } from "react-i18next";
import { SearchIcon } from "../icons";

export function SearchButton({ onSearch }: { onSearch: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onSearch}
      aria-keyshortcuts="/"
      className="flex min-h-9 w-full items-center gap-2 rounded-md border border-line-strong bg-surface px-2.5 text-left text-sm text-muted transition-colors duration-150 hover:bg-hover hover:text-ink"
    >
      <SearchIcon size={16} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{t("search.heading")}</span>
      {/* The key hint; the shortcut itself is announced through aria-keyshortcuts. */}
      <span aria-hidden="true" className="rounded border border-line px-1.5 text-xs">
        /
      </span>
    </button>
  );
}
