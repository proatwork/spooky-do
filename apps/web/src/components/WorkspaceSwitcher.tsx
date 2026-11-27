/**
 * The workspace switcher (FR-009, FR-016): the person's workspaces, with archived ones only
 * under "Show archived". Switching remembers the workspace for the next sign-in.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "../lib/api";
import { type MeWorkspace, meQuery } from "../lib/me";
import { sessionQuery } from "../lib/session";
import { Menu, MenuGroup, MenuItem, MenuSeparator } from "./ui/menu";

export function WorkspaceSwitcher() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { id: currentId } = useParams({ strict: false });
  const { data: me } = useQuery(meQuery);
  const [showArchived, setShowArchived] = useState(false);
  if (!me) return null;

  const active = me.workspaces.filter((w) => !w.archived);
  const archived = me.workspaces.filter((w) => w.archived);
  const current = me.workspaces.find((w) => w.id === currentId);

  async function open(workspace: MeWorkspace) {
    // Best effort: a failed save only means the next sign-in lands elsewhere.
    const saved = await unwrap(
      api.api.me["last-workspace"].$post({ json: { workspaceId: workspace.id } }),
    ).then(
      () => true,
      () => false,
    );
    // "/" reads `lastWorkspaceId` from the cached session, which the guard doesn't refetch.
    if (saved) {
      queryClient.setQueryData(sessionQuery.queryKey, (session) =>
        session
          ? { ...session, user: { ...session.user, lastWorkspaceId: workspace.id } }
          : session,
      );
    }
    await navigate({ to: "/workspace/$id", params: { id: workspace.id } });
  }

  const item = (w: MeWorkspace) => (
    <MenuItem key={w.id} onClick={() => open(w)} aria-current={w.id === currentId || undefined}>
      {w.name}
    </MenuItem>
  );

  return (
    <Menu
      label={t("switcher.label")}
      trigger={<span>{current?.name ?? t("switcher.placeholder")}</span>}
    >
      {active.length === 0 ? (
        <p className="px-3 py-1.5 text-sm text-muted">{t("switcher.none")}</p>
      ) : (
        active.map(item)
      )}
      {archived.length > 0 ? (
        <>
          <MenuSeparator />
          <MenuItem closeOnClick={false} onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? t("switcher.hideArchived") : t("switcher.showArchived")}
          </MenuItem>
          {showArchived ? (
            <MenuGroup label={t("switcher.archivedHeading")}>{archived.map(item)}</MenuGroup>
          ) : null}
        </>
      ) : null}
    </Menu>
  );
}
