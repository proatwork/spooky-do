import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AccessNotice } from "../components/AccessNotice";
import { UserMenu } from "../components/UserMenu";
import { WorkspaceSwitcher } from "../components/WorkspaceSwitcher";
import { useLiveChannel } from "../lib/live";
import { sessionQuery } from "../lib/session";

/** The signed-in layout. The workspace switcher, user menu and live notices mount here. */
export const Route = createFileRoute("/_app")({
  component: AppLayout,
});

function AppLayout() {
  const { data: session } = useQuery(sessionQuery);
  const { notices, dismiss } = useLiveChannel(session?.session.id);
  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-line px-4 py-2">
        <div data-slot="workspace-switcher">
          <WorkspaceSwitcher />
        </div>
        <div data-slot="user-menu">
          <UserMenu />
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-6">
        <AccessNotice notices={notices} onDismiss={dismiss} />
        <Outlet />
      </main>
    </div>
  );
}
