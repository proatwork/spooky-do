/**
 * Feature 011 User Stories 1 and 3 (spec Communication): Workspace → Plugins lists what the
 * deployment offers with permissions as words; admins install with a settings form built from the
 * manifest, change settings (secrets write-only), approve new permissions, uninstall after a
 * confirmation, and read and replay the delivery log; Members and Viewers read only.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Installation, type SettingField, settingsBody } from "../src/lib/plugins";
import { workspaceKeys } from "../src/lib/workspaces";
import { callsTo, type Handlers, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers } from "./support/projects";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PLUGINS_PATH = "/api/workspaces/eng/plugins";
const SAMPLE_PATH = `${PLUGINS_PATH}/sample`;
/** One installation's routes (feature 012). */
const PI1_PATH = "/api/workspaces/eng/installations/pi1";
const LOG_PATH = `${PI1_PATH}/deliveries`;
const MEMBERS_KEY = workspaceKeys.members("eng");

const SAMPLE = {
  id: "sample",
  name: "Sample",
  version: "1.0.0",
  description: "Counts completed tasks and new comments.",
  events: [
    { name: "task.completed", version: 1 },
    { name: "comment.created", version: 1 },
  ],
  scopes: ["tasks:read", "comments:write", "storage"],
  settings: [
    { key: "channel", label: "Channel", type: "text", required: true, generated: false },
    { key: "token", label: "API token", type: "secret", required: true, generated: false },
    {
      key: "mode",
      label: "Mode",
      type: "select",
      required: false,
      options: ["daily", "weekly"],
      generated: false,
    },
    { key: "loud", label: "Loud", type: "boolean", required: false, generated: false },
  ],
  schedules: ["0 6 * * *"],
  outboundHosts: ["hooks.example.com"],
  instances: null,
  retries: "standard",
  available: true,
};

const QUIET = {
  ...SAMPLE,
  id: "quiet",
  name: "Quiet",
  description: "Does nothing outside.",
  scopes: ["projects:read"],
  settings: [],
  outboundHosts: [],
};

const INSTALLED = {
  id: "pi1",
  pluginId: "sample",
  name: "Sample",
  robot: { userId: "r1", name: "Sample" },
  scopes: ["tasks:read", "comments:write", "storage"],
  pendingScopes: [] as string[],
  settings: { channel: "#ops", token: { set: true }, mode: "daily", loud: false },
  events: null,
  projectIds: null,
  status: "active",
  disabledReason: null,
  disabledAt: null,
  consecutiveFailures: 0,
  installedAt: 1,
  installedBy: "u1",
  counts: { failed: 2 },
};

function delivery(id: string, status: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    event: "task.completed",
    eventVersion: 1,
    subjectId: "t1",
    idempotencyKey: `k_${id}`,
    status,
    attempts: 1,
    maxAttempts: 5,
    test: false,
    nextAttemptAt: null,
    lastStatus: 200,
    lastAnswer: "ok",
    createdAt: Date.UTC(2026, 10, 30, 9, 0),
    updatedAt: Date.UTC(2026, 10, 30, 9, 0),
    ...overrides,
  };
}

function setup(
  role: string,
  list: { plugins: unknown[]; installations: unknown[] },
  extra: Handlers = {},
) {
  return mockFetch(
    projectHandlers([], {
      role,
      extra: { [`GET ${PLUGINS_PATH}`]: () => json(list), ...extra },
    }),
  );
}

async function card(name: string) {
  const heading = await screen.findByRole("heading", { name, level: 3 });
  const item = heading.closest("li");
  if (!item) throw new Error(`no card for ${name}`);
  return within(item);
}

describe("Workspace → Plugins", () => {
  it("lists each plugin with its events, permissions as words and the sites it contacts", async () => {
    setup("member", { plugins: [SAMPLE, QUIET], installations: [] });
    renderApp("/workspace/eng");
    // Feature 016: Settings at the bottom of the sidebar, then Plugins under the workspace heading.
    fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
    const nav = await screen.findByRole("navigation", { name: "Main" });
    fireEvent.click(await within(nav).findByRole("link", { name: "Plugins" }));

    expect(
      await screen.findByText(
        "Plugins add features to this workspace. Each one only does what its permissions allow.",
      ),
    ).toBeTruthy();
    const sample = await card("Sample");
    expect(sample.getByText("Counts completed tasks and new comments.")).toBeTruthy();
    expect(sample.getByText("task.completed")).toBeTruthy();
    expect(sample.getByText("comment.created")).toBeTruthy();
    for (const words of ["Read tasks", "Write comments", "Use its own storage"]) {
      expect(sample.getByText(words)).toBeTruthy();
    }
    expect(sample.queryByText("tasks:read")).toBeNull();
    expect(sample.getByText("hooks.example.com")).toBeTruthy();
    expect(sample.queryByText("Installed")).toBeNull();

    const quiet = await card("Quiet");
    expect(quiet.getByText("Read projects")).toBeTruthy();
    expect(quiet.getByText("No external sites")).toBeTruthy();
  });

  it("says when the deployment offers no plugins, leaving out ones it no longer binds", async () => {
    setup("admin", { plugins: [{ ...SAMPLE, available: false }], installations: [] });
    renderApp("/settings/workspace/eng/plugins");
    expect(await screen.findByText("This deployment doesn't offer any plugins yet.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Sample" })).toBeNull();
  });

  it("installs with the settings form: permissions, hosts, required fields and a secret", async () => {
    let installed = false;
    const calls = setup(
      "admin",
      { plugins: [SAMPLE], installations: [] },
      {
        [`GET ${PLUGINS_PATH}`]: () =>
          json({ plugins: [SAMPLE], installations: installed ? [INSTALLED] : [] }),
        [`POST ${SAMPLE_PATH}`]: () => {
          installed = true;
          return json({ installation: INSTALLED, secrets: {} }, 201);
        },
      },
    );
    const { queryClient } = renderApp("/settings/workspace/eng/plugins");
    queryClient.setQueryData(MEMBERS_KEY, []);
    fireEvent.click((await card("Sample")).getByRole("button", { name: "Install Sample" }));

    const dialog = within(await screen.findByRole("dialog", { name: "Install Sample" }));
    expect(
      dialog.getByText("Sample asks to: Read tasks, Write comments, Use its own storage."),
    ).toBeTruthy();
    expect(dialog.getByText("It contacts: hooks.example.com.")).toBeTruthy();
    const secret = dialog.getByLabelText("API token") as HTMLInputElement;
    expect(secret.type).toBe("password");

    fireEvent.click(dialog.getByRole("button", { name: "Install" }));
    expect(dialog.getAllByText("Fill in this field.")).toHaveLength(2);
    expect(callsTo(calls, "POST", SAMPLE_PATH)).toHaveLength(0);

    fireEvent.change(dialog.getByLabelText("Channel"), { target: { value: " #ops " } });
    fireEvent.change(secret, { target: { value: "s3cret" } });
    fireEvent.change(dialog.getByLabelText("Mode"), { target: { value: "weekly" } });
    fireEvent.click(dialog.getByRole("switch", { name: "Loud" }));
    fireEvent.click(dialog.getByRole("button", { name: "Install" }));

    expect((await screen.findByRole("status")).textContent).toBe("Sample is installed.");
    expect(callsTo(calls, "POST", SAMPLE_PATH).map((c) => c.body)).toEqual([
      { settings: { channel: "#ops", token: "s3cret", mode: "weekly", loud: true } },
    ]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await card("Sample")).getByText("Installed")).toBeTruthy();
    // The plugin's member joins Members and the pickers.
    expect(queryClient.getQueryState(MEMBERS_KEY)?.isInvalidated).toBe(true);
  });

  it("leaves out the hosts sentence when a plugin contacts no site", async () => {
    setup("admin", { plugins: [QUIET], installations: [] });
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click((await card("Quiet")).getByRole("button", { name: "Install Quiet" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Install Quiet" }));
    expect(dialog.getByText("Quiet asks to: Read projects.")).toBeTruthy();
    expect(dialog.queryByText(/It contacts/)).toBeNull();
  });

  it("shows a saved secret as write-only and sends only what changed", async () => {
    const calls = setup(
      "admin",
      { plugins: [SAMPLE], installations: [INSTALLED] },
      { [`PATCH ${PI1_PATH}`]: () => json({ installation: INSTALLED }) },
    );
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click(
      (await card("Sample")).getByRole("button", { name: "Change settings for Sample" }),
    );

    const dialog = within(await screen.findByRole("dialog", { name: "Settings for Sample" }));
    const secret = dialog.getByLabelText("API token") as HTMLInputElement;
    expect(secret.value).toBe("");
    expect(dialog.getByText("Saved. Enter a new value to replace it.")).toBeTruthy();
    expect((dialog.getByLabelText("Channel") as HTMLInputElement).value).toBe("#ops");

    fireEvent.change(dialog.getByLabelText("Channel"), { target: { value: "#dev" } });
    fireEvent.change(dialog.getByLabelText("Mode"), { target: { value: "" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));

    expect((await screen.findByRole("status")).textContent).toBe("Sample's settings are saved.");
    expect(callsTo(calls, "PATCH", PI1_PATH).map((c) => c.body)).toEqual([
      { settings: { channel: "#dev", mode: null } },
    ]);
  });

  it("sends a secret only once a new value is typed, and refuses an empty required field", async () => {
    const calls = setup(
      "admin",
      { plugins: [SAMPLE], installations: [INSTALLED] },
      { [`PATCH ${PI1_PATH}`]: () => json({ installation: INSTALLED }) },
    );
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click(
      (await card("Sample")).getByRole("button", { name: "Change settings for Sample" }),
    );
    const dialog = within(await screen.findByRole("dialog", { name: "Settings for Sample" }));

    fireEvent.change(dialog.getByLabelText("Channel"), { target: { value: "" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    // The saved secret counts as filled; only the emptied channel is refused.
    expect(dialog.getAllByText("Fill in this field.")).toHaveLength(1);
    expect(callsTo(calls, "PATCH", PI1_PATH)).toHaveLength(0);

    fireEvent.change(dialog.getByLabelText("Channel"), { target: { value: "#ops" } });
    fireEvent.change(dialog.getByLabelText("API token"), { target: { value: "n3w" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", PI1_PATH).map((c) => c.body)).toEqual([
        { settings: { token: "n3w" } },
      ]),
    );
  });

  it("shows the server's refusal under the field it names", async () => {
    setup(
      "admin",
      { plugins: [SAMPLE], installations: [] },
      {
        [`POST ${SAMPLE_PATH}`]: () =>
          json(
            {
              code: "VALIDATION_FAILED",
              message: "Check the highlighted fields.",
              details: { issues: [{ path: "settings.channel", message: "too long" }] },
            },
            422,
          ),
      },
    );
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click((await card("Sample")).getByRole("button", { name: "Install Sample" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Install Sample" }));
    fireEvent.change(dialog.getByLabelText("Channel"), { target: { value: "#ops" } });
    fireEvent.change(dialog.getByLabelText("API token"), { target: { value: "s3cret" } });
    fireEvent.click(dialog.getByRole("button", { name: "Install" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("Check this value.");
  });

  it("asks an admin to review new permissions, and approves them", async () => {
    const calls = setup(
      "admin",
      {
        plugins: [{ ...SAMPLE, scopes: [...SAMPLE.scopes, "labels:write"] }],
        installations: [{ ...INSTALLED, pendingScopes: ["labels:write"] }],
      },
      { [`PATCH ${PI1_PATH}`]: () => json({ installation: INSTALLED }) },
    );
    renderApp("/settings/workspace/eng/plugins");
    const sample = await card("Sample");
    expect(sample.getByRole("heading", { name: "Review new permissions" })).toBeTruthy();
    expect(
      sample.getByText(
        "Sample was updated and asks for more permissions: Create and change labels, and add them to tasks. It keeps its current ones until you approve.",
      ),
    ).toBeTruthy();
    fireEvent.click(sample.getByRole("button", { name: "Approve Sample's new permissions" }));
    await waitFor(() =>
      expect(callsTo(calls, "PATCH", PI1_PATH).map((c) => c.body)).toEqual([
        { approveScopes: true },
      ]),
    );
    expect((await screen.findByRole("status")).textContent).toBe("Sample has its new permissions.");
  });

  it("says when an installed plugin is no longer available, offering only Uninstall", async () => {
    setup("admin", {
      plugins: [{ ...SAMPLE, available: false }],
      installations: [
        INSTALLED,
        {
          ...INSTALLED,
          id: "pi2",
          pluginId: "gone",
          name: "Gone",
          robot: { userId: "r2", name: "Gone" },
        },
      ],
    });
    renderApp("/settings/workspace/eng/plugins");
    const unavailable =
      "This plugin isn't available in this deployment any more. Uninstall it, or ask the deployment admin.";
    for (const name of ["Sample", "Gone"]) {
      const item = await card(name);
      expect(item.getByText(unavailable)).toBeTruthy();
      expect(item.getByRole("button", { name: `Uninstall ${name}` })).toBeTruthy();
      expect(item.queryByRole("button", { name: `Install ${name}` })).toBeNull();
    }
    expect(
      (await card("Gone")).queryByRole("button", { name: "Change settings for Gone" }),
    ).toBeNull();
  });

  it("uninstalls only after a confirmation that states what happens", async () => {
    let installed = true;
    const calls = setup(
      "admin",
      { plugins: [SAMPLE], installations: [INSTALLED] },
      {
        [`GET ${PLUGINS_PATH}`]: () =>
          json({ plugins: [SAMPLE], installations: installed ? [INSTALLED] : [] }),
        [`DELETE ${PI1_PATH}`]: () => {
          installed = false;
          return json(null, 204);
        },
      },
    );
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click((await card("Sample")).getByRole("button", { name: "Uninstall Sample" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Uninstall Sample" }));
    expect(
      dialog.getByText(
        "Uninstall Sample? It stops at once, and its saved data is deleted. What it already did stays.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "DELETE", PI1_PATH)).toHaveLength(0);
    fireEvent.click(dialog.getByRole("button", { name: "Uninstall" }));
    expect((await screen.findByRole("status")).textContent).toBe("Sample is uninstalled.");
    expect(callsTo(calls, "DELETE", PI1_PATH)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText("Installed")).toBeNull());
  });
});

describe("the delivery log", () => {
  const FAILED = delivery("d3", "failed", {
    attempts: 5,
    lastStatus: 500,
    lastAnswer: "boom",
    subjectId: "t9",
  });
  const RETRYING = delivery("d2", "pending", { attempts: 2, lastStatus: null, lastAnswer: null });
  const DELIVERED = delivery("d1", "delivered");

  function openLog(extra: Handlers = {}) {
    const calls = setup(
      "admin",
      { plugins: [SAMPLE], installations: [INSTALLED] },
      {
        [`GET ${LOG_PATH}`]: (_b, url) => {
          const status = url.searchParams.get("status");
          if (status === "failed") return json({ items: [FAILED], nextCursor: null });
          if (url.searchParams.get("cursor") === "c2")
            return json({ items: [DELIVERED], nextCursor: null });
          return json({ items: [FAILED, RETRYING], nextCursor: "c2" });
        },
        ...extra,
      },
    );
    renderApp("/settings/workspace/eng/plugins");
    return calls;
  }

  it("lists deliveries newest first with status, attempts and the last answer, and loads more", async () => {
    const calls = openLog();
    const sample = await card("Sample");
    expect(sample.getByText("2 deliveries failed.")).toBeTruthy();
    expect(callsTo(calls, "GET", LOG_PATH)).toHaveLength(0);
    fireEvent.click(sample.getByRole("button", { name: "Delivery log for Sample" }));

    const table = await screen.findByRole("table", {
      name: "Deliveries to Sample in the last 30 days, newest first",
    });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[3]?.textContent)).toEqual([
      "Failed",
      "Retrying",
    ]);
    const failed = within(rows[0] as HTMLElement);
    expect(failed.getByText("task.completed")).toBeTruthy();
    expect(failed.getByText("t9")).toBeTruthy();
    expect(failed.getByText("5")).toBeTruthy();
    expect(failed.getByText("500: boom")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).queryByRole("button", { name: /^Redeliver/ })).toBeNull();
    expect(screen.getByText("Deliveries are kept for 30 days.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await within(table).findByText("Delivered")).toBeTruthy();
    expect(callsTo(calls, "GET", LOG_PATH).map((c) => c.search)).toContain("?cursor=c2");
  });

  it("filters by status", async () => {
    const calls = openLog();
    fireEvent.click(
      (await card("Sample")).getByRole("button", { name: "Delivery log for Sample" }),
    );
    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("radio", { name: "Failed" }));
    await waitFor(() =>
      expect(callsTo(calls, "GET", LOG_PATH).map((c) => c.search)).toContain("?status=failed"),
    );
    await waitFor(() =>
      expect(within(screen.getByRole("table")).queryByText("Retrying")).toBeNull(),
    );
  });

  it("redelivers one failed delivery, and all failed ones", async () => {
    const calls = openLog({
      [`POST ${LOG_PATH}/d3/redeliver`]: () => json({ delivery: { ...FAILED, status: "pending" } }),
      [`POST ${LOG_PATH}/redeliver-failed`]: () => json({ queued: 3 }),
    });
    fireEvent.click(
      (await card("Sample")).getByRole("button", { name: "Delivery log for Sample" }),
    );
    const table = await screen.findByRole("table");
    const before = callsTo(calls, "GET", LOG_PATH).length;
    fireEvent.click(within(table).getByRole("button", { name: "Redeliver task.completed for t9" }));
    expect((await screen.findByRole("status")).textContent).toBe("Queued again.");
    expect(callsTo(calls, "POST", `${LOG_PATH}/d3/redeliver`)).toHaveLength(1);
    await waitFor(() => expect(callsTo(calls, "GET", LOG_PATH).length).toBeGreaterThan(before));

    fireEvent.click(screen.getByRole("button", { name: "Redeliver all failed" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("3 deliveries queued again."),
    );
    expect(callsTo(calls, "POST", `${LOG_PATH}/redeliver-failed`)).toHaveLength(1);
  });

  it("says when nothing was delivered", async () => {
    setup(
      "admin",
      { plugins: [SAMPLE], installations: [{ ...INSTALLED, counts: { failed: 0 } }] },
      { [`GET ${LOG_PATH}`]: () => json({ items: [], nextCursor: null }) },
    );
    renderApp("/settings/workspace/eng/plugins");
    const sample = await card("Sample");
    expect(sample.queryByText(/deliveries failed/)).toBeNull();
    fireEvent.click(sample.getByRole("button", { name: "Delivery log for Sample" }));
    expect(await screen.findByText("Nothing delivered in the last 30 days.")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Redeliver all failed" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe.each(["member", "viewer"])("Plugins for a %s", (role) => {
  it("shows installed plugins read-only and never asks for the log", async () => {
    const calls = setup(role, {
      plugins: [SAMPLE, QUIET],
      installations: [{ ...INSTALLED, pendingScopes: ["labels:write"] }],
    });
    renderApp("/settings/workspace/eng/plugins");
    const sample = await card("Sample");
    expect(sample.getByText("Installed")).toBeTruthy();
    expect(sample.getByText("Read tasks")).toBeTruthy();
    const list = screen.getByRole("list", { name: "Plugins this deployment offers" });
    expect(within(list).queryByRole("button")).toBeNull();
    expect(screen.queryByText("Review new permissions")).toBeNull();
    expect(screen.queryByText(/deliveries failed/)).toBeNull();
    expect(callsTo(calls, "GET", LOG_PATH)).toHaveLength(0);
  });
});

describe("settingsBody", () => {
  const fields = SAMPLE.settings as SettingField[];
  const installed = INSTALLED as unknown as Installation;

  it("sends a typed secret as typed, and a blank one not at all", () => {
    const values = { channel: "#ops", token: " s3cret ", mode: "daily", loud: false };
    expect(settingsBody(fields, values, installed)).toEqual({ token: " s3cret " });
    expect(settingsBody(fields, { ...values, token: "   " }, installed)).toEqual({});
  });

  it("sends an untouched switch the installation never saved", () => {
    const { loud: _, ...saved } = INSTALLED.settings;
    const never = { ...INSTALLED, settings: saved } as unknown as Installation;
    const values = { channel: "#ops", token: "", mode: "daily", loud: false };
    expect(settingsBody(fields, values, never)).toEqual({ loud: false });
  });

  it("links a select's error to it, and drops the error once it's changed", async () => {
    const required = { ...SAMPLE, settings: [{ ...SAMPLE.settings[2], required: true }] };
    setup("admin", { plugins: [required], installations: [] });
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click((await card("Sample")).getByRole("button", { name: "Install Sample" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Install Sample" }));
    fireEvent.click(dialog.getByRole("button", { name: "Install" }));
    const select = dialog.getByLabelText("Mode");
    const error = dialog.getByText("Fill in this field.");
    expect(select.getAttribute("aria-describedby")).toBe(error.id);
    fireEvent.change(select, { target: { value: "weekly" } });
    expect(dialog.queryByText("Fill in this field.")).toBeNull();
  });
});

describe("Webhooks: a plugin added more than once (feature 012)", () => {
  const WEBHOOKS_PATH = `${PLUGINS_PATH}/webhooks`;
  const W1_PATH = "/api/workspaces/eng/installations/w1";
  const SECRET = "whsec_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG";
  const WEBHOOKS = {
    id: "webhooks",
    name: "Webhooks",
    version: "1.0.0",
    description: "Sends this workspace's changes to another system.",
    events: [
      { name: "project.created", version: 1 },
      { name: "task.created", version: 1 },
      { name: "comment.created", version: 1 },
      { name: "task.priority_changed", version: 1 },
      { name: "task.status_changed", version: 1 },
    ],
    scopes: ["events:read", "tasks:read"],
    settings: [
      { key: "url", label: "Address (https)", type: "url", required: true, generated: false },
      { key: "secret", label: "Signing secret", type: "secret", required: true, generated: true },
    ],
    schedules: [],
    outboundHosts: ["*"],
    instances: { max: 20, itemName: "webhook" },
    retries: "extended",
    available: true,
  };
  const HOOK = {
    ...INSTALLED,
    id: "w1",
    pluginId: "webhooks",
    name: "CI dashboard",
    robot: { userId: "r9", name: "Webhooks" },
    scopes: ["events:read", "tasks:read"],
    settings: { url: "https://ci.example.com/hooks", secret: { set: true } },
    events: ["task.status_changed"],
    projectIds: ["p1"],
    counts: { failed: 0 },
  };

  it("says when there are none, and offers to add one", async () => {
    setup("admin", { plugins: [WEBHOOKS], installations: [] });
    renderApp("/settings/workspace/eng/plugins");
    const webhooks = await card("Webhooks");
    expect(
      webhooks.getByText(
        "No webhooks yet. Add one to send this workspace's changes to another system.",
      ),
    ).toBeTruthy();
    expect(webhooks.getByText("The addresses you enter")).toBeTruthy();
    expect(webhooks.getByRole("button", { name: "Add webhook" })).toBeTruthy();
  });

  it("adds a webhook with a name, events and projects, then shows its secret once", async () => {
    let added = false;
    const calls = setup(
      "admin",
      { plugins: [WEBHOOKS], installations: [] },
      {
        [`GET ${PLUGINS_PATH}`]: () =>
          json({ plugins: [WEBHOOKS], installations: added ? [HOOK] : [] }),
        [`POST ${WEBHOOKS_PATH}`]: () => {
          added = true;
          return json({ installation: HOOK, secrets: { secret: SECRET } }, 201);
        },
      },
    );
    const { queryClient } = renderApp("/settings/workspace/eng/plugins");
    queryClient.setQueryData(MEMBERS_KEY, []);
    fireEvent.click((await card("Webhooks")).getByRole("button", { name: "Add webhook" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Add webhook" }));
    expect(dialog.getByText("It contacts: the addresses you enter.")).toBeTruthy();
    // The signing secret is the core's to make: there's no field for it.
    expect(dialog.queryByLabelText("Signing secret")).toBeNull();

    // Nothing is sent until the name, an event and a project are there.
    for (const e of ["Project created", "Task created", "Comment added", "Priority changed"]) {
      fireEvent.click(dialog.getByRole("checkbox", { name: e }));
    }
    fireEvent.click(dialog.getByRole("checkbox", { name: "Status changed" }));
    fireEvent.click(dialog.getByRole("radio", { name: "Chosen projects" }));
    fireEvent.click(dialog.getByRole("button", { name: "Add" }));
    expect(dialog.getAllByText("Fill in this field.")).toHaveLength(2);
    expect(dialog.getByText("Choose at least one event.")).toBeTruthy();
    expect(dialog.getByText("Choose at least one project.")).toBeTruthy();
    expect(callsTo(calls, "POST", WEBHOOKS_PATH)).toHaveLength(0);

    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: " CI dashboard " } });
    fireEvent.change(dialog.getByLabelText("Address (https)"), {
      target: { value: "https://ci.example.com/hooks" },
    });
    fireEvent.click(dialog.getByRole("checkbox", { name: "Status changed" }));
    fireEvent.click(await dialog.findByRole("checkbox", { name: "ONB · Onboarding" }));
    fireEvent.click(dialog.getByRole("button", { name: "Add" }));

    const secret = within(await screen.findByRole("dialog", { name: "Signing secret" }));
    expect(secret.getByText("Copy this secret now. You won't see it again.")).toBeTruthy();
    expect((secret.getByLabelText("Signing secret") as HTMLInputElement).value).toBe(SECRET);
    expect(callsTo(calls, "POST", WEBHOOKS_PATH).map((c) => c.body)).toEqual([
      {
        settings: { url: "https://ci.example.com/hooks" },
        name: "CI dashboard",
        events: ["task.status_changed"],
        projectIds: ["p1"],
      },
    ]);
    fireEvent.click(secret.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByText(SECRET)).toBeNull());
    expect(screen.queryByDisplayValue(SECRET)).toBeNull();

    const webhooks = await card("Webhooks");
    const row = within(
      (await webhooks.findByRole("heading", { name: "CI dashboard", level: 4 })).closest(
        "li",
      ) as HTMLElement,
    );
    expect(row.getByText("https://ci.example.com/hooks")).toBeTruthy();
    expect(row.getByText("Status changed")).toBeTruthy();
    expect(row.getByText("ONB")).toBeTruthy();
    expect(row.getByText("Active")).toBeTruthy();
  });

  it("names a chosen project that's gone instead of showing its ID, and lets it be unticked", async () => {
    setup("admin", { plugins: [WEBHOOKS], installations: [{ ...HOOK, projectIds: ["gone"] }] });
    renderApp("/settings/workspace/eng/plugins");
    const webhooks = await card("Webhooks");
    const row = within(
      (await webhooks.findByRole("heading", { name: "CI dashboard", level: 4 })).closest(
        "li",
      ) as HTMLElement,
    );
    expect(await row.findByText("Archived or deleted project")).toBeTruthy();
    expect(row.queryByText("gone")).toBeNull();
  });

  it("shows the server's refusal of an unsafe address under the field", async () => {
    setup(
      "admin",
      { plugins: [WEBHOOKS], installations: [] },
      {
        [`POST ${WEBHOOKS_PATH}`]: () =>
          json(
            {
              code: "UNSAFE_URL",
              message: "This address can't receive webhooks. Use a public https address.",
              details: { issues: [{ path: "settings.url", message: "host" }] },
            },
            422,
          ),
      },
    );
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click((await card("Webhooks")).getByRole("button", { name: "Add webhook" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Add webhook" }));
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Local" } });
    fireEvent.change(dialog.getByLabelText("Address (https)"), {
      target: { value: "https://127.0.0.1/x" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Add" }));
    expect((await dialog.findByRole("alert")).textContent).toBe(
      "This address can't receive webhooks. Use a public https address.",
    );
  });

  it("says how many webhooks a workspace can have when the limit is reached", async () => {
    setup(
      "admin",
      { plugins: [WEBHOOKS], installations: [] },
      {
        [`POST ${WEBHOOKS_PATH}`]: () =>
          json({ code: "INSTALLATION_LIMIT", message: "…", details: { max: 20 } }, 409),
      },
    );
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click((await card("Webhooks")).getByRole("button", { name: "Add webhook" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Add webhook" }));
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "One more" } });
    fireEvent.change(dialog.getByLabelText("Address (https)"), {
      target: { value: "https://ci.example.com/x" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Add" }));
    expect((await dialog.findByRole("alert")).textContent).toBe(
      "A workspace can have up to 20 webhooks.",
    );
  });

  it("regenerates the secret after a confirmation, and shows the new one once", async () => {
    const calls = setup(
      "admin",
      { plugins: [WEBHOOKS], installations: [HOOK] },
      {
        [`POST ${W1_PATH}/settings/secret/regenerate`]: () =>
          json({ installation: HOOK, secrets: { secret: `${SECRET}2` } }),
      },
    );
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click(
      (await card("Webhooks")).getByRole("button", {
        name: "Regenerate “Signing secret” of CI dashboard",
      }),
    );
    const confirm = within(
      await screen.findByRole("dialog", { name: "Regenerate the secret of CI dashboard" }),
    );
    expect(
      confirm.getByText(
        "Regenerate the signing secret? The old one stops working at once, so update your receiver.",
      ),
    ).toBeTruthy();
    expect(callsTo(calls, "POST", `${W1_PATH}/settings/secret/regenerate`)).toHaveLength(0);
    fireEvent.click(confirm.getByRole("button", { name: "Regenerate secret" }));
    const secret = within(await screen.findByRole("dialog", { name: "Signing secret" }));
    expect((secret.getByLabelText("Signing secret") as HTMLInputElement).value).toBe(`${SECRET}2`);
  });

  it("sends a test event and shows the answer inline", async () => {
    let ok = true;
    const calls = setup(
      "admin",
      { plugins: [WEBHOOKS], installations: [HOOK] },
      {
        [`POST ${W1_PATH}/test`]: () =>
          json({
            delivery: delivery("t1", ok ? "delivered" : "failed", {
              test: true,
              event: "task.status_changed",
              lastStatus: ok ? 200 : 500,
              lastAnswer: ok
                ? JSON.stringify({ ok: true, note: "The receiver answered 200." })
                : JSON.stringify({ ok: false, error: "The receiver answered 500: down" }),
            }),
          }),
      },
    );
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click(
      (await card("Webhooks")).getByRole("button", { name: "Send a test event to CI dashboard" }),
    );
    const dialog = within(
      await screen.findByRole("dialog", { name: "Send a test event to CI dashboard" }),
    );
    // Only this webhook's events.
    expect(
      within(dialog.getByLabelText("Event"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Status changed"]);
    fireEvent.click(dialog.getByRole("button", { name: "Send test event" }));
    expect(await dialog.findByText("Delivered: The receiver answered 200.")).toBeTruthy();
    expect(callsTo(calls, "POST", `${W1_PATH}/test`).map((c) => c.body)).toEqual([
      { event: "task.status_changed" },
    ]);
    ok = false;
    fireEvent.click(dialog.getByRole("button", { name: "Send test event" }));
    expect(await dialog.findByText("Failed: The receiver answered 500: down")).toBeTruthy();
  });

  it("turns a webhook off and on, and says why one is off", async () => {
    let state: Record<string, unknown> = { ...HOOK };
    const calls = setup(
      "admin",
      { plugins: [WEBHOOKS], installations: [state] },
      {
        [`GET ${PLUGINS_PATH}`]: () => json({ plugins: [WEBHOOKS], installations: [state] }),
        [`POST ${W1_PATH}/disable`]: () => {
          state = { ...HOOK, status: "disabled", disabledReason: "admin", disabledAt: 2 };
          return json({ installation: state });
        },
        [`POST ${W1_PATH}/enable`]: () => {
          state = { ...HOOK };
          return json({ installation: state });
        },
      },
    );
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click(
      (await card("Webhooks")).getByRole("button", { name: "Turn off CI dashboard" }),
    );
    expect(await screen.findByText("Turned off by an admin.")).toBeTruthy();
    expect((await card("Webhooks")).getByText("Disabled")).toBeTruthy();
    fireEvent.click((await card("Webhooks")).getByRole("button", { name: "Turn on CI dashboard" }));
    await waitFor(() => expect(screen.queryByText("Turned off by an admin.")).toBeNull());
    expect(callsTo(calls, "POST", `${W1_PATH}/disable`)).toHaveLength(1);
    expect(callsTo(calls, "POST", `${W1_PATH}/enable`)).toHaveLength(1);
  });

  it.each([
    [
      "failures",
      "Turned off after 5 failed deliveries in a row. Fix the receiver, then turn it back on.",
    ],
    [
      "creator_left",
      "Turned off because the person who created it left the workspace. Turn it back on to take it over.",
    ],
  ])("explains a webhook turned off for %s", async (reason, text) => {
    setup("admin", {
      plugins: [WEBHOOKS],
      installations: [{ ...HOOK, status: "disabled", disabledReason: reason, disabledAt: 2 }],
    });
    renderApp("/settings/workspace/eng/plugins");
    expect((await card("Webhooks")).getByText(text)).toBeTruthy();
  });

  it("marks test deliveries and redelivers a delivered one", async () => {
    const calls = setup(
      "admin",
      { plugins: [WEBHOOKS], installations: [HOOK] },
      {
        [`GET ${W1_PATH}/deliveries`]: () =>
          json({
            items: [delivery("d9", "delivered", { test: true, event: "task.status_changed" })],
            nextCursor: null,
          }),
        [`POST ${W1_PATH}/deliveries/d9/redeliver`]: () =>
          json({ delivery: delivery("d9", "pending") }),
      },
    );
    renderApp("/settings/workspace/eng/plugins");
    fireEvent.click(
      (await card("Webhooks")).getByRole("button", { name: "Delivery log for CI dashboard" }),
    );
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Test")).toBeTruthy();
    fireEvent.click(
      within(table).getByRole("button", { name: "Redeliver task.status_changed for t1" }),
    );
    await waitFor(() =>
      expect(callsTo(calls, "POST", `${W1_PATH}/deliveries/d9/redeliver`)).toHaveLength(1),
    );
  });

  it("deletes a webhook after a confirmation that names it", async () => {
    const calls = setup(
      "admin",
      { plugins: [WEBHOOKS], installations: [HOOK] },
      { [`DELETE ${W1_PATH}`]: () => json(null, 204) },
    );
    const { queryClient } = renderApp("/settings/workspace/eng/plugins");
    queryClient.setQueryData(MEMBERS_KEY, []);
    fireEvent.click((await card("Webhooks")).getByRole("button", { name: "Delete CI dashboard" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Delete CI dashboard" }));
    expect(dialog.getByText("Delete the webhook CI dashboard? It stops at once.")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
    expect((await screen.findByRole("status")).textContent).toBe("CI dashboard is deleted.");
    expect(callsTo(calls, "DELETE", W1_PATH)).toHaveLength(1);
  });

  it.each(["member", "viewer"])("shows a %s the webhooks without their address", async (role) => {
    setup(role, {
      plugins: [WEBHOOKS],
      installations: [{ ...HOOK, settings: { url: { set: true }, secret: { set: true } } }],
    });
    renderApp("/settings/workspace/eng/plugins");
    const webhooks = await card("Webhooks");
    expect(await webhooks.findByRole("heading", { name: "CI dashboard", level: 4 })).toBeTruthy();
    expect(webhooks.queryByText("Address")).toBeNull();
    expect(webhooks.queryByText(/ci\.example\.com/)).toBeNull();
    expect(webhooks.queryByRole("button")).toBeNull();
  });
});
