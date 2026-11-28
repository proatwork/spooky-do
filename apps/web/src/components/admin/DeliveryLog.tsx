/**
 * The delivery log (feature 007 User Story 5, contracts/ui-contract.md): each email newest
 * first, with a status filter, "Load more" paging and the 30-day retention note.
 */
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type Delivery, type DeliveryFilter, deliveriesQuery } from "../../lib/email";
import { formatDateTime } from "../../lib/format";
import { Button } from "../ui/button";
import { SectionHeading } from "../ui/page-header";
import { SegmentedControl } from "../ui/segmented-control";
import { EmptyState, ErrorState, Skeleton } from "../ui/states";

function Row({ d }: { d: Delivery }) {
  const { t } = useTranslation();
  const status = {
    sent: t("adminEmail.logStatusSent"),
    failed: t("adminEmail.logStatusFailed"),
    pending: t("adminEmail.logStatusPending"),
  }[d.status];
  return (
    <tr className="border-t border-line align-top">
      <td className="px-3 py-2 whitespace-nowrap text-muted">
        <time dateTime={new Date(d.createdAt).toISOString()}>{formatDateTime(d.createdAt)}</time>
      </td>
      <td className="px-3 py-2 break-all">{d.recipient}</td>
      <td className="px-3 py-2">
        {d.kind === "digest" ? t("adminEmail.logKindDigest") : t("adminEmail.logKindTest")}
      </td>
      <td className={`px-3 py-2 ${d.status === "failed" ? "font-medium text-danger" : ""}`}>
        {status}
      </td>
      <td className="px-3 py-2 tabular-nums">{d.attempts}</td>
      <td className="px-3 py-2 break-words text-muted">{d.error ?? d.providerMessageId ?? ""}</td>
    </tr>
  );
}

export function DeliveryLog({ id }: { id: string }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<DeliveryFilter>("all");
  const log = useInfiniteQuery(deliveriesQuery(filter));
  const items = log.data?.pages.flatMap((p) => p.items);

  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <SectionHeading>
        <span id={`${id}-title`}>{t("adminEmail.logTitle")}</span>
      </SectionHeading>
      <SegmentedControl
        label={t("adminEmail.logFilter")}
        value={filter}
        onValueChange={setFilter}
        options={[
          { value: "all", label: t("adminEmail.logFilterAll") },
          { value: "sent", label: t("adminEmail.logStatusSent") },
          { value: "failed", label: t("adminEmail.logStatusFailed") },
          { value: "pending", label: t("adminEmail.logStatusPending") },
        ]}
      />
      {log.isError && !log.data ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => log.refetch()}
          retrying={log.isFetching}
        />
      ) : !items ? (
        <Skeleton rows={3} />
      ) : items.length === 0 ? (
        <EmptyState>{t("adminEmail.logEmpty")}</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface-raised">
          <table className="w-full min-w-[40rem] text-left text-sm text-ink">
            <caption className="sr-only">{t("adminEmail.logCaption")}</caption>
            <thead className="text-xs text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("adminEmail.logTime")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("adminEmail.logRecipient")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("adminEmail.logKind")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("adminEmail.logStatus")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("adminEmail.logAttempts")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("adminEmail.logDetails")}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <Row key={d.id} d={d} />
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
          {t("adminEmail.logLoadMore")}
        </Button>
      ) : null}
      <p className="text-xs text-muted">{t("adminEmail.logRetention")}</p>
    </section>
  );
}
