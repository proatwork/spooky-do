/**
 * T123: the live client (contracts/live-channel.md). A fake socket stands in for the server;
 * partysocket's real reconnect logic runs on fake timers.
 */
import "../src/i18n";
import { LIVE_CLOSE_SESSION_ENDED, LIVE_PING_INTERVAL_MS, type LiveMessage } from "@ppm/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEACTIVATED_SIGN_IN_PATH,
  type LiveNotice,
  liveUrl,
  parseLiveMessage,
  SIGN_IN_PATH,
  startLiveClient,
} from "../src/lib/live";
import type { Me } from "../src/lib/me";
import { workspaceKeys } from "../src/lib/workspaces";
import { callsTo, type Handlers, json, mockFetch, newQueryClient } from "./helpers";

const SESSION_ID = "s1";
const HR = { id: "hr", name: "HR", role: "member" as const, archived: false };
const ENG = { id: "eng", name: "Engineering", role: "admin" as const, archived: false };
const ME: Me = {
  user: {
    id: "u1",
    name: "Bo Li",
    email: "bo@example.com",
    image: null,
    position: null,
    isDeploymentAdmin: false,
    mustChangePassword: false,
    appearance: { theme: "auto", accent: "blue" },
    timeZone: "UTC",
  },
  workspaces: [ENG, HR],
};
/** partysocket waits 1 s before the first reconnect (RECONNECT_OPTIONS). */
const FIRST_RECONNECT_MS = 1_000;

class FakeSocket extends EventTarget {
  static instances: FakeSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  readyState = 0;
  binaryType = "blob";
  sent: string[] = [];
  closedWith: number | undefined;
  constructor(readonly url: string) {
    super();
    FakeSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close(code?: number) {
    this.closedWith = code ?? 1000;
    this.readyState = 3;
  }
  // Server side:
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
  push(message: Partial<LiveMessage> & { type: string }) {
    this.dispatchEvent(
      new MessageEvent("message", { data: JSON.stringify({ at: Date.now(), ...message }) }),
    );
  }
  drop(code = 1006) {
    this.readyState = 3;
    const event = Object.assign(new Event("close"), { code, reason: "", wasClean: false });
    this.dispatchEvent(event);
  }
  static latest(): FakeSocket {
    const socket = FakeSocket.instances.at(-1);
    if (!socket) throw new Error("no socket yet");
    return socket;
  }
}

function setup({ path = "/workspace/hr", handlers = {} as Handlers } = {}) {
  const calls = mockFetch({
    "GET /api/me": () => json(ME),
    "GET /api/auth/get-session": () => json({ user: ME.user, session: { id: SESSION_ID } }),
    ...handlers,
  });
  const queryClient = newQueryClient();
  queryClient.setQueryData(["me"], ME);
  queryClient.setQueryData(workspaceKeys.members("hr"), [{ userId: "u1" }]);
  queryClient.setQueryData(workspaceKeys.invitations("hr"), []);
  const notices: LiveNotice[] = [];
  const navigate = vi.fn();
  const client = startLiveClient(SESSION_ID, {
    queryClient,
    notify: (n) => notices.push(n),
    navigate,
    currentPath: () => path,
    WebSocket: FakeSocket,
    origin: "https://ppm.test",
  });
  return { calls, queryClient, notices, navigate, client };
}

/** Lets partysocket create its socket (it connects after a promise tick). */
async function connected(): Promise<FakeSocket> {
  await vi.advanceTimersByTimeAsync(0);
  const socket = FakeSocket.latest();
  socket.open();
  return socket;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.instances = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("live channel URL and parsing", () => {
  it("follows the page protocol", () => {
    expect(liveUrl("https://ppm.test")).toBe("wss://ppm.test/ws/user");
    expect(liveUrl("http://localhost:8788")).toBe("ws://localhost:8788/ws/user");
  });

  it("ignores pongs and anything that isn't a message", () => {
    expect(parseLiveMessage("pong")).toBeNull();
    expect(parseLiveMessage("{not json")).toBeNull();
    expect(parseLiveMessage(JSON.stringify({ hello: 1 }))).toBeNull();
    expect(parseLiveMessage(JSON.stringify({ type: "ACCOUNT_DEACTIVATED", at: 1 }))).toEqual({
      type: "ACCOUNT_DEACTIVATED",
      at: 1,
    });
  });
});

describe("live client", () => {
  it("connects to /ws/user and pings every 30 s while open", async () => {
    const { client } = setup();
    const socket = await connected();
    expect(socket.url).toBe("wss://ppm.test/ws/user");

    await vi.advanceTimersByTimeAsync(LIVE_PING_INTERVAL_MS);
    expect(socket.sent).toEqual(["ping"]);
    client.stop();
  });

  const ME_WITHOUT_HR: Me = { ...ME, workspaces: ME.workspaces.filter((w) => w.id !== "hr") };
  const removedFromHr = { "GET /api/me": () => json(ME_WITHOUT_HR) };

  it("ACCESS_REVOKED wipes the workspace, shows the notice and leaves the open workspace", async () => {
    const { queryClient, notices, navigate, client } = setup({ handlers: removedFromHr });
    const socket = await connected();

    socket.push({
      type: "ACCESS_REVOKED",
      workspaceId: "hr",
      workspaceName: "HR",
      byAdminName: "Ana Pop",
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(notices).toEqual([{ kind: "removed", workspace: "HR", admin: "Ana Pop" }]);
    expect(navigate).toHaveBeenCalledWith("/");
    expect(queryClient.getQueryData(workspaceKeys.members("hr"))).toBeUndefined();
    expect(queryClient.getQueryData(workspaceKeys.invitations("hr"))).toBeUndefined();
    client.stop();
  });

  it("ACCESS_REVOKED for a deployment admin who keeps access shows nothing and stays", async () => {
    // /api/me still lists HR: deployment admins have Admin rights everywhere (FR-016a).
    const { notices, navigate, client } = setup();
    const socket = await connected();
    socket.push({
      type: "ACCESS_REVOKED",
      workspaceId: "hr",
      workspaceName: "HR",
      byAdminName: "Ana Pop",
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(notices).toEqual([]);
    expect(navigate).not.toHaveBeenCalled();
    client.stop();
  });

  it("after a reconnect, drops cached data of workspaces that disappeared from /api/me", async () => {
    const { queryClient, client } = setup({ handlers: removedFromHr });
    const socket = await connected();
    socket.close(1006);
    await vi.advanceTimersByTimeAsync(FIRST_RECONNECT_MS + 10);
    FakeSocket.latest().open();
    await vi.advanceTimersByTimeAsync(0);
    expect(queryClient.getQueryData(workspaceKeys.members("hr"))).toBeUndefined();
    client.stop();
    void socket;
  });

  it("ACCESS_REVOKED for another workspace stays on the page", async () => {
    const { notices, navigate, client } = setup({
      path: "/workspace/eng",
      handlers: removedFromHr,
    });
    const socket = await connected();

    socket.push({
      type: "ACCESS_REVOKED",
      workspaceId: "hr",
      workspaceName: "HR",
      byAdminName: "A",
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(notices).toHaveLength(1);
    expect(navigate).not.toHaveBeenCalled();
    client.stop();
  });

  it("bySelf messages update data without a notice", async () => {
    const { queryClient, notices, navigate, client } = setup({ handlers: removedFromHr });
    const socket = await connected();

    socket.push({
      type: "ACCESS_REVOKED",
      workspaceId: "hr",
      workspaceName: "HR",
      byAdminName: "Bo Li",
      bySelf: true,
    });
    socket.push({ type: "ROLE_CHANGED", workspaceId: "eng", role: "viewer", bySelf: true });
    await vi.advanceTimersByTimeAsync(0);

    expect(notices).toEqual([]);
    expect(navigate).toHaveBeenCalledWith("/");
    expect(queryClient.getQueryData(workspaceKeys.members("hr"))).toBeUndefined();
    client.stop();
  });

  it("ROLE_CHANGED updates the role, refetches /api/me and names the workspace", async () => {
    const { calls, queryClient, notices, client } = setup();
    const socket = await connected();
    const before = callsTo(calls, "GET", "/api/me").length;

    socket.push({ type: "ROLE_CHANGED", workspaceId: "hr", role: "viewer" });
    await vi.advanceTimersByTimeAsync(0);

    expect(notices).toEqual([{ kind: "roleChanged", workspace: "HR", role: "viewer" }]);
    expect(callsTo(calls, "GET", "/api/me").length).toBe(before + 1);
    expect(queryClient.getQueryData(workspaceKeys.invitations("hr"))).toBeUndefined();
    client.stop();
  });

  it("WORKSPACE_ARCHIVED marks it read-only and says so", async () => {
    const { queryClient, notices, client } = setup({
      handlers: {
        "GET /api/me": () => json({ ...ME, workspaces: [ENG, { ...HR, archived: true }] }),
      },
    });
    const socket = await connected();

    socket.push({ type: "WORKSPACE_ARCHIVED", workspaceId: "hr" });
    await vi.advanceTimersByTimeAsync(0);

    expect(notices).toEqual([{ kind: "archived", workspace: "HR" }]);
    const me = queryClient.getQueryData<Me>(["me"]);
    expect(me?.workspaces.find((w) => w.id === "hr")?.archived).toBe(true);
    client.stop();
  });

  it("SESSIONS_ENDED for another session changes nothing", async () => {
    const { navigate, queryClient, client } = setup();
    const socket = await connected();

    socket.push({ type: "SESSIONS_ENDED", sessionIds: ["other"] });
    await vi.advanceTimersByTimeAsync(0);

    expect(navigate).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(["me"])).toBeDefined();
    expect(socket.closedWith).toBeUndefined();
    client.stop();
  });

  it.each([
    [["s1"], SIGN_IN_PATH],
    ["all", SIGN_IN_PATH],
  ] as const)(
    "SESSIONS_ENDED %o closes the socket, clears the cache and signs out",
    async (sessionIds, href) => {
      const { navigate, queryClient } = setup();
      const socket = await connected();

      socket.push({ type: "SESSIONS_ENDED", sessionIds: sessionIds as string[] | "all" });
      await vi.advanceTimersByTimeAsync(0);

      expect(socket.closedWith).toBeDefined();
      expect(queryClient.getQueryData(["me"])).toBeUndefined();
      expect(navigate).toHaveBeenCalledWith(href);
    },
  );

  it("ACCOUNT_DEACTIVATED goes to sign-in with the deactivated notice, even after the 4001 close", async () => {
    const { navigate, queryClient } = setup();
    const socket = await connected();

    socket.push({ type: "ACCOUNT_DEACTIVATED" });
    socket.drop(LIVE_CLOSE_SESSION_ENDED);
    await vi.advanceTimersByTimeAsync(FIRST_RECONNECT_MS * 4);

    expect(navigate.mock.calls).toEqual([[DEACTIVATED_SIGN_IN_PATH]]);
    expect(queryClient.getQueryData(["me"])).toBeUndefined();
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("close code 4001 ends the session for good, with no reconnect", async () => {
    const { navigate } = setup();
    const socket = await connected();

    socket.drop(LIVE_CLOSE_SESSION_ENDED);
    await vi.advanceTimersByTimeAsync(FIRST_RECONNECT_MS * 4);

    expect(navigate).toHaveBeenCalledWith(SIGN_IN_PATH);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("reconnects after a drop and refetches /api/me", async () => {
    const { calls, navigate, client } = setup();
    const first = await connected();
    const before = callsTo(calls, "GET", "/api/me").length;

    first.drop();
    await vi.advanceTimersByTimeAsync(FIRST_RECONNECT_MS);
    const second = FakeSocket.latest();
    expect(second).not.toBe(first);
    second.open();
    await vi.advanceTimersByTimeAsync(0);

    expect(callsTo(calls, "GET", "/api/me").length).toBe(before + 1);
    expect(navigate).not.toHaveBeenCalled();
    client.stop();
  });

  it("a reconnect whose /api/me says 401 signs out", async () => {
    const { navigate } = setup({
      handlers: {
        "GET /api/me": () => json({ code: "UNAUTHENTICATED", message: "Sign in." }, 401),
      },
    });
    const first = await connected();

    first.drop();
    await vi.advanceTimersByTimeAsync(FIRST_RECONNECT_MS);
    FakeSocket.latest().open();
    await vi.advanceTimersByTimeAsync(0);

    expect(navigate).toHaveBeenCalledWith(SIGN_IN_PATH);
  });

  it("a refused upgrade (401/403) with no session left closes for good", async () => {
    const { navigate, calls } = setup({
      handlers: { "GET /api/auth/get-session": () => json(null) },
    });
    await vi.advanceTimersByTimeAsync(0);

    // The browser reports a refused upgrade as a plain close, before any open.
    FakeSocket.latest().drop();
    await vi.advanceTimersByTimeAsync(0);

    expect(callsTo(calls, "GET", "/api/auth/get-session")).toHaveLength(1);
    expect(navigate).toHaveBeenCalledWith(SIGN_IN_PATH);
    const count = FakeSocket.instances.length;
    await vi.advanceTimersByTimeAsync(FIRST_RECONNECT_MS * 4);
    expect(FakeSocket.instances).toHaveLength(count);
  });

  it("a refused upgrade while still signed in keeps retrying", async () => {
    const { navigate, client } = setup();
    await vi.advanceTimersByTimeAsync(0);

    FakeSocket.latest().drop();
    await vi.advanceTimersByTimeAsync(FIRST_RECONNECT_MS);

    expect(navigate).not.toHaveBeenCalled();
    expect(FakeSocket.instances).toHaveLength(2);
    client.stop();
  });

  it("stop() closes the socket and ignores later messages", async () => {
    const { notices, client } = setup();
    const socket = await connected();

    client.stop();
    socket.push({ type: "ROLE_CHANGED", workspaceId: "hr", role: "viewer" });
    await vi.advanceTimersByTimeAsync(LIVE_PING_INTERVAL_MS);

    expect(socket.closedWith).toBeDefined();
    expect(notices).toEqual([]);
    expect(socket.sent).toEqual([]);
  });
});
