/**
 * The signed-in layout (feature 002 FR-001, FR-006, FR-025; research R7): the sidebar column
 * from `md` (768 px) up, the same sidebar in a drawer below it, "Skip to content" first, and the
 * page in `main#content`. The drawer's content mounts only while it's open, so a page never has
 * two navigation landmarks in its accessibility tree.
 */
import { useLocation } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MenuIcon } from "../icons";
import { Drawer } from "../ui/drawer";
import { Sidebar } from "./Sidebar";

const DESKTOP_QUERY = "(min-width: 48rem)";

/** "Skip to content", the first focusable element on every page with a sidebar. */
export function SkipLink() {
  const { t } = useTranslation();
  return (
    <a
      href="#content"
      className="sr-only rounded-md bg-surface-raised px-3 py-2 text-sm font-medium text-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
    >
      {t("shell.skipToContent")}
    </a>
  );
}

export function AppShell({
  notices,
  onSearch,
  children,
}: {
  notices?: ReactNode;
  /** Opens the search palette (feature 016 FR-002). */
  onSearch: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Picking a page (or a workspace) closes the drawer (FR-006).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on every navigation.
  useEffect(() => setDrawerOpen(false), [pathname]);

  // Feature 016 research R6: the drawer closes first, so the two dialogs never compete for focus.
  const searchFromDrawer = () => {
    setDrawerOpen(false);
    onSearch();
  };

  // Growing past the breakpoint shows the sidebar column, so the drawer has no reason to stay.
  useEffect(() => {
    const media = typeof window.matchMedia === "function" ? window.matchMedia(DESKTOP_QUERY) : null;
    const close = (event: { matches: boolean }) => {
      if (event.matches) setDrawerOpen(false);
    };
    media?.addEventListener("change", close);
    return () => media?.removeEventListener("change", close);
  }, []);

  return (
    <div className="min-h-dvh bg-surface md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <SkipLink />
      <aside className="sticky top-0 hidden h-dvh border-r border-line bg-surface-raised md:block">
        {drawerOpen ? null : <Sidebar onSearch={onSearch} />}
      </aside>
      <div className="flex min-w-0 flex-col">
        <div className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-line bg-surface-raised px-2 md:hidden">
          <Drawer
            open={drawerOpen}
            onOpenChange={setDrawerOpen}
            title={t("shell.main")}
            triggerLabel={t("shell.openMenu")}
            triggerContent={<MenuIcon />}
            closeLabel={t("shell.closeMenu")}
          >
            {drawerOpen ? <Sidebar onSearch={searchFromDrawer} /> : null}
          </Drawer>
          <span className="min-w-0 truncate text-sm font-semibold text-ink">{t("app.name")}</span>
        </div>
        <main
          id="content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[72rem] min-w-0 px-4 py-6 outline-none md:px-8 md:py-8"
        >
          {notices}
          {children}
        </main>
      </div>
    </div>
  );
}
