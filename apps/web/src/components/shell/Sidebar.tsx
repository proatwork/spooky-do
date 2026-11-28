/**
 * The sidebar (feature 002 FR-002–FR-005): the workspace switcher, the one `nav` "Main" with the
 * current workspace's pages (or, under /admin, only the admin pages), and the account menu.
 */
import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { dismissAppearanceError, useAppearance } from "../../lib/appearance";
import { landingWorkspaceId } from "../../lib/landing";
import { meQuery } from "../../lib/me";
import { sessionQuery } from "../../lib/session";
import { BellButton } from "../notifications/BellButton";
import { WorkspaceSwitcher } from "../WorkspaceSwitcher";
import { AccountMenu } from "./AccountMenu";
import { AdminNav } from "./AdminNav";
import { NavLink } from "./nav-link";
import { WorkspaceNav } from "./WorkspaceNav";

const ADMIN_PREFIX = "/admin";

/** Shown next to the account menu, where the change was made (spec Communication). */
function AppearanceMenuError() {
  const { t } = useTranslation();
  const { failed } = useAppearance();
  if (failed !== "menu") return null;
  return (
    <div
      role="alert"
      className="mb-2 flex flex-col items-start gap-1 rounded-md border border-danger px-3 py-2 text-sm text-danger"
    >
      <p>{t("appearance.saveFailed")}</p>
      <button
        type="button"
        className="-mx-2 min-h-7 shrink-0 rounded-md px-2 text-sm font-medium text-ink hover:bg-hover"
        onClick={() => dismissAppearanceError("menu")}
      >
        {t("common.dismiss")}
      </button>
    </div>
  );
}

/** The workspace the sidebar is about: the open one, else the last used, else the first. */
function useCurrentWorkspace() {
  const { id } = useParams({ strict: false });
  const { data: me } = useQuery(meQuery);
  const { data: session } = useQuery(sessionQuery);
  const lastUsed = session?.user.lastWorkspaceId;
  const currentId = id ?? landingWorkspaceId(me?.workspaces ?? [], lastUsed) ?? undefined;
  return {
    me,
    current: me?.workspaces.find((w) => w.id === currentId),
    lastUsed: me?.workspaces.find((w) => w.id === lastUsed),
  };
}

export function Sidebar() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { me, current, lastUsed } = useCurrentWorkspace();
  const inAdmin = pathname === ADMIN_PREFIX || pathname.startsWith(`${ADMIN_PREFIX}/`);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {/* Kept in the admin view too, as 001's header had it, but naming no workspace there:
          the person isn't in one while in Admin. */}
      <div className="flex items-center gap-1 px-3 pt-3">
        <div className="min-w-0 flex-1">
          <WorkspaceSwitcher currentId={inAdmin ? undefined : current?.id} />
        </div>
        {/* Feature 006: one inbox across workspaces, so the bell sits outside any of them. */}
        <BellButton />
      </div>
      <nav
        aria-label={t("shell.main")}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2"
      >
        {inAdmin ? (
          <AdminNav backTo={lastUsed ?? current} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-4">
            {current ? <WorkspaceNav workspace={current} /> : null}
            {me?.user.isDeploymentAdmin ? (
              <div className="border-t border-line pt-4">
                <NavLink to="/admin">{t("shell.admin")}</NavLink>
              </div>
            ) : null}
          </div>
        )}
      </nav>
      <div className="border-t border-line p-3">
        <AppearanceMenuError />
        <AccountMenu />
      </div>
    </div>
  );
}
