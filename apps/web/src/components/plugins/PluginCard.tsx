/**
 * One plugin on Workspace → Plugins (feature 011 User Stories 1 and 3): what it does, the events
 * it listens to, its permissions as words and the sites it contacts, and whether it's installed.
 * Workspace admins install it, change its settings, approve new permissions, read its delivery
 * log and uninstall it; everyone else reads only (FR-002). Since 012 it can also be turned off
 * and on, and sent a test event. Plugins added more than once (webhooks) use MultiPluginCard.
 */
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import {
  ANY_HOST,
  type GeneratedSecrets,
  type Installation,
  installPlugin,
  type Plugin,
  pluginKeys,
  type SettingsInput,
  uninstallPlugin,
  updateInstallation,
  useScopeWords,
} from "../../lib/plugins";
import { workspaceKeys } from "../../lib/workspaces";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { Dialog } from "../ui/dialog";
import { ErrorText } from "../ui/field";
import { InstallationControls, SecretOnceDialog, StatusBadge } from "./InstallationControls";
import { PluginDeliveryLog } from "./PluginDeliveryLog";
import { PluginSettingsForm } from "./PluginSettingsForm";

export const NOTICE_CLASS = "rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink";

export function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="shrink-0 text-muted sm:w-32">{term}</dt>
      <dd className="min-w-0 text-ink">{children}</dd>
    </div>
  );
}

export function PluginCard({
  workspaceId,
  plugin,
  installation,
  isAdmin,
  canManage,
  onNotice,
}: {
  workspaceId: string;
  /** Missing when an installed plugin is no longer in the deployment at all. */
  plugin: Plugin | undefined;
  installation: Installation | undefined;
  /** Workspace admins see the log and the notices meant for them. */
  isAdmin: boolean;
  /** Admins of a workspace that isn't archived. */
  canManage: boolean;
  /** A page-level confirmation, since the dialog that caused it closes. */
  onNotice: (text: string) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const scopes = useScopeWords();
  const titleId = useId();
  const [installing, setInstalling] = useState(false);
  const [editing, setEditing] = useState(false);
  const [uninstalling, setUninstalling] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secrets, setSecrets] = useState<GeneratedSecrets | null>(null);

  const name = plugin?.name ?? installation?.robot.name ?? "";
  const pluginId = plugin?.id ?? installation?.pluginId ?? "";
  const available = plugin?.available === true;
  const granted = installation ? installation.scopes : (plugin?.scopes ?? []);
  const pending = available ? (installation?.pendingScopes ?? []) : [];
  const failed = installation?.counts.failed ?? 0;

  /** Installing and uninstalling add or remove the plugin's member too. */
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: pluginKeys.all(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: workspaceKeys.members(workspaceId) }),
    ]);

  async function install(settings: SettingsInput) {
    const out = await installPlugin(workspaceId, pluginId, { settings });
    await refresh();
    setError(null);
    setInstalling(false);
    onNotice(t("plugins.installedNotice", { plugin: name }));
    if (Object.keys(out.secrets).length > 0) setSecrets(out.secrets);
  }

  async function saveSettings(settings: SettingsInput) {
    await updateInstallation(workspaceId, (installation as Installation).id, { settings });
    await queryClient.invalidateQueries({ queryKey: pluginKeys.all(workspaceId) });
    setError(null);
    setEditing(false);
    onNotice(t("plugins.settingsSaved", { plugin: name }));
  }

  async function approve() {
    setApproving(true);
    setError(null);
    try {
      await updateInstallation(workspaceId, (installation as Installation).id, {
        approveScopes: true,
      });
      await queryClient.invalidateQueries({ queryKey: pluginKeys.all(workspaceId) });
      onNotice(t("plugins.approvedNotice", { plugin: name }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    } finally {
      setApproving(false);
    }
  }

  const permissionsSentence =
    plugin && plugin.scopes.length > 0 ? (
      <p className="text-sm text-ink">
        {t("plugins.asksTo", { plugin: name, permissions: scopes.list(plugin.scopes) })}
      </p>
    ) : null;
  const hostsSentence = plugin ? <HostsSentence hosts={plugin.outboundHosts} /> : null;

  return (
    <li
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-lg border border-line bg-surface-raised px-4 py-4"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 id={titleId} className="text-base font-semibold break-words text-ink">
          {name}
        </h3>
        {plugin ? (
          <span className="text-xs text-muted">
            {t("plugins.version", { version: plugin.version })}
          </span>
        ) : null}
        {installation ? (
          <span className="rounded border border-line-strong px-1.5 text-xs text-ink">
            {t("plugins.installed")}
          </span>
        ) : null}
        {installation ? <StatusBadge installation={installation} /> : null}
      </div>
      {plugin ? <p className="max-w-[70ch] text-sm text-ink">{plugin.description}</p> : null}

      {plugin ? <PluginDetails plugin={plugin} granted={granted} /> : null}

      {isAdmin && installation && !available ? (
        <p role="status" className={NOTICE_CLASS}>
          {t("plugins.unavailable")}
        </p>
      ) : null}

      {isAdmin && installation && pending.length > 0 ? (
        <section className={`flex flex-col gap-2 ${NOTICE_CLASS}`}>
          <h4 className="font-semibold">{t("plugins.reviewTitle")}</h4>
          <p>{t("plugins.newPermissions", { plugin: name, permissions: scopes.list(pending) })}</p>
          {canManage ? (
            <Button
              className="self-start"
              aria-label={t("plugins.approveOf", { plugin: name })}
              pending={approving}
              onClick={approve}
            >
              {t("plugins.approve")}
            </Button>
          ) : null}
        </section>
      ) : null}

      {isAdmin && failed > 0 ? (
        <p className="text-sm font-medium text-danger">
          {t("plugins.failedCount", { count: failed })}
        </p>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}

      {isAdmin && installation ? (
        <InstallationControls
          workspaceId={workspaceId}
          plugin={plugin}
          installation={installation}
          name={name}
          canManage={canManage}
        />
      ) : null}

      {isAdmin ? (
        <div className="flex flex-wrap gap-2">
          {canManage && !installation && available ? (
            <Button
              aria-label={t("plugins.installTitle", { plugin: name })}
              onClick={() => setInstalling(true)}
            >
              {t("plugins.install")}
            </Button>
          ) : null}
          {canManage && installation && plugin ? (
            <Button
              variant="secondary"
              aria-label={t("plugins.changeSettingsOf", { plugin: name })}
              onClick={() => setEditing(true)}
            >
              {t("plugins.changeSettings")}
            </Button>
          ) : null}
          {installation ? (
            <Button
              variant="secondary"
              aria-expanded={showLog}
              aria-label={
                showLog
                  ? t("plugins.log.hideOf", { plugin: name })
                  : t("plugins.log.title", { plugin: name })
              }
              onClick={() => setShowLog((v) => !v)}
            >
              {showLog ? t("plugins.log.hide") : t("plugins.log.show")}
            </Button>
          ) : null}
          {canManage && installation ? (
            <Button
              variant="secondary"
              aria-label={t("plugins.uninstallTitle", { plugin: name })}
              onClick={() => setUninstalling(true)}
            >
              {t("plugins.uninstall")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {isAdmin && installation && showLog ? (
        <PluginDeliveryLog
          workspaceId={workspaceId}
          installationId={installation.id}
          pluginName={name}
          failed={failed}
          canReplay={canManage && installation.status === "active"}
        />
      ) : null}

      {canManage && plugin ? (
        <>
          <Dialog
            open={installing}
            onOpenChange={setInstalling}
            title={t("plugins.installTitle", { plugin: name })}
          >
            <PluginSettingsForm
              fields={plugin.settings}
              intro={
                <>
                  {permissionsSentence}
                  {hostsSentence}
                </>
              }
              submitLabel={t("plugins.install")}
              onSubmit={install}
              onCancel={() => setInstalling(false)}
            />
          </Dialog>
          {installation ? (
            <Dialog
              open={editing}
              onOpenChange={setEditing}
              title={t("plugins.settingsTitle", { plugin: name })}
            >
              <PluginSettingsForm
                fields={plugin.settings}
                installation={installation}
                submitLabel={t("common.save")}
                onSubmit={saveSettings}
                onCancel={() => setEditing(false)}
              />
            </Dialog>
          ) : null}
        </>
      ) : null}
      {canManage && installation ? (
        <ConfirmDialog
          open={uninstalling}
          danger
          onOpenChange={setUninstalling}
          title={t("plugins.uninstallTitle", { plugin: name })}
          message={t("plugins.uninstallConfirm", { plugin: name })}
          confirmLabel={t("plugins.uninstall")}
          onConfirm={async () => {
            try {
              await uninstallPlugin(workspaceId, installation.id);
            } catch (e) {
              throw new Error(e instanceof ApiError ? e.message : t("common.unexpectedError"));
            }
            await refresh();
            onNotice(t("plugins.uninstalledNotice", { plugin: name }));
          }}
        />
      ) : null}
      <SecretOnceDialog secrets={secrets} plugin={plugin} onClose={() => setSecrets(null)} />
    </li>
  );
}

/** "It contacts: …", or "the addresses you enter" for a plugin that calls any of them (012). */
export function HostsSentence({ hosts }: { hosts: readonly string[] }) {
  const { t } = useTranslation();
  if (hosts.length === 0) return null;
  return (
    <p className="text-sm text-ink">
      {hosts.includes(ANY_HOST)
        ? t("plugins.contactsAny")
        : t("plugins.contacts", { hosts: hosts.join(", ") })}
    </p>
  );
}

/** What a plugin listens to, may do and contacts. */
export function PluginDetails({
  plugin,
  granted,
}: {
  plugin: Plugin;
  granted: readonly Plugin["scopes"][number][];
}) {
  const { t } = useTranslation();
  const scopes = useScopeWords();
  return (
    <dl className="flex flex-col gap-2 text-sm">
      <Detail term={t("plugins.events")}>
        {plugin.events.length > 0 ? (
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {plugin.events.map((e) => (
              <li key={e.name} className="font-mono text-xs">
                {e.name}
              </li>
            ))}
          </ul>
        ) : (
          t("plugins.noEvents")
        )}
      </Detail>
      <Detail term={t("plugins.permissions")}>
        {granted.length > 0 ? (
          <ul className="flex flex-col gap-0.5">
            {granted.map((s) => (
              <li key={s}>{scopes.word(s)}</li>
            ))}
          </ul>
        ) : (
          t("plugins.noPermissions")
        )}
      </Detail>
      <Detail term={t("plugins.hosts")}>
        {plugin.outboundHosts.length > 0 ? (
          <ul className="flex flex-col gap-0.5">
            {plugin.outboundHosts.map((h) => (
              <li key={h} className="break-all">
                {h === ANY_HOST ? t("plugins.anyHost") : h}
              </li>
            ))}
          </ul>
        ) : (
          t("plugins.noHosts")
        )}
      </Detail>
    </dl>
  );
}
