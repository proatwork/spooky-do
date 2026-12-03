import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessNotice } from "../components/AccessNotice";
import { SearchPalette, useSearchHotkeys } from "../components/search/SearchPalette";
import { AppShell } from "../components/shell/AppShell";
import { syncFromAccount } from "../lib/appearance";
import { browserTimeZone, saveDigestOptimistically } from "../lib/email";
import { useLiveChannel } from "../lib/live";
import { meQuery } from "../lib/me";
import { sessionQuery } from "../lib/session";

const ONBOARDING_PATH = "/onboarding";

/**
 * The signed-in layout: the app shell (feature 002 FR-001), the live notices, and the account's
 * appearance, which replaces the one this browser remembered once `GET /me` arrives (FR-019).
 * Onboarding keeps the centred signed-out layout (FR-008).
 */
export const Route = createFileRoute("/_app")({
  component: AppLayout,
});

/**
 * Feature 007 FR-010: the first time someone opens the app without a saved time zone, the
 * browser's is saved, once and silently, so digests arrive at their 08:00.
 */
function useSaveTimeZone(saved: string | null | undefined) {
  const queryClient = useQueryClient();
  const tried = useRef(false);
  useEffect(() => {
    if (saved !== null || tried.current) return;
    const zone = browserTimeZone();
    if (!zone) return;
    tried.current = true;
    // Silent: a failure leaves UTC in place and tries again on the next visit.
    saveDigestOptimistically(queryClient, { timeZone: zone }).catch(() => {});
  }, [saved, queryClient]);
}

function AppLayout() {
  const { pathname } = useLocation();
  const { data: session } = useQuery(sessionQuery);
  const { data: me } = useQuery(meQuery);
  const { notices, dismiss } = useLiveChannel(session?.session.id);
  const appearance = me?.user.appearance;

  useEffect(() => syncFromAccount(appearance), [appearance]);
  useSaveTimeZone(me?.user.timeZone);
  // Feature 010 FR-001: global search from every signed-in page.
  const [searching, setSearching] = useState(false);
  const openSearch = useCallback(() => setSearching(true), []);
  // No palette during onboarding: the keys keep their meaning there.
  useSearchHotkeys(pathname === ONBOARDING_PATH ? null : openSearch);

  const shownNotices = <AccessNotice notices={notices} onDismiss={dismiss} />;
  if (pathname === ONBOARDING_PATH) {
    return (
      <>
        {notices.length > 0 ? (
          <div className="mx-auto max-w-lg px-4 pt-4">{shownNotices}</div>
        ) : null}
        <Outlet />
      </>
    );
  }
  return (
    <AppShell notices={shownNotices} onSearch={openSearch}>
      <Outlet />
      <SearchPalette open={searching} onOpenChange={setSearching} />
    </AppShell>
  );
}
