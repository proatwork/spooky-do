/**
 * "Connected apps" on the profile (feature 013 User Story 1 scenario 4, FR-004): the AI clients
 * this person allowed, and Disconnect, which ends a client's access at once.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { disconnectMcpClient, type McpClient, mcpClientsQuery } from "../../lib/oauth";
import { Button } from "../ui/button";
import { ConfirmDialog } from "../ui/confirm-dialog";
import { ErrorState, Skeleton } from "../ui/states";

export function ConnectedApps() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const clients = useQuery(mcpClientsQuery);
  const [confirming, setConfirming] = useState<McpClient | null>(null);
  // After the last client goes, focus moves to the sentence that replaced the list (WCAG 2.4.3).
  const [focusEmpty, setFocusEmpty] = useState(false);
  const emptyText = useRef<HTMLParagraphElement>(null);
  const empty = clients.data?.clients.length === 0;
  useEffect(() => {
    if (focusEmpty && empty) {
      emptyText.current?.focus();
      setFocusEmpty(false);
    }
  }, [focusEmpty, empty]);

  if (clients.isError && !clients.data) {
    return (
      <ErrorState
        message={t("common.unexpectedError")}
        onRetry={() => clients.refetch()}
        retrying={clients.isFetching}
      />
    );
  }
  if (!clients.data) return <Skeleton rows={2} />;
  if (clients.data.clients.length === 0) {
    return (
      <p ref={emptyText} tabIndex={-1} className="text-sm text-muted">
        {t("profile.appsEmpty")}
      </p>
    );
  }

  async function disconnect(client: McpClient) {
    try {
      await disconnectMcpClient(client.clientId);
    } catch (e) {
      // Already gone (another tab): the list catches up below.
      if (!(e instanceof ApiError && e.code === "NOT_FOUND")) throw e;
    }
    if (clients.data?.clients.length === 1) setFocusEmpty(true);
    await queryClient.invalidateQueries({ queryKey: mcpClientsQuery.queryKey });
  }

  return (
    <>
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface-raised">
        {clients.data.clients.map((client) => (
          <li
            key={client.clientId}
            className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
          >
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium text-ink">{client.name}</span>
              <span className="truncate text-muted">
                {client.redirectHost} ·{" "}
                {t("profile.appConnected", {
                  date: formatDate(new Date(client.connectedAt).toISOString()),
                })}
              </span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              aria-label={t("profile.appDisconnectLabel", { client: client.name })}
              onClick={() => setConfirming(client)}
            >
              {t("profile.appDisconnect")}
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
        title={t("profile.appDisconnectTitle", { client: confirming?.name ?? "" })}
        message={t("profile.appDisconnectConfirm", { client: confirming?.name ?? "" })}
        confirmLabel={t("profile.appDisconnect")}
        danger
        onConfirm={() => (confirming ? disconnect(confirming) : Promise.resolve())}
      />
    </>
  );
}
