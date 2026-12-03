/**
 * The appearance store and the boot script (feature 002 FR-017–FR-020, research R3; data-model.md
 * "Remembered appearance").
 */
import "../src/i18n";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ACCENTS, THEMES } from "@ppm/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APPEARANCE_STORAGE_KEY,
  getAppearanceState,
  readRemembered,
  resetAppearanceForTests,
  setAppearance,
  syncFromAccount,
} from "../src/lib/appearance";
import { meQuery } from "../src/lib/me";
import { callsTo, json, mockFetch, newQueryClient } from "./helpers";
import { setDeviceDark } from "./support/media";

const html = document.documentElement;
const remembered = () => JSON.parse(localStorage.getItem(APPEARANCE_STORAGE_KEY) ?? "null");
const rememberAs = (value: unknown) =>
  localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(value));

/** A response the test releases when it chooses. */
function deferred() {
  let release: (res: Response) => void = () => {};
  const promise = new Promise<Response>((r) => {
    release = r;
  });
  return { promise, release };
}

/** The account's row, as the fake server keeps it across PATCHes. */
let account = { theme: "auto", accent: "blue" };
const ok = (body: unknown) => {
  account = { ...account, ...(body as object) };
  return account;
};

beforeEach(() => {
  account = { theme: "auto", accent: "blue" };
  localStorage.clear();
  resetAppearanceForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("applying an appearance", () => {
  it("sets the document attributes and remembers the choice", async () => {
    mockFetch({ "PATCH /api/me": (body) => json({ user: { appearance: ok(body) } }) });
    await setAppearance({ theme: "dark" }, { queryClient: newQueryClient(), source: "profile" });
    expect(html.dataset.theme).toBe("dark");
    expect(html.style.colorScheme).toBe("dark");
    expect(remembered()).toEqual({ theme: "dark", accent: "blue" });

    await setAppearance({ accent: "teal" }, { queryClient: newQueryClient(), source: "profile" });
    expect(html.dataset.accent).toBe("teal");
    expect(remembered()).toEqual({ theme: "dark", accent: "teal" });
  });

  it("applies before the server answers (SC-005) and sends only what changed", async () => {
    const pending = deferred();
    const calls = mockFetch({ "PATCH /api/me": () => pending.promise });
    const done = setAppearance(
      { accent: "rose" },
      { queryClient: newQueryClient(), source: "profile" },
    );
    expect(html.dataset.accent).toBe("rose");
    pending.release(json({ user: { appearance: { theme: "auto", accent: "rose" } } }));
    await done;
    expect(callsTo(calls, "PATCH", "/api/me").map((c) => c.body)).toEqual([{ accent: "rose" }]);
  });

  it("writes the saved appearance into the cached GET /me", async () => {
    mockFetch({ "PATCH /api/me": (body) => json({ user: { appearance: ok(body) } }) });
    const queryClient = newQueryClient();
    queryClient.setQueryData(meQuery.queryKey, {
      user: { appearance: { theme: "auto", accent: "blue" } },
      workspaces: [],
    } as never);
    await setAppearance({ theme: "light" }, { queryClient, source: "sidebar" });
    expect(
      (queryClient.getQueryData(meQuery.queryKey) as { user: { appearance: unknown } }).user
        .appearance,
    ).toEqual({ theme: "light", accent: "blue" });
  });
});

describe("a failed save (FR-018)", () => {
  it("goes back to the previous appearance, remembers it again and reports where", async () => {
    syncFromAccount({ theme: "light", accent: "green" });
    mockFetch({ "PATCH /api/me": () => json({ code: "INTERNAL_ERROR", message: "x" }, 500) });

    await setAppearance({ accent: "rose" }, { queryClient: newQueryClient(), source: "profile" });

    expect(html.dataset.accent).toBe("green");
    expect(remembered()).toEqual({ theme: "light", accent: "green" });
    expect(getAppearanceState().failed).toBe("profile");
  });

  it("clears the error on the next successful change", async () => {
    mockFetch({ "PATCH /api/me": () => json({ code: "INTERNAL_ERROR", message: "x" }, 500) });
    await setAppearance({ accent: "rose" }, { queryClient: newQueryClient(), source: "sidebar" });
    expect(getAppearanceState().failed).toBe("sidebar");

    mockFetch({ "PATCH /api/me": (body) => json({ user: { appearance: ok(body) } }) });
    await setAppearance({ accent: "teal" }, { queryClient: newQueryClient(), source: "sidebar" });
    expect(getAppearanceState().failed).toBeNull();
  });

  it("doesn't undo a newer choice when an older save fails", async () => {
    const teal = deferred();
    const rose = deferred();
    mockFetch({
      "PATCH /api/me": (body) =>
        (body as { accent: string }).accent === "teal" ? teal.promise : rose.promise,
    });
    const queryClient = newQueryClient();
    const first = setAppearance({ accent: "teal" }, { queryClient, source: "profile" });
    const second = setAppearance({ accent: "rose" }, { queryClient, source: "profile" });

    teal.release(json({ code: "INTERNAL_ERROR", message: "x" }, 500));
    await first;
    expect(html.dataset.accent).toBe("rose");
    expect(getAppearanceState().failed).toBeNull();

    rose.release(json({ user: { appearance: { theme: "auto", accent: "rose" } } }));
    await second;
    expect(html.dataset.accent).toBe("rose");
  });
});

describe("answers arriving out of order", () => {
  it("keeps the newer failure's message when an older save succeeds after it", async () => {
    const dark = deferred();
    const rose = deferred();
    mockFetch({
      "PATCH /api/me": (body) => ("theme" in (body as object) ? dark.promise : rose.promise),
    });
    const queryClient = newQueryClient();
    const first = setAppearance({ theme: "dark" }, { queryClient, source: "sidebar" });
    const second = setAppearance({ accent: "rose" }, { queryClient, source: "profile" });

    rose.release(json({ code: "INTERNAL_ERROR", message: "x" }, 500));
    await second;
    dark.release(json({ user: { appearance: { theme: "dark", accent: "blue" } } }));
    await first;

    expect(html.dataset.theme).toBe("dark");
    expect(html.dataset.accent).toBe("blue");
    expect(getAppearanceState().failed).toBe("profile");
  });

  it("goes back to the account's value read during a save, not the browser's", async () => {
    rememberAs({ theme: "dark", accent: "rose" });
    resetAppearanceForTests();
    const pending = deferred();
    mockFetch({ "PATCH /api/me": () => pending.promise });
    const done = setAppearance(
      { accent: "teal" },
      { queryClient: newQueryClient(), source: "profile" },
    );
    syncFromAccount({ theme: "light", accent: "green" });
    pending.release(json({ code: "INTERNAL_ERROR", message: "x" }, 500));
    await done;
    expect(html.dataset.theme).toBe("light");
    expect(html.dataset.accent).toBe("green");
  });

  it("keeps the newer save's state when an older answer lands last", async () => {
    const theme = deferred();
    const accent = deferred();
    mockFetch({
      "PATCH /api/me": (body) => ("theme" in (body as object) ? theme.promise : accent.promise),
    });
    const queryClient = newQueryClient();
    queryClient.setQueryData(meQuery.queryKey, {
      user: { appearance: { theme: "auto", accent: "blue" } },
      workspaces: [],
    } as never);
    const first = setAppearance({ theme: "dark" }, { queryClient, source: "profile" });
    const second = setAppearance({ accent: "rose" }, { queryClient, source: "profile" });

    accent.release(json({ user: { appearance: { theme: "dark", accent: "rose" } } }));
    await second;
    theme.release(json({ user: { appearance: { theme: "dark", accent: "blue" } } }));
    await first;

    expect(html.dataset.accent).toBe("rose");
    const me = queryClient.getQueryData(meQuery.queryKey) as { user: { appearance: unknown } };
    expect(me.user.appearance).toEqual({ theme: "dark", accent: "rose" });
    syncFromAccount(me.user.appearance as never);
    expect(html.dataset.accent).toBe("rose");
  });
});

describe("Auto (FR-017)", () => {
  it("follows the device, without a reload", async () => {
    mockFetch({ "PATCH /api/me": (body) => json({ user: { appearance: ok(body) } }) });
    await setAppearance({ theme: "auto" }, { queryClient: newQueryClient(), source: "profile" });
    expect(html.dataset.theme).toBe("light");

    setDeviceDark(true);
    expect(html.dataset.theme).toBe("dark");
    expect(html.style.colorScheme).toBe("dark");

    setDeviceDark(false);
    expect(html.dataset.theme).toBe("light");
  });

  it("ignores the device once a fixed theme is chosen", async () => {
    mockFetch({ "PATCH /api/me": (body) => json({ user: { appearance: ok(body) } }) });
    await setAppearance({ theme: "light" }, { queryClient: newQueryClient(), source: "profile" });
    setDeviceDark(true);
    expect(html.dataset.theme).toBe("light");
  });
});

describe("the remembered appearance", () => {
  it.each([
    ["nothing stored", undefined],
    ["bad JSON", "{not json"],
    ["an unknown theme", JSON.stringify({ theme: "sepia", accent: "teal" })],
    ["an unknown accent", JSON.stringify({ theme: "dark", accent: "red" })],
    ["the wrong shape", JSON.stringify(["dark", "teal"])],
  ])("falls back to Auto and Blue with %s", (_, raw) => {
    if (raw !== undefined) localStorage.setItem(APPEARANCE_STORAGE_KEY, raw);
    expect(readRemembered()).toEqual({ theme: "auto", accent: "blue" });
  });

  it("falls back to Auto and Blue when storage is unavailable", () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(readRemembered()).toEqual({ theme: "auto", accent: "blue" });
    vi.restoreAllMocks();
  });

  it("is replaced by the account's appearance once it loads, in a single change", () => {
    rememberAs({ theme: "light", accent: "blue" });
    resetAppearanceForTests();
    const changes: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const r of records) changes.push(r.attributeName ?? "");
    });
    observer.observe(html, { attributes: true, attributeFilter: ["data-theme", "data-accent"] });

    syncFromAccount({ theme: "dark", accent: "teal" });

    expect(html.dataset.theme).toBe("dark");
    expect(html.dataset.accent).toBe("teal");
    expect(remembered()).toEqual({ theme: "dark", accent: "teal" });
    return Promise.resolve().then(() => {
      observer.disconnect();
      expect(changes.sort()).toEqual(["data-accent", "data-theme"]);
    });
  });

  it("isn't replaced by an account read while a save is in flight", async () => {
    const pending = deferred();
    mockFetch({ "PATCH /api/me": () => pending.promise });
    const done = setAppearance(
      { accent: "violet" },
      { queryClient: newQueryClient(), source: "profile" },
    );
    syncFromAccount({ theme: "auto", accent: "blue" });
    expect(html.dataset.accent).toBe("violet");
    pending.release(json({ user: { appearance: { theme: "auto", accent: "violet" } } }));
    await done;
  });

  it("is kept when the person signs out (clarification 2026-11-27)", () => {
    rememberAs({ theme: "dark", accent: "teal" });
    // Signing out clears the query cache and navigates; nothing touches the key.
    newQueryClient().clear();
    expect(remembered()).toEqual({ theme: "dark", accent: "teal" });
  });
});

describe("the boot script in index.html (no flash, SC-004)", () => {
  const source = readFileSync(resolve(import.meta.dirname, "../index.html"), "utf8");
  const script = /<script>([\s\S]*?)<\/script>/.exec(source)?.[1] ?? "";

  function boot() {
    html.removeAttribute("data-theme");
    html.removeAttribute("data-accent");
    // biome-ignore lint/security/noGlobalEval: runs the inline script exactly as the page does.
    window.eval(script);
  }

  it("runs before the stylesheet and the bundle", () => {
    const head = source.slice(0, source.indexOf("</head>"));
    expect(head.indexOf("<script>")).toBeGreaterThan(-1);
    expect(head).not.toMatch(/<link|type="module"/);
  });

  it("paints the remembered appearance", () => {
    rememberAs({ theme: "dark", accent: "teal" });
    boot();
    expect(html.dataset.theme).toBe("dark");
    expect(html.dataset.accent).toBe("teal");
    expect(html.style.colorScheme).toBe("dark");
  });

  it("resolves Auto from the device", () => {
    rememberAs({ theme: "auto", accent: "rose" });
    setDeviceDark(true);
    boot();
    expect(html.dataset.theme).toBe("dark");
  });

  it("falls back to Auto and Blue on bad data", () => {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, "{oops");
    boot();
    expect(html.dataset.theme).toBe("light");
    expect(html.dataset.accent).toBe("blue");
  });

  it("knows exactly the shared themes and accents", () => {
    const lists = [...script.matchAll(/\[((?:\s*"[a-z]+",?\s*)+)\]/g)].map((m) =>
      [...(m[1] as string).matchAll(/"([a-z]+)"/g)].map((v) => v[1]),
    );
    expect(lists).toEqual([[...THEMES], [...ACCENTS]]);
  });
});
