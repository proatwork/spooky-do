import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InboxList } from "../../components/notifications/InboxList";
import { Button } from "../../components/ui/button";
import { PageHeader } from "../../components/ui/page-header";
import { Switch } from "../../components/ui/switch";
import {
  readAllOptimistically,
  rememberedUnreadOnly,
  rememberUnreadOnly,
  unreadCountQuery,
} from "../../lib/notifications";

interface InboxSearch {
  unread?: "1";
}

/**
 * The inbox (feature 006 User Story 3, contracts/ui-contract.md "Inbox"): one list across the
 * person's workspaces. `?unread=1` mirrors the "Unread only" switch, which this browser remembers.
 */
export const Route = createFileRoute("/_app/inbox")({
  validateSearch: (search: Record<string, unknown>): InboxSearch =>
    search.unread === "1" || search.unread === 1 ? { unread: "1" } : {},
  component: InboxPage,
});

function InboxPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: "/inbox" });
  const search = Route.useSearch();
  const unreadOnly =
    search.unread === "1" || (search.unread === undefined && rememberedUnreadOnly());
  const { data: unread = 0 } = useQuery(unreadCountQuery);
  const [error, setError] = useState<string | null>(null);

  const setUnreadOnly = (on: boolean) => {
    rememberUnreadOnly(on);
    void navigate({ search: on ? { unread: "1" } : {}, replace: true });
  };

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <PageHeader
        title={t("inbox.title")}
        description={unread > 0 ? t("inbox.unreadHeading", { unread }) : undefined}
        action={
          <Button
            variant="secondary"
            size="sm"
            disabled={unread === 0}
            onClick={() => {
              setError(null);
              readAllOptimistically(queryClient).catch(() =>
                setError(t("notifications.saveFailed")),
              );
            }}
          >
            {t("inbox.markAllRead")}
          </Button>
        }
      >
        <Switch
          label={t("inbox.unreadOnly")}
          checked={unreadOnly}
          onCheckedChange={setUnreadOnly}
        />
      </PageHeader>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <InboxList unreadOnly={unreadOnly} />
    </div>
  );
}
