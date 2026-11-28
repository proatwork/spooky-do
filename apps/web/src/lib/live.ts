/**
 * The live channel (contracts/live-channel.md, FR-014, SC-003): one WebSocket per signed-in tab
 * that makes lost access take effect on screens already open. Messages carry only IDs and codes;
 * the wording comes from the catalog (AccessNotice). Access checks never rely on this channel:
 * every API request checks again, so a missed message costs freshness, not safety.
 */
import {
  LIVE_CLOSE_SESSION_ENDED,
  LIVE_PING,
  LIVE_PING_INTERVAL_MS,
  LIVE_PONG,
  type LiveMessage,
  type WorkspaceRole,
} from "@ppm/shared";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import ReconnectingWebSocket, { type Options } from "partysocket/ws";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "./api";
import { type Me, meQuery } from "./me";
import { myTasksKeys } from "./my-tasks";
import { notificationKeys } from "./notifications";
import { sessionQuery } from "./session";
import { forgetWorkspace, workspaceKeys } from "./workspaces";

export const LIVE_PATH = "/ws/user";
/** Reconnect backoff (contracts/live-channel.md "Reconnecting"): 1 s, doubling, capped at 30 s. */
export const RECONNECT_OPTIONS = {
  minReconnectionDelay: 1_000,
  reconnectionDelayGrowFactor: 2,
  maxReconnectionDelay: 30_000,
  // Never queue pings or anything else while disconnected.
  maxEnqueuedMessages: 0,
} as const satisfies Options;

export const SIGN_IN_PATH = "/sign-in";
export const DEACTIVATED_SIGN_IN_PATH = "/sign-in?error=ACCOUNT_DEACTIVATED";
/** Where someone goes when they lose the workspace they're looking at: "/" picks another. */
export const HOME_PATH = "/";
/** HTTP statuses meaning the session is gone, from the probe after a refused connection. */
const SIGNED_OUT_STATUSES = new Set([401, 403]);
const WORKSPACE_PATH = /^\/workspace\/([^/?#]+)/;

export type LiveNotice =
  | { kind: "removed"; workspace: string; admin: string }
  | { kind: "roleChanged"; workspace: string; role: WorkspaceRole }
  | { kind: "archived"; workspace: string };

export interface LiveDeps {
  queryClient: QueryClient;
  /** Shows a notice. Never called for `bySelf` messages (constitution X, XIII). */
  notify: (notice: LiveNotice) => void;
  /** Client-side navigation, e.g. the router's. */
  navigate: (href: string) => void;
  /** The current path, to tell whether the person is looking at an affected workspace. */
  currentPath: () => string;
  /** The socket class; tests pass a fake. */
  WebSocket?: Options["WebSocket"];
  /** The page origin, for the ws: or wss: URL. */
  origin?: string;
}

export interface LiveClient {
  /** Closes the socket for good, e.g. on sign-out. */
  stop: () => void;
}

/** `ws://host/ws/user` or `wss://…`, following the page's protocol. */
export function liveUrl(origin: string): string {
  const url = new URL(LIVE_PATH, origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

/** Parses a server message; anything else (including "pong") is null. */
export function parseLiveMessage(data: unknown): LiveMessage | null {
  if (typeof data !== "string" || data === LIVE_PONG) return null;
  try {
    const message = JSON.parse(data) as Partial<LiveMessage> | null;
    return message && typeof message.type === "string" ? (message as LiveMessage) : null;
  } catch {
    return null;
  }
}

/** The workspace id in a /workspace/{id}/… path. */
export function workspaceInPath(path: string): string | undefined {
  return WORKSPACE_PATH.exec(path)?.[1];
}

function cachedWorkspaceName(queryClient: QueryClient, id: string): string | undefined {
  return queryClient.getQueryData<Me>(meQuery.queryKey)?.workspaces.find((w) => w.id === id)?.name;
}

function updateCachedWorkspaces(
  queryClient: QueryClient,
  update: (workspaces: Me["workspaces"]) => Me["workspaces"],
) {
  queryClient.setQueryData<Me>(meQuery.queryKey, (me) =>
    me ? { ...me, workspaces: update(me.workspaces) } : me,
  );
}

/** Refetches `GET /api/me`. Resolves to false when the session turned out to be gone. */
async function refetchMe(queryClient: QueryClient): Promise<boolean> {
  try {
    await queryClient.fetchQuery({ ...meQuery, staleTime: 0 });
    return true;
  } catch (error) {
    return !(error instanceof ApiError && SIGNED_OUT_STATUSES.has(error.status));
  }
}

/**
 * Applies one message. Exported for tests; `end` leaves the app after the session ended.
 * Cached data is fixed up first, then refetched, so the screen never shows lost access.
 */
export async function handleLiveMessage(
  message: LiveMessage,
  deps: LiveDeps & { sessionId: string; end: (href: string) => void },
): Promise<void> {
  const { queryClient, notify } = deps;
  const quiet = message.bySelf === true;
  switch (message.type) {
    case "ACCESS_REVOKED": {
      forgetWorkspace(queryClient, message.workspaceId);
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      await refetchMe(queryClient);
      // A deployment admin keeps access to every workspace (FR-016a): losing a member row isn't
      // losing access, so only tell people who really can't open it any more.
      if (cachedWorkspaceName(queryClient, message.workspaceId) !== undefined) return;
      if (!quiet) {
        notify({ kind: "removed", workspace: message.workspaceName, admin: message.byAdminName });
      }
      if (workspaceInPath(deps.currentPath()) === message.workspaceId) deps.navigate(HOME_PATH);
      return;
    }
    case "ROLE_CHANGED": {
      const name = cachedWorkspaceName(queryClient, message.workspaceId);
      updateCachedWorkspaces(queryClient, (ws) =>
        ws.map((w) => (w.id === message.workspaceId ? { ...w, role: message.role } : w)),
      );
      // Admin-only reads such as pending invitations may be refused now.
      queryClient.removeQueries({ queryKey: workspaceKeys.invitations(message.workspaceId) });
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.members(message.workspaceId) });
      await refetchMe(queryClient);
      const workspace = name ?? cachedWorkspaceName(queryClient, message.workspaceId);
      if (!quiet && workspace) notify({ kind: "roleChanged", workspace, role: message.role });
      return;
    }
    case "WORKSPACE_ARCHIVED": {
      const name = cachedWorkspaceName(queryClient, message.workspaceId);
      updateCachedWorkspaces(queryClient, (ws) =>
        ws.map((w) => (w.id === message.workspaceId ? { ...w, archived: true } : w)),
      );
      if (!quiet && name) notify({ kind: "archived", workspace: name });
      await queryClient.invalidateQueries({ queryKey: workspaceKeys.all });
      await refetchMe(queryClient);
      return;
    }
    case "SESSIONS_ENDED": {
      const { sessionIds } = message;
      if (sessionIds === "all" || sessionIds.includes(deps.sessionId)) deps.end(SIGN_IN_PATH);
      return;
    }
    case "ACCOUNT_DEACTIVATED":
      deps.end(DEACTIVATED_SIGN_IN_PATH);
      return;
    // Feature 006 (contracts/live-channel.md "Notification messages").
    case "NOTIFICATIONS_CHANGED":
      queryClient.setQueryData(notificationKeys.count, message.unreadCount);
      await queryClient.invalidateQueries({ queryKey: ["notifications", "inbox"] });
      return;
    case "MY_TASKS_CHANGED":
      await queryClient.invalidateQueries({ queryKey: myTasksKeys.workspace(message.workspaceId) });
      return;
  }
}

/**
 * Opens the live channel for the signed-in session `sessionId`. After every reconnect it
 * refetches `GET /api/me`, so a message missed while disconnected can't leave stale access. The
 * socket closes for good when the session ends: SESSIONS_ENDED for this session,
 * ACCOUNT_DEACTIVATED, close code LIVE_CLOSE_SESSION_ENDED, or a refused reconnect while
 * the session is gone.
 */
export function startLiveClient(sessionId: string, deps: LiveDeps): LiveClient {
  const { queryClient } = deps;
  let ended = false;
  let opens = 0;
  let openedSinceClose = false;

  const socket = new ReconnectingWebSocket(
    liveUrl(deps.origin ?? window.location.origin),
    undefined,
    {
      ...RECONNECT_OPTIONS,
      ...(deps.WebSocket ? { WebSocket: deps.WebSocket } : {}),
      shouldReconnectOnClose: (event) => event.code !== LIVE_CLOSE_SESSION_ENDED,
    },
  );

  const ping = setInterval(() => {
    if (socket.readyState === socket.OPEN) socket.send(LIVE_PING);
  }, LIVE_PING_INTERVAL_MS);

  function stop() {
    if (ended) return;
    ended = true;
    clearInterval(ping);
    socket.close();
  }

  /** The first teardown wins, so a later close can't overwrite the deactivated notice. */
  function end(href: string) {
    if (ended) return;
    stop();
    queryClient.clear();
    deps.navigate(href);
  }

  socket.addEventListener("open", () => {
    opens++;
    openedSinceClose = true;
    // A notification pushed between loading the page and this socket opening would be missed:
    // the count is cheap to re-read (feature 006 research R8).
    if (opens === 1) void queryClient.invalidateQueries({ queryKey: notificationKeys.count });
    if (opens > 1) {
      // A message missed while disconnected can't leave stale access: refetch, then drop the cached
      // data of every workspace that is no longer in /api/me.
      const before = new Set(
        queryClient.getQueryData<Me>(meQuery.queryKey)?.workspaces.map((w) => w.id),
      );
      // Notifications and My tasks may have changed while away (feature 006 R8).
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
      void queryClient.invalidateQueries({ queryKey: myTasksKeys.all });
      void refetchMe(queryClient).then((signedIn) => {
        if (!signedIn) return end(SIGN_IN_PATH);
        const after = new Set(
          queryClient.getQueryData<Me>(meQuery.queryKey)?.workspaces.map((w) => w.id),
        );
        for (const id of before) if (!after.has(id)) forgetWorkspace(queryClient, id);
      });
    }
  });

  socket.addEventListener("message", (event) => {
    const message = parseLiveMessage(event.data);
    if (!message || ended) return;
    void handleLiveMessage(message, { ...deps, sessionId, end });
  });

  socket.addEventListener("close", (event) => {
    if (ended) return;
    if (event.code === LIVE_CLOSE_SESSION_ENDED) {
      end(SIGN_IN_PATH);
      return;
    }
    // A refused upgrade (401/403) looks like any dropped connection in the browser. When the
    // socket couldn't open at all, ask the server whether the session still exists.
    const refused = !openedSinceClose;
    openedSinceClose = false;
    if (!refused) return;
    void queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 }).then(
      (session) => {
        if (!session) end(SIGN_IN_PATH);
      },
      (error: unknown) => {
        if (error instanceof ApiError && SIGNED_OUT_STATUSES.has(error.status)) end(SIGN_IN_PATH);
      },
    );
  });

  return { stop };
}

export interface ShownNotice {
  id: number;
  notice: LiveNotice;
}

/**
 * Runs the live channel while this session exists, and collects its notices. It stops when the
 * session changes or the signed-in layout unmounts (sign-out).
 */
export function useLiveChannel(sessionId: string | undefined) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [notices, setNotices] = useState<ShownNotice[]>([]);

  useEffect(() => {
    if (!sessionId) return;
    let nextId = 0;
    const client = startLiveClient(sessionId, {
      queryClient,
      notify: (notice) => setNotices((shown) => [...shown, { id: nextId++, notice }]),
      navigate: (href) => void router.navigate({ href }),
      currentPath: () => router.state.location.pathname,
    });
    return client.stop;
  }, [sessionId, queryClient, router]);

  const dismiss = useCallback(
    (id: number) => setNotices((shown) => shown.filter((n) => n.id !== id)),
    [],
  );
  return { notices, dismiss };
}
