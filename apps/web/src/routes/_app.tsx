import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router";
import { useEffect } from "react";
import { AccessNotice } from "../components/AccessNotice";
import { AppShell } from "../components/shell/AppShell";
import { syncFromAccount } from "../lib/appearance";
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

function AppLayout() {
  const { pathname } = useLocation();
  const { data: session } = useQuery(sessionQuery);
  const { data: me } = useQuery(meQuery);
  const { notices, dismiss } = useLiveChannel(session?.session.id);
  const appearance = me?.user.appearance;

  useEffect(() => syncFromAccount(appearance), [appearance]);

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
    <AppShell notices={shownNotices}>
      <Outlet />
    </AppShell>
  );
}
