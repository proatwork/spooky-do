/**
 * A plugin added more than once per workspace (feature 012 FR-001), e.g. Webhooks: what it does,
 * then each of its installations with name, address (admins only), events, projects and status.
 * Admins add one ("Add webhook") with a name, its settings, events and projects; the generated
 * signing secret is shown once. Each one can be changed, turned off and on, sent a test event,
 * have its secret regenerated, its log read, and be deleted. Everyone else reads only.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import {
  type GeneratedSecrets,
  type Installation,
  type InstallationFilters,
  installPlugin,
  isSecretState,
  type Plugin,
  pluginKeys,
  type SettingsInput,
  uninstallPlugin,
  updateInstallation,
  useEventWords,
  useScopeWords,
} from "../../lib/plugins";
import { projectsQuery } from "../../lib/projects";
import { workspaceKeys } from "../../lib/workspaces";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { Dialog } from "../ui/dialog";
import { ErrorText, Field, LABEL_CLASS } from "../ui/field";
import { EmptyState } from "../ui/states";
import { InstallationControls, SecretOnceDialog, StatusBadge } from "./InstallationControls";
import { Detail, HostsSentence, NOTICE_CLASS, PluginDetails } from "./PluginCard";
import { PluginDeliveryLog } from "./PluginDeliveryLog";
import { PluginSettingsForm } from "./PluginSettingsForm";

const WEBHOOK_ITEM = "webhook";

interface FilterValues {
  name: string;
  events: string[];
  whole: boolean;
  projectIds: string[];
}

type FilterErrors = Partial<Record<"name" | "events" | "projects", string>>;

function initialFilters(plugin: Plugin, installation?: Installation): FilterValues {
  return {
    name: installation?.name ?? "",
    events: installation?.events ?? plugin.events.map((e) => e.name),
    whole: !installation?.projectIds,
    projectIds: installation?.projectIds ?? [],
  };
}

function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="inline-flex items-center gap-2 text-sm text-ink">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/** Name, events and projects: what's set per installation rather than per plugin. */
function FilterFields({
  workspaceId,
  plugin,
  values,
  errors,
  onChange,
}: {
  workspaceId: string;
  plugin: Plugin;
  values: FilterValues;
  errors: FilterErrors;
  onChange: (values: FilterValues) => void;
}) {
  const { t } = useTranslation();
  const eventWord = useEventWords();
  const projects = useQuery(projectsQuery(workspaceId));
  const known = new Set((projects.data ?? []).map((p) => p.id));
  const staleIds = projects.data ? values.projectIds.filter((id) => !known.has(id)) : [];
  const eventsId = useId();
  const projectsId = useId();
  const toggle = (list: string[], item: string, on: boolean) =>
    on ? [...new Set([...list, item])] : list.filter((x) => x !== item);
  return (
    <>
      <Field
        label={t("plugins.instance.name")}
        required
        value={values.name}
        maxLength={60}
        onChange={(e) => onChange({ ...values, name: e.target.value })}
        error={errors.name}
      />
      <fieldset aria-labelledby={eventsId} className="flex flex-col gap-1.5">
        <legend id={eventsId} className={LABEL_CLASS}>
          {t("plugins.instance.events")}
        </legend>
        {plugin.events.map((e) => (
          <Checkbox
            key={e.name}
            label={eventWord(e.name)}
            checked={values.events.includes(e.name)}
            onChange={(on) => onChange({ ...values, events: toggle(values.events, e.name, on) })}
          />
        ))}
        {errors.events ? <ErrorText>{errors.events}</ErrorText> : null}
      </fieldset>
      <fieldset aria-labelledby={projectsId} className="flex flex-col gap-1.5">
        <legend id={projectsId} className={LABEL_CLASS}>
          {t("plugins.instance.projects")}
        </legend>
        <label className="inline-flex items-center gap-2 text-sm text-ink">
          <input
            type="radio"
            name={projectsId}
            checked={values.whole}
            onChange={() => onChange({ ...values, whole: true })}
          />
          {t("plugins.instance.wholeWorkspace")}
        </label>
        <label className="inline-flex items-center gap-2 text-sm text-ink">
          <input
            type="radio"
            name={projectsId}
            checked={!values.whole}
            onChange={() => onChange({ ...values, whole: false })}
          />
          {t("plugins.instance.chosenProjects")}
        </label>
        {!values.whole ? (
          <div className="flex flex-col gap-1 pl-6">
            {(projects.data ?? []).map((p) => (
              <Checkbox
                key={p.id}
                label={`${p.key} · ${p.name}`}
                checked={values.projectIds.includes(p.id)}
                onChange={(on) =>
                  onChange({ ...values, projectIds: toggle(values.projectIds, p.id, on) })
                }
              />
            ))}
            {/* Chosen before it was archived or deleted: shown, so it can be unticked. */}
            {staleIds.map((id) => (
              <Checkbox
                key={id}
                label={t("plugins.instance.unavailableProject")}
                checked
                onChange={() =>
                  onChange({ ...values, projectIds: values.projectIds.filter((x) => x !== id) })
                }
              />
            ))}
          </div>
        ) : null}
        {errors.projects ? <ErrorText>{errors.projects}</ErrorText> : null}
      </fieldset>
    </>
  );
}

/** The add or change dialog's form: name, events and projects, then the plugin's settings. */
function InstanceForm({
  workspaceId,
  plugin,
  installation,
  intro,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  workspaceId: string;
  plugin: Plugin;
  installation?: Installation;
  intro?: ReactNode;
  submitLabel: string;
  onSubmit: (body: { settings: SettingsInput } & InstallationFilters) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState(() => initialFilters(plugin, installation));
  const [errors, setErrors] = useState<FilterErrors>({});
  const change = (next: FilterValues) => {
    setFilters(next);
    setErrors({});
  };

  function check(): boolean {
    const next: FilterErrors = {};
    if (filters.name.trim() === "") next.name = t("plugins.required");
    if (filters.events.length === 0) next.events = t("plugins.instance.pickEvent");
    if (!filters.whole && filters.projectIds.length === 0) {
      next.projects = t("plugins.instance.pickProject");
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  return (
    <PluginSettingsForm
      fields={plugin.settings}
      installation={installation}
      intro={intro}
      extra={
        <FilterFields
          workspaceId={workspaceId}
          plugin={plugin}
          values={filters}
          errors={errors}
          onChange={change}
        />
      }
      beforeSubmit={check}
      formError={(e) =>
        e.code === "INSTALLATION_LIMIT" && plugin.instances?.itemName === WEBHOOK_ITEM
          ? t("plugins.webhooks.limit", { max: Number(e.details.max ?? plugin.instances.max) })
          : null
      }
      submitLabel={submitLabel}
      onCancel={onCancel}
      onSubmit={(settings) =>
        onSubmit({
          settings,
          name: filters.name.trim(),
          events: filters.events,
          projectIds: filters.whole ? null : filters.projectIds,
        })
      }
    />
  );
}

function InstanceRow({
  workspaceId,
  plugin,
  installation,
  item,
  isAdmin,
  canManage,
  onNotice,
}: {
  workspaceId: string;
  plugin: Plugin | undefined;
  installation: Installation;
  item: string;
  isAdmin: boolean;
  canManage: boolean;
  onNotice: (text: string) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const eventWord = useEventWords();
  const projects = useQuery({ ...projectsQuery(workspaceId), enabled: !!installation.projectIds });
  const titleId = useId();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const name = installation.name;
  const url = Object.entries(installation.settings).find(
    ([key, value]) =>
      plugin?.settings.find((f) => f.key === key)?.type === "url" && !isSecretState(value),
  )?.[1];
  const events = installation.events ?? (plugin?.events ?? []).map((e) => e.name);
  // Never raw IDs: unknown ones (archived or deleted) get a word; nothing until loaded.
  const projectNames = installation.projectIds?.map(
    (id) =>
      projects.data?.find((p) => p.id === id)?.key ?? t("plugins.instance.unavailableProject"),
  );
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: pluginKeys.all(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: workspaceKeys.members(workspaceId) }),
    ]);

  return (
    <li aria-labelledby={titleId} className="flex flex-col gap-2 border-t border-line pt-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h4 id={titleId} className="font-semibold break-words text-ink">
          {name}
        </h4>
        <StatusBadge installation={installation} />
      </div>
      <dl className="flex flex-col gap-1.5 text-sm">
        {typeof url === "string" ? (
          <Detail term={t("plugins.instance.address")}>
            <span className="break-all">{url}</span>
          </Detail>
        ) : null}
        <Detail term={t("plugins.instance.events")}>{events.map(eventWord).join(", ")}</Detail>
        <Detail term={t("plugins.instance.projects")}>
          {!projectNames
            ? t("plugins.instance.wholeWorkspace")
            : projects.data
              ? projectNames.join(", ")
              : t("plugins.instance.chosenProjects")}
        </Detail>
      </dl>
      {isAdmin && installation.counts.failed > 0 ? (
        <p className="text-sm font-medium text-danger">
          {t("plugins.failedCount", { count: installation.counts.failed })}
        </p>
      ) : null}
      {isAdmin ? (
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
          {canManage && plugin?.available ? (
            <Button
              variant="secondary"
              aria-label={t("plugins.changeSettingsOf", { plugin: name })}
              onClick={() => setEditing(true)}
            >
              {t("plugins.instance.change")}
            </Button>
          ) : null}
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
          {canManage ? (
            <Button
              variant="secondary"
              aria-label={t("plugins.instance.deleteTitle", { name })}
              onClick={() => setDeleting(true)}
            >
              {t("plugins.instance.delete")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {isAdmin && showLog ? (
        <PluginDeliveryLog
          workspaceId={workspaceId}
          installationId={installation.id}
          pluginName={name}
          failed={installation.counts.failed}
          canReplay={canManage && installation.status === "active"}
        />
      ) : null}
      {canManage && plugin ? (
        <Dialog
          open={editing}
          onOpenChange={setEditing}
          title={t("plugins.settingsTitle", { plugin: name })}
        >
          <InstanceForm
            workspaceId={workspaceId}
            plugin={plugin}
            installation={installation}
            submitLabel={t("common.save")}
            onCancel={() => setEditing(false)}
            onSubmit={async (body) => {
              await updateInstallation(workspaceId, installation.id, body);
              await queryClient.invalidateQueries({ queryKey: pluginKeys.all(workspaceId) });
              setEditing(false);
              onNotice(t("plugins.settingsSaved", { plugin: name }));
            }}
          />
        </Dialog>
      ) : null}
      {canManage ? (
        <ConfirmDialog
          open={deleting}
          danger
          onOpenChange={setDeleting}
          title={t("plugins.instance.deleteTitle", { name })}
          message={t("plugins.instance.deleteConfirm", { item, name })}
          confirmLabel={t("plugins.instance.delete")}
          onConfirm={async () => {
            try {
              await uninstallPlugin(workspaceId, installation.id);
            } catch (e) {
              throw new Error(e instanceof ApiError ? e.message : t("common.unexpectedError"));
            }
            await refresh();
            onNotice(t("plugins.instance.deleted", { name }));
          }}
        />
      ) : null}
    </li>
  );
}

export function MultiPluginCard({
  workspaceId,
  plugin,
  installations,
  isAdmin,
  canManage,
  onNotice,
}: {
  workspaceId: string;
  plugin: Plugin;
  installations: readonly Installation[];
  isAdmin: boolean;
  canManage: boolean;
  onNotice: (text: string) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const scopes = useScopeWords();
  const titleId = useId();
  const [adding, setAdding] = useState(false);
  const [secrets, setSecrets] = useState<GeneratedSecrets | null>(null);
  const item = plugin.instances?.itemName ?? "";
  const max = plugin.instances?.max ?? 1;
  const full = installations.length >= max;

  async function add(body: { settings: SettingsInput } & InstallationFilters) {
    const out = await installPlugin(workspaceId, plugin.id, body);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: pluginKeys.all(workspaceId) }),
      queryClient.invalidateQueries({ queryKey: workspaceKeys.members(workspaceId) }),
    ]);
    setAdding(false);
    onNotice(t("plugins.instance.added", { name: out.installation.name }));
    if (Object.keys(out.secrets).length > 0) setSecrets(out.secrets);
  }

  return (
    <li
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-lg border border-line bg-surface-raised px-4 py-4"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 id={titleId} className="text-base font-semibold break-words text-ink">
          {plugin.name}
        </h3>
        <span className="text-xs text-muted">
          {t("plugins.version", { version: plugin.version })}
        </span>
      </div>
      <p className="max-w-[70ch] text-sm text-ink">{plugin.description}</p>
      <PluginDetails plugin={plugin} granted={plugin.scopes} />
      {isAdmin && installations.length > 0 && !plugin.available ? (
        <p role="status" className={NOTICE_CLASS}>
          {t("plugins.unavailable")}
        </p>
      ) : null}
      {canManage && plugin.available ? (
        <Button className="self-start" disabled={full} onClick={() => setAdding(true)}>
          {t("plugins.instance.add", { item })}
        </Button>
      ) : null}
      {installations.length === 0 ? (
        <EmptyState>
          {item === WEBHOOK_ITEM ? t("plugins.webhooks.empty") : t("plugins.instance.empty")}
        </EmptyState>
      ) : (
        <ul
          aria-label={t("plugins.instance.listOf", { plugin: plugin.name })}
          className="flex flex-col gap-3"
        >
          {installations.map((i) => (
            <InstanceRow
              key={i.id}
              workspaceId={workspaceId}
              plugin={plugin}
              installation={i}
              item={item}
              isAdmin={isAdmin}
              canManage={canManage}
              onNotice={onNotice}
            />
          ))}
        </ul>
      )}
      {canManage ? (
        <Dialog open={adding} onOpenChange={setAdding} title={t("plugins.instance.add", { item })}>
          <InstanceForm
            workspaceId={workspaceId}
            plugin={plugin}
            intro={
              <>
                {plugin.scopes.length > 0 ? (
                  <p className="text-sm text-ink">
                    {t("plugins.asksTo", {
                      plugin: plugin.name,
                      permissions: scopes.list(plugin.scopes),
                    })}
                  </p>
                ) : null}
                <HostsSentence hosts={plugin.outboundHosts} />
              </>
            }
            submitLabel={t("plugins.instance.addSubmit")}
            onCancel={() => setAdding(false)}
            onSubmit={add}
          />
        </Dialog>
      ) : null}
      <SecretOnceDialog secrets={secrets} plugin={plugin} onClose={() => setSecrets(null)} />
    </li>
  );
}
