/**
 * The sidebar (feature 002 FR-002–FR-005, feature 016 FR-001–FR-008). The top block: the
 * workspace switcher, the bell, the account menu and the search box. The middle: the one `nav`
 * "Main", with the workspace's daily pages, or the Settings menu on every `/settings` page. The
 * bottom: the Settings link (outside Settings), the version and the theme switch.
 */
import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { landingWorkspaceId } from "../../lib/landing";
import { meQuery } from "../../lib/me";
import { sessionQuery } from "../../lib/session";
import { firstWorkspaceSettingsPage, isSettingsPath } from "../../lib/settings-nav";
import { APP_VERSION } from "../../lib/version";
import { SettingsIcon } from "../icons";
import { BellButton } from "../notifications/BellButton";
import { WorkspaceSwitcher } from "../WorkspaceSwitcher";
import { AccountMenu } from "./AccountMenu";
import { NavLink } from "./nav-link";
import { SearchButton } from "./SearchButton";
import { SettingsNav } from "./SettingsNav";
import { ThemeSwitch, ThemeSwitchError } from "./ThemeSwitch";
import { WorkspaceNav } from "./WorkspaceNav";

/**
 * The workspace the sidebar is about (FR-012): the one in the address, else the last used, else
 * the first.
 */
function useCurrentWorkspace() {
  const { id } = useParams({ strict: false });
  const { data: me } = useQuery(meQuery);
  const { data: session } = useQuery(sessionQuery);
  const currentId = id ?? landingWorkspaceId(me?.workspaces ?? [], session?.user.lastWorkspaceId);
  return { me, current: me?.workspaces.find((w) => w.id === currentId) };
}

export function Sidebar({ onSearch }: { onSearch: () => void }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { me, current } = useCurrentWorkspace();
  const inSettings = isSettingsPath(pathname);
  const settingsLabel = (
    <span className="flex items-center gap-2">
      <SettingsIcon size={16} className="shrink-0" />
      {t("settings.title")}
    </span>
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-col gap-2 px-3 pt-3">
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <WorkspaceSwitcher currentId={current?.id} />
          </div>
          {/* Feature 006: one inbox across workspaces, so the bell sits outside any of them. */}
          <BellButton />
          <AccountMenu />
        </div>
        <SearchButton onSearch={onSearch} />
      </div>
      <nav
        aria-label={t("shell.main")}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2"
      >
        {inSettings ? (
          <SettingsNav
            workspace={current}
            isDeploymentAdmin={me?.user.isDeploymentAdmin ?? false}
          />
        ) : current ? (
          <WorkspaceNav workspace={current} />
        ) : null}
      </nav>
      <div className="flex flex-col gap-2 border-t border-line p-3">
        <ThemeSwitchError />
        {inSettings || !me ? null : current ? (
          <NavLink
            to={`/settings/workspace/$id/${firstWorkspaceSettingsPage(current.role)}`}
            params={{ id: current.id }}
          >
            {settingsLabel}
          </NavLink>
        ) : (
          <NavLink to="/settings/account">{settingsLabel}</NavLink>
        )}
        <div className="flex min-h-8 items-center justify-between gap-2 px-2.5">
          <span className="text-xs text-muted">{t("shell.version", { version: APP_VERSION })}</span>
          <ThemeSwitch />
        </div>
      </div>
    </div>
  );
}
