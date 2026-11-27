/**
 * The audit log as sentences, newest first, 50 at a time (spec User Story 8 scenario 3, FR-024).
 * Workspace names come from `GET /me`, which lists every workspace for deployment admins.
 */
import { WORKSPACE_ROLES, type WorkspaceRole } from "@ppm/shared";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { type AuditContext, auditQuery, auditSentence } from "../lib/audit";
import { formatDateTime } from "../lib/format";
import { meQuery } from "../lib/me";
import { useProviderLabel } from "../lib/providers";
import { useRoleLabel } from "../lib/workspaces";
import { Button } from "./ui/button";

function isRole(value: string): value is WorkspaceRole {
  return (WORKSPACE_ROLES as readonly string[]).includes(value);
}

function useAuditContext(): AuditContext {
  const { t } = useTranslation();
  const roleLabel = useRoleLabel();
  const providerLabel = useProviderLabel();
  const { data: me } = useQuery(meQuery);
  const names = new Map(me?.workspaces.map((w) => [w.id, w.name]));
  return {
    t,
    workspaceName: (id) => names.get(id),
    roleLabel: (role) => (isRole(role) ? roleLabel(role) : role),
    providerLabel,
  };
}

export function AuditLog({ workspaceId }: { workspaceId?: string }) {
  const { t } = useTranslation();
  const ctx = useAuditContext();
  const audit = useInfiniteQuery(auditQuery(workspaceId));
  const entries = audit.data?.pages.flatMap((page) => page.entries);

  if (audit.isError) return <p role="alert">{t("common.unexpectedError")}</p>;
  if (!entries) return <p className="text-sm text-muted">{t("common.loading")}</p>;
  if (entries.length === 0) return <p className="text-sm text-muted">{t("audit.empty")}</p>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="divide-y divide-line">
        {entries.map((entry) => (
          <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
            <span className="text-sm">{auditSentence(entry, ctx)}</span>
            <time dateTime={new Date(entry.at).toISOString()} className="text-xs text-muted">
              {formatDateTime(entry.at)}
            </time>
          </li>
        ))}
      </ul>
      {audit.hasNextPage ? (
        <Button
          variant="secondary"
          className="self-start"
          disabled={audit.isFetchingNextPage}
          onClick={() => audit.fetchNextPage()}
        >
          {t("audit.loadMore")}
        </Button>
      ) : null}
    </div>
  );
}
