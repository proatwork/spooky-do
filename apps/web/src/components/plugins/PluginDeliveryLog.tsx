/**
 * An installation's delivery log (feature 011 User Story 3; FR-010; feature 012 FR-010): its
 * deliveries newest first, with a status filter, "Load more", "Redeliver" on delivered and failed
 * ones, "Redeliver all failed", test deliveries marked "Test", and the 30-day retention note.
 * Workspace admins only; redelivering needs a workspace that isn't archived.
 */
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import {
  answerText,
  type DeliveryFilter,
  type DeliveryStatus,
  type PluginDelivery,
  pluginDeliveriesQuery,
  pluginKeys,
  redeliverDelivery,
  redeliverFailedDeliveries,
} from "../../lib/plugins";
import { Button } from "../ui/button";
import { ErrorText } from "../ui/field";
import { SegmentedControl } from "../ui/segmented-control";
import { EmptyState, ErrorState, Skeleton } from "../ui/states";

function useStatusLabel(): (status: DeliveryStatus) => string {
  const { t } = useTranslation();
  return (status) =>
    ({
      delivered: t("plugins.log.delivered"),
      pending: t("plugins.log.retrying"),
      failed: t("plugins.log.failed"),
    })[status];
}

function Row({
  d,
  canReplay,
  onReplay,
}: {
  d: PluginDelivery;
  canReplay: boolean;
  onReplay: (d: PluginDelivery) => Promise<void>;
}) {
  const { t } = useTranslation();
  const statusLabel = useStatusLabel();
  const [busy, setBusy] = useState(false);
  const text = answerText(d.lastAnswer);
  const answer =
    d.lastStatus !== null && text
      ? t("plugins.log.answerWithStatus", { status: d.lastStatus, answer: text })
      : (text ?? (d.lastStatus !== null ? String(d.lastStatus) : ""));
  return (
    <tr className="border-t border-line align-top">
      <td className="px-3 py-2 whitespace-nowrap text-muted">
        <time dateTime={new Date(d.createdAt).toISOString()}>{formatDateTime(d.createdAt)}</time>
      </td>
      <td className="px-3 py-2 text-xs break-all">
        <span className="font-mono">{d.event}</span>
        {d.test ? (
          <span className="ml-2 rounded border border-line-strong px-1 text-ink">
            {t("plugins.log.test")}
          </span>
        ) : null}
      </td>
      <td className="px-3 py-2 font-mono text-xs break-all">{d.subjectId}</td>
      <td className={`px-3 py-2 ${d.status === "failed" ? "font-medium text-danger" : ""}`}>
        {statusLabel(d.status)}
      </td>
      <td className="px-3 py-2 tabular-nums">{d.attempts}</td>
      <td className="px-3 py-2 break-words text-muted">{answer}</td>
      <td className="px-3 py-2">
        {canReplay && d.status !== "pending" ? (
          <Button
            variant="secondary"
            size="sm"
            aria-label={t("plugins.log.redeliverOf", { event: d.event, subject: d.subjectId })}
            pending={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onReplay(d);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("plugins.log.redeliver")}
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

export function PluginDeliveryLog({
  workspaceId,
  installationId,
  pluginName,
  failed,
  canReplay,
}: {
  workspaceId: string;
  installationId: string;
  /** The installation's name. */
  pluginName: string;
  /** The installation's failed deliveries; "Redeliver all failed" needs at least one. */
  failed: number;
  /** Admins of a workspace that isn't archived. */
  canReplay: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const statusLabel = useStatusLabel();
  const titleId = useId();
  const [filter, setFilter] = useState<DeliveryFilter>("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [replayingAll, setReplayingAll] = useState(false);
  const log = useInfiniteQuery(pluginDeliveriesQuery(workspaceId, installationId, filter));
  const items = log.data?.pages.flatMap((p) => p.items);

  /** The log's pages and the failed count on the plugin both change. */
  const refresh = () => queryClient.invalidateQueries({ queryKey: pluginKeys.all(workspaceId) });

  async function run(action: () => Promise<string>) {
    setNotice(null);
    setError(null);
    try {
      setNotice(await action());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("common.unexpectedError"));
    }
    await refresh();
  }

  const replayOne = (d: PluginDelivery) =>
    run(async () => {
      await redeliverDelivery(workspaceId, installationId, d.id);
      return t("plugins.log.replayed");
    });

  async function replayAll() {
    setReplayingAll(true);
    await run(async () => {
      const { queued } = await redeliverFailedDeliveries(workspaceId, installationId);
      return t("plugins.log.queued", { count: queued });
    });
    setReplayingAll(false);
  }

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <h4 id={titleId} className="text-base font-semibold text-ink">
        {t("plugins.log.title", { plugin: pluginName })}
      </h4>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SegmentedControl
          label={t("plugins.log.filter")}
          value={filter}
          onValueChange={setFilter}
          options={[
            { value: "all", label: t("plugins.log.all") },
            { value: "delivered", label: statusLabel("delivered") },
            { value: "pending", label: statusLabel("pending") },
            { value: "failed", label: statusLabel("failed") },
          ]}
        />
        {canReplay ? (
          <Button
            variant="secondary"
            disabled={failed === 0}
            pending={replayingAll}
            onClick={replayAll}
          >
            {t("plugins.log.redeliverAll")}
          </Button>
        ) : null}
      </div>
      {error ? <ErrorText>{error}</ErrorText> : null}
      {notice ? (
        <p role="status" className="text-sm text-ink">
          {notice}
        </p>
      ) : null}
      {log.isError && !log.data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => log.refetch()}
          retrying={log.isFetching}
        />
      ) : !items ? (
        <Skeleton rows={3} />
      ) : items.length === 0 ? (
        <EmptyState>{t("plugins.log.empty")}</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface-raised">
          <table className="w-full min-w-[44rem] text-left text-sm text-ink">
            <caption className="sr-only">
              {t("plugins.log.caption", { plugin: pluginName })}
            </caption>
            <thead className="text-xs text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("plugins.log.time")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("plugins.log.event")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("plugins.log.subject")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("plugins.log.status")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("plugins.log.attempts")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("plugins.log.answer")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <span className="sr-only">{t("plugins.log.redeliver")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <Row key={d.id} d={d} canReplay={canReplay} onReplay={replayOne} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {log.hasNextPage ? (
        <Button
          variant="secondary"
          className="self-start"
          pending={log.isFetchingNextPage}
          onClick={() => log.fetchNextPage()}
        >
          {t("plugins.log.loadMore")}
        </Button>
      ) : null}
      <p className="text-xs text-muted">{t("plugins.log.retention")}</p>
    </section>
  );
}
