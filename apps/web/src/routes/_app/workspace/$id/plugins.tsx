import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PluginCard } from "../../../../components/plugins/PluginCard";
import { SectionHeading } from "../../../../components/ui/page-header";
import { EmptyState, ErrorState, Skeleton } from "../../../../components/ui/states";
import { useProjectAccess } from "../../../../lib/me";
import { type Installation, type Plugin, pluginsQuery } from "../../../../lib/plugins";

/**
 * Workspace → Plugins (feature 011 User Stories 1 and 3): the plugins this deployment offers and
 * the ones installed here. Workspace admins install, configure, review and uninstall them, and
 * read each one's delivery log; Members and Viewers read only (FR-002).
 */
export const Route = createFileRoute("/_app/workspace/$id/plugins")({
  component: PluginsPage,
});

interface Entry {
  key: string;
  plugin: Plugin | undefined;
  installation: Installation | undefined;
}

/**
 * Every offered plugin, plus any installed one the deployment no longer binds or lists. A plugin
 * that's neither installed nor available isn't offered.
 */
function entriesOf(plugins: readonly Plugin[], installations: readonly Installation[]): Entry[] {
  const byPlugin = new Map(installations.map((i) => [i.pluginId, i]));
  const listed = plugins
    .map((plugin) => ({ key: plugin.id, plugin, installation: byPlugin.get(plugin.id) }))
    .filter((e) => e.plugin.available || e.installation);
  const orphans = installations
    .filter((i) => !plugins.some((p) => p.id === i.pluginId))
    .map((installation) => ({ key: installation.pluginId, plugin: undefined, installation }));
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
          {entries.map((e) => (
            <PluginCard
              key={e.key}
              workspaceId={id}
              plugin={e.plugin}
              installation={e.installation}
              isAdmin={workspace.role === "admin"}
              canManage={isAdmin}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
