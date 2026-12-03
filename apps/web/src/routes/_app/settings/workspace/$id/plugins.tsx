import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MultiPluginCard } from "../../../../../components/plugins/MultiPluginCard";
import { PluginCard } from "../../../../../components/plugins/PluginCard";
import { SectionHeading } from "../../../../../components/ui/page-header";
import { EmptyState, ErrorState, Skeleton } from "../../../../../components/ui/states";
import { useProjectAccess } from "../../../../../lib/me";
import { type Installation, type Plugin, pluginsQuery } from "../../../../../lib/plugins";

/**
 * Workspace → Plugins (feature 011 User Stories 1 and 3): the plugins this deployment offers and
 * the ones installed here. Workspace admins install, configure, review and uninstall them, and
 * read each one's delivery log; Members and Viewers read only (FR-002). Plugins added more than
 * once, like Webhooks (feature 012), list each of their installations.
 */
export const Route = createFileRoute("/_app/settings/workspace/$id/plugins")({
  component: PluginsPage,
});

interface Entry {
  key: string;
  plugin: Plugin | undefined;
  /** One for a plugin installed once; all of them for one added several times (012). */
  installations: Installation[];
}

/**
 * Every offered plugin, plus any installed one the deployment no longer binds or lists. A plugin
 * that's neither installed nor available isn't offered.
 */
function entriesOf(plugins: readonly Plugin[], installations: readonly Installation[]): Entry[] {
  const byPlugin = Map.groupBy(installations, (i) => i.pluginId);
  const listed = plugins
    .map((plugin) => ({ key: plugin.id, plugin, installations: byPlugin.get(plugin.id) ?? [] }))
    .filter((e) => e.plugin.available || e.installations.length > 0);
  const orphans = [...byPlugin]
    .filter(([pluginId]) => !plugins.some((p) => p.id === pluginId))
    .flatMap(([, list]) => list.map((i) => ({ key: i.id, plugin: undefined, installations: [i] })));
  return [...listed, ...orphans];
}

function PluginsPage() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const plugins = useQuery(pluginsQuery(id));
  const { workspace, isAdmin } = useProjectAccess(id);
  const [notice, setNotice] = useState<string | null>(null);
  if (!workspace) return null;
  const data = plugins.data;
  const entries = data ? entriesOf(data.plugins, data.installations) : undefined;

  return (
    <section className="flex flex-col gap-3">
      <SectionHeading>{t("plugins.heading")}</SectionHeading>
      <p className="max-w-[70ch] text-sm text-muted">{t("plugins.intro")}</p>
      {notice ? (
        <p role="status" className="text-sm text-ink">
          {notice}
        </p>
      ) : null}
      {plugins.isError && !data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => plugins.refetch()}
          retrying={plugins.isFetching}
        />
      ) : !entries ? (
        <Skeleton rows={3} />
      ) : entries.length === 0 ? (
        <EmptyState>{t("plugins.empty")}</EmptyState>
      ) : (
        <ul aria-label={t("plugins.listTitle")} className="flex flex-col gap-3">
          {entries.map((e) =>
            e.plugin?.instances ? (
              <MultiPluginCard
                key={e.key}
                workspaceId={id}
                plugin={e.plugin}
                installations={e.installations}
                isAdmin={workspace.role === "admin"}
                canManage={isAdmin}
                onNotice={setNotice}
              />
            ) : (
              <PluginCard
                key={e.key}
                workspaceId={id}
                plugin={e.plugin}
                installation={e.installations[0]}
                isAdmin={workspace.role === "admin"}
                canManage={isAdmin}
                onNotice={setNotice}
              />
            ),
          )}
        </ul>
      )}
    </section>
  );
}
