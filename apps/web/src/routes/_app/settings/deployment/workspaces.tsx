import { type UseQueryResult, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AddMemberDialog } from "../../../../components/admin/AddMemberDialog";
import { WorkspaceNameDialog } from "../../../../components/admin/WorkspaceNameDialog";
import { Button } from "../../../../components/ui/button";
import { ConfirmDialog } from "../../../../components/ui/confirm-dialog";
import { PageHeader, SectionHeading } from "../../../../components/ui/page-header";
import { EmptyState, ErrorState, Skeleton } from "../../../../components/ui/states";
import { ApiError, api, unwrap } from "../../../../lib/api";
import { meQuery } from "../../../../lib/me";
import { type WorkspaceListItem, workspaceKeys, workspacesQuery } from "../../../../lib/workspaces";

/** /settings/deployment/workspaces: create, rename, archive, restore and add members (FR-009). */
export const Route = createFileRoute("/_app/settings/deployment/workspaces")({
  component: AdminWorkspacesPage,
});

type Pending =
  | { kind: "rename" | "archive" | "restore" | "addMember"; workspace: WorkspaceListItem }
  | { kind: "create" }
  | null;

function WorkspaceRows({
  query,
  empty,
  actions,
}: {
  query: UseQueryResult<WorkspaceListItem[]>;
  empty: string;
  actions: (w: WorkspaceListItem) => React.ReactNode;
}) {
  const { t } = useTranslation();
  const workspaces = query.data;
  if (query.isError && !workspaces) {
    return (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  if (!workspaces) return <Skeleton rows={3} />;
  if (workspaces.length === 0) return <EmptyState>{empty}</EmptyState>;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-surface-raised">
      {workspaces.map((w) => (
        <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <span className="min-w-0 text-sm font-medium break-words text-ink">{w.name}</span>
          <div className="flex flex-wrap gap-2">{actions(w)}</div>
        </li>
      ))}
    </ul>
  );
}

/** Turns a failed call into an Error carrying the sentence to show. */
async function orMessage<T>(call: Promise<T>, fallback: string): Promise<T> {
  try {
    return await call;
  } catch (e) {
    throw e instanceof ApiError ? e : new Error(fallback);
  }
}

function AdminWorkspacesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const active = useQuery(workspacesQuery(false));
  const archived = useQuery(workspacesQuery(true));
  const [pending, setPending] = useState<Pending>(null);
  const close = () => setPending(null);
  const target = pending && pending.kind !== "create" ? pending.workspace : null;
  const isOpen = (kind: NonNullable<Pending>["kind"]) => pending?.kind === kind;

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: workspaceKeys.all }),
      queryClient.invalidateQueries({ queryKey: meQuery.queryKey }),
    ]);
  const run = async (call: Promise<Response>) => {
    await orMessage(unwrap(call), t("common.unexpectedError"));
    await refresh();
  };
  /** Runs `call` on the workspace the open dialog is about. */
  const onTarget =
    <A extends unknown[]>(call: (id: string, ...args: A) => Promise<Response>) =>
    (...args: A) =>
      target ? run(call(target.id, ...args)) : Promise.resolve();

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={t("adminWorkspaces.title")}
        action={
          <Button onClick={() => setPending({ kind: "create" })}>
            {t("adminWorkspaces.create")}
          </Button>
        }
      />
      <WorkspaceRows
        query={active}
        empty={t("adminWorkspaces.none")}
        actions={(w) => (
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPending({ kind: "addMember", workspace: w })}
            >
              {t("adminWorkspaces.addMember")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPending({ kind: "rename", workspace: w })}
            >
              {t("adminWorkspaces.rename")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPending({ kind: "archive", workspace: w })}
            >
              {t("adminWorkspaces.archive")}
            </Button>
          </>
        )}
      />
      <section className="flex flex-col gap-3">
        <SectionHeading>{t("adminWorkspaces.archivedHeading")}</SectionHeading>
        <WorkspaceRows
          query={archived}
          empty={t("adminWorkspaces.noArchived")}
          actions={(w) => (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPending({ kind: "restore", workspace: w })}
            >
              {t("adminWorkspaces.restore")}
            </Button>
          )}
        />
      </section>

      <WorkspaceNameDialog
        open={isOpen("create")}
        onOpenChange={(open) => !open && close()}
        title={t("adminWorkspaces.createTitle")}
        submitLabel={t("adminWorkspaces.create")}
        onSubmit={(name) => run(api.api.workspaces.$post({ json: { name } }))}
      />
      <WorkspaceNameDialog
        open={isOpen("rename")}
        onOpenChange={(open) => !open && close()}
        title={target ? t("adminWorkspaces.renameTitle", { name: target.name }) : ""}
        submitLabel={t("adminWorkspaces.rename")}
        initialName={target?.name ?? ""}
        onSubmit={onTarget((id, name: string) =>
          api.api.workspaces[":id"].$patch({ param: { id }, json: { name } }),
        )}
      />
      <ConfirmDialog
        open={isOpen("archive")}
        onOpenChange={(open) => !open && close()}
        title={t("adminWorkspaces.archive")}
        message={target ? t("adminWorkspaces.archiveConfirm", { name: target.name }) : null}
        confirmLabel={t("adminWorkspaces.archive")}
        danger
        onConfirm={onTarget((id) => api.api.workspaces[":id"].archive.$post({ param: { id } }))}
      />
      <ConfirmDialog
        open={isOpen("restore")}
        onOpenChange={(open) => !open && close()}
        title={t("adminWorkspaces.restore")}
        message={target ? t("adminWorkspaces.restoreConfirm", { name: target.name }) : null}
        confirmLabel={t("adminWorkspaces.restore")}
        onConfirm={onTarget((id) => api.api.workspaces[":id"].restore.$post({ param: { id } }))}
      />
      <AddMemberDialog workspace={isOpen("addMember") ? target : null} onClose={close} />
    </div>
  );
}
