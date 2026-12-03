/**
 * The workspace switcher at the top of the sidebar (FR-009, FR-016; feature 002 FR-002): the
 * person's workspaces in a list they can narrow by typing, with archived ones only under "Show
 * archived", as in 001. Picking one opens its Home and remembers it for the next sign-in. On a
 * Settings page, it opens the same page for the new workspace instead (feature 016 FR-013).
 * "Workspace settings" opens the current workspace's Settings (FR-019).
 */
import { Combobox } from "@base-ui/react/combobox";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "../lib/api";
import { type MeWorkspace, meQuery } from "../lib/me";
import { sessionQuery } from "../lib/session";
import { firstWorkspaceSettingsPage, switchTarget } from "../lib/settings-nav";
import { CheckIcon, ChevronIcon } from "./icons";

interface WorkspaceGroup {
  value: "active" | "archived";
  items: MeWorkspace[];
}

/**
 * Saves of the last-used workspace run one after another, and only the newest updates the cached
 * session, so switching quickly can't leave an older workspace remembered.
 */
let rememberQueue: Promise<unknown> = Promise.resolve();
let latestRemembered = 0;

const ITEM_CLASS =
  "flex min-h-8 cursor-default items-center gap-2 rounded-sm px-2.5 text-sm text-ink outline-none select-none data-[highlighted]:bg-hover data-[highlighted]:outline-solid data-[highlighted]:outline-2 data-[highlighted]:-outline-offset-2 data-[highlighted]:outline-focus";

export function WorkspaceSwitcher({ currentId }: { currentId: string | undefined }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const { data: me } = useQuery(meQuery);
  const [showArchived, setShowArchived] = useState(false);
  const [open, setOpen] = useState(false);
  const shownId = useId();
  const labelId = useId();
  if (!me) return null;

  const active = me.workspaces.filter((w) => !w.archived);
  const archived = me.workspaces.filter((w) => w.archived);
  const current = me.workspaces.find((w) => w.id === currentId);
  const groups: WorkspaceGroup[] = [
    { value: "active", items: active },
    ...(showArchived ? [{ value: "archived" as const, items: archived }] : []),
  ];

  async function remember(workspace: MeWorkspace) {
    const turn = ++latestRemembered;
    // Best effort: a failed save only means the next sign-in lands elsewhere.
    const save = rememberQueue.then(() =>
      unwrap(api.api.me["last-workspace"].$post({ json: { workspaceId: workspace.id } })).then(
        () => true,
        () => false,
      ),
    );
    rememberQueue = save;
    const saved = await save;
    // "/" reads `lastWorkspaceId` from the cached session, which the guard doesn't refetch.
    if (saved && turn === latestRemembered) {
      queryClient.setQueryData(sessionQuery.queryKey, (session) =>
        session
          ? { ...session, user: { ...session.user, lastWorkspaceId: workspace.id } }
          : session,
      );
    }
  }

  /** Opens the workspace at once; remembering it doesn't hold up the navigation. */
  async function pick(workspace: MeWorkspace) {
    void remember(workspace);
    await navigate({ href: switchTarget(pathname, workspace) });
  }

  async function openSettings(workspace: MeWorkspace) {
    setOpen(false);
    await navigate({
      to: `/settings/workspace/$id/${firstWorkspaceSettingsPage(workspace.role)}`,
      params: { id: workspace.id },
    });
  }

  return (
    <Combobox.Root<MeWorkspace>
      items={groups}
      value={null}
      open={open}
      onOpenChange={setOpen}
      onValueChange={(workspace) => {
        if (workspace) void pick(workspace);
      }}
      itemToStringLabel={(w) => w.name}
      isItemEqualToValue={(a, b) => a.id === b.id}
    >
      {/* A button that opens a dialog with the filter input, as 001's tests and the UI contract
          name it; Base UI would otherwise call the trigger itself a combobox. Its name starts with
          the workspace it shows, then says what it does (WCAG 2.5.3). */}
      <span id={labelId} hidden>
        {t("switcher.label")}
      </span>
      <Combobox.Trigger
        role="button"
        aria-labelledby={`${shownId} ${labelId}`}
        title={current?.name}
        className="flex min-h-10 w-full min-w-0 items-center gap-2 rounded-md px-2.5 text-left text-sm font-semibold text-ink transition-colors duration-150 hover:bg-hover data-[popup-open]:bg-hover"
      >
        <span id={shownId} className="min-w-0 flex-1 truncate">
          {current?.name ?? t("switcher.placeholder")}
        </span>
        {current?.archived ? (
          <span className="shrink-0 rounded-sm border border-line-strong px-1.5 text-xs font-medium text-muted">
            {t("switcher.archivedHeading")}
          </span>
        ) : null}
        <ChevronIcon className="shrink-0 text-muted" />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner align="start" sideOffset={4} className="z-50">
          <Combobox.Popup className="flex max-h-[min(24rem,var(--available-height))] w-[max(var(--anchor-width),16rem)] flex-col rounded-lg border border-line bg-surface-raised text-ink shadow-lg">
            <div className="border-b border-line p-1.5">
              <Combobox.Input
                aria-label={t("switcher.filterLabel")}
                placeholder={t("switcher.filterLabel")}
                className="min-h-8 w-full rounded-sm border border-line-strong bg-surface px-2.5 text-sm text-ink placeholder:text-muted"
              />
            </div>
            <Combobox.Empty className="px-3 py-2 text-sm text-muted empty:hidden">
              {active.length === 0 && !showArchived ? t("switcher.none") : t("switcher.noMatch")}
            </Combobox.Empty>
            <Combobox.List className="min-h-0 flex-1 overflow-y-auto p-1 empty:hidden">
              {(group: WorkspaceGroup) => (
                <Combobox.Group key={group.value} items={group.items}>
                  {group.value === "archived" ? (
                    <Combobox.GroupLabel className="px-2.5 pt-2 pb-1 text-xs font-semibold text-muted">
                      {t("switcher.archivedHeading")}
                    </Combobox.GroupLabel>
                  ) : null}
                  <Combobox.Collection>
                    {(w: MeWorkspace) => (
                      <Combobox.Item key={w.id} value={w} className={ITEM_CLASS}>
                        <span className="min-w-0 flex-1 truncate" title={w.name}>
                          {w.name}
                        </span>
                        {w.id === currentId ? (
                          <CheckIcon className="shrink-0 text-accent" aria-hidden="true" />
                        ) : null}
                      </Combobox.Item>
                    )}
                  </Combobox.Collection>
                </Combobox.Group>
              )}
            </Combobox.List>
            {archived.length > 0 ? (
              <div className="border-t border-line p-1">
                <button
                  type="button"
                  className={`${ITEM_CLASS} w-full hover:bg-hover`}
                  onClick={() => setShowArchived((v) => !v)}
                >
                  {showArchived ? t("switcher.hideArchived") : t("switcher.showArchived")}
                </button>
              </div>
            ) : null}
            {current ? (
              <div className="border-t border-line p-1">
                <button
                  type="button"
                  className={`${ITEM_CLASS} w-full hover:bg-hover`}
                  onClick={() => void openSettings(current)}
                >
                  {t("settings.workspaceSettings")}
                </button>
              </div>
            ) : null}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
