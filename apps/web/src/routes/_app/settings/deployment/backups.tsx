import { DATABASE_WARN_BYTES } from "@ppm/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../../components/ui/button";
import { ErrorText } from "../../../../components/ui/field";
import { PageHeader } from "../../../../components/ui/page-header";
import { EmptyState, ErrorState, Skeleton } from "../../../../components/ui/states";
import { ApiError } from "../../../../lib/api";
import {
  type Backup,
  backupDownloadUrl,
  backupKeys,
  backupsQuery,
  startBackup,
} from "../../../../lib/backups";
import { formatBytes, formatDateTime, formatNumber } from "../../../../lib/format";

/**
 * /settings/deployment/backups (feature 015 User Story 3): the daily backups with their status, size and rows,
 * "Back up now", downloads, and the database's size against D1's limit.
 */
export const Route = createFileRoute("/_app/settings/deployment/backups")({
  component: AdminBackupsPage,
});

const STATUS_STYLE: Record<Backup["status"], string> = {
  running: "border-line-strong text-ink",
  complete: "border-line-strong text-ink",
  failed: "border-danger text-danger",
};

function StatusBadge({ backup }: { backup: Backup }) {
  const { t } = useTranslation();
  const label: Record<Backup["status"], string> = {
    running: t("backups.statusRunning"),
    complete: t("backups.statusComplete"),
    failed: t("backups.statusFailed"),
  };
  return (
    <span className={`rounded border px-1.5 text-xs ${STATUS_STYLE[backup.status]}`}>
      {label[backup.status]}
    </span>
  );
}

function AdminBackupsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const list = useQuery(backupsQuery);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = list.data?.backups.some((b) => b.status === "running") ?? false;

  async function start() {
    setStarting(true);
    setError(null);
    try {
      await startBackup();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    } finally {
      setStarting(false);
      await queryClient.invalidateQueries({ queryKey: backupKeys.all });
    }
  }

  let body: React.ReactNode;
  if (list.isError && !list.data) {
    body = (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => list.refetch()}
        retrying={list.isFetching}
      />
    );
  } else if (!list.data) {
    body = <Skeleton rows={4} />;
  } else if (list.data.backups.length === 0) {
    body = <EmptyState>{t("backups.empty")}</EmptyState>;
  } else {
    body = (
      <table aria-label={t("backups.listLabel")} className="w-full text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th className="py-2 pr-4 font-medium">{t("backups.colStarted")}</th>
            <th className="py-2 pr-4 font-medium">{t("backups.colStatus")}</th>
            <th className="py-2 pr-4 font-medium">{t("backups.colSize")}</th>
            <th className="py-2 pr-4 font-medium">{t("backups.colRows")}</th>
            <th className="py-2 font-medium">
              <span className="sr-only">{t("backups.download")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.data.backups.map((b) => (
            <tr key={b.id} className="border-t border-line align-top">
              <td className="py-2 pr-4 text-ink">{formatDateTime(b.startedAt)}</td>
              <td className="py-2 pr-4">
                <StatusBadge backup={b} />
                {b.status === "failed" && b.error ? (
                  <p className="mt-1 max-w-[50ch] text-xs text-danger">{b.error}</p>
                ) : null}
              </td>
              <td className="py-2 pr-4 text-ink">{formatBytes(b.bytes)}</td>
              <td className="py-2 pr-4 text-ink">{formatNumber(b.rows)}</td>
              <td className="py-2">
                {b.status === "complete" ? (
                  <a href={backupDownloadUrl(b.id)} download className="text-accent underline">
                    {t("backups.download")}
                  </a>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("backups.title")}
        description={t("backups.intro")}
        action={
          <div className="flex flex-col items-end gap-1">
            <Button
              onClick={() => void start()}
              pending={starting}
              disabled={running}
              aria-describedby={running ? "backup-running" : undefined}
            >
              {t("backups.start")}
            </Button>
            {running ? (
              <span id="backup-running" className="text-xs text-muted">
                {t("backups.running")}
              </span>
            ) : null}
          </div>
        }
      >
        {list.data ? (
          <div className="flex flex-col gap-1 text-sm">
            <p className="text-ink">
              {t("backups.databaseSize", { size: formatBytes(list.data.databaseBytes) })}
            </p>
            {list.data.databaseBytes >= DATABASE_WARN_BYTES ? (
              <p role="alert" className="text-danger">
                {t("backups.nearLimit")}
              </p>
            ) : null}
          </div>
        ) : null}
      </PageHeader>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {body}
      <p className="text-sm text-muted">{t("backups.restoreHelp")}</p>
    </div>
  );
}
