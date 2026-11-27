/**
 * The client side of a project's live hub (feature 003 contracts/live-channel.md "Project hub").
 * While a board, list or task of the project is on screen, other people's changes arrive here and
 * the affected data is fetched again. After every reconnect everything open is refetched, so a
 * message missed while disconnected can't leave the screen stale.
 */
import {
  LIVE_PING,
  LIVE_PING_INTERVAL_MS,
  PROJECT_LIVE_PATH,
  type ProjectLiveMessage,
} from "@ppm/shared";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import ReconnectingWebSocket from "partysocket/ws";
import { useEffect, useSyncExternalStore } from "react";
import { RECONNECT_OPTIONS } from "./live";
import { projectKeys } from "./projects";
import { taskKeys } from "./tasks";

/** Who archived a task someone has open, by ref (FR-033). */
const archivedBy = new Map<string, string>();
const listeners = new Set<() => void>();
const notify = () => {
  for (const l of listeners) l();
};

export function useArchivedBy(ref: string): string | undefined {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => archivedBy.get(ref.toUpperCase()),
  );
}

export function projectLiveUrl(origin: string, workspaceId: string, projectId: string): string {
  const url = new URL(`${PROJECT_LIVE_PATH}/${workspaceId}/${projectId}`, origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

/** Applies one hub message: refetch what it names. */
export function applyProjectMessage(
  queryClient: QueryClient,
  workspaceId: string,
  message: ProjectLiveMessage,
) {
  void queryClient.invalidateQueries({
    queryKey: taskKeys.project(workspaceId, message.projectKey),
  });
  void queryClient.invalidateQueries({ queryKey: projectKeys.all(workspaceId) });
  if ("ref" in message) {
    void queryClient.invalidateQueries({ queryKey: ["task", workspaceId] });
  }
  if (message.type === "TASK_ARCHIVED") {
    archivedBy.set(message.ref.toUpperCase(), message.byName);
    notify();
  } else if (message.type === "TASK_RESTORED") {
    archivedBy.delete(message.ref.toUpperCase());
    notify();
  }
}

/** Keeps a project's live hub open while the calling screen is mounted. */
export function useProjectLive(workspaceId: string, projectId: string | undefined) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!projectId || typeof WebSocket === "undefined") return;
    let opens = 0;
    const socket = new ReconnectingWebSocket(
      projectLiveUrl(window.location.origin, workspaceId, projectId),
      undefined,
      RECONNECT_OPTIONS,
    );
    const ping = setInterval(() => {
      if (socket.readyState === socket.OPEN) socket.send(LIVE_PING);
    }, LIVE_PING_INTERVAL_MS);
    socket.addEventListener("open", () => {
      opens++;
      if (opens > 1) {
        void queryClient.invalidateQueries({ queryKey: ["tasks", workspaceId] });
        void queryClient.invalidateQueries({ queryKey: ["task", workspaceId] });
        void queryClient.invalidateQueries({ queryKey: projectKeys.all(workspaceId) });
      }
    });
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string" || !event.data.startsWith("{")) return;
      try {
        applyProjectMessage(queryClient, workspaceId, JSON.parse(event.data) as ProjectLiveMessage);
      } catch {
        // Not a message we know; ignore it.
      }
    });
    return () => {
      clearInterval(ping);
      socket.close();
    };
  }, [workspaceId, projectId, queryClient]);
}
