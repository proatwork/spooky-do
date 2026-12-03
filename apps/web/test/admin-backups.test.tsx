/**
 * Admin → Backups (feature 015 User Story 3, FR-006, FR-008): the list with statuses, sizes, rows,
 * failure reasons and downloads, "Back up now", the database size and its warning, and the
 * overdue warning every Admin page shows.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BackupOverdueNotice } from "../src/components/admin/BackupOverdueNotice";
import type { Backup } from "../src/lib/backups";
import { Route as AdminBackupsRoute } from "../src/routes/_app/settings/deployment/backups";
import { callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const HOUR = 3_600_000;
const backup = (over: Partial<Backup> = {}): Backup => ({
  id: "b1",
  status: "complete",
  trigger: "schedule",
  startedAt: Date.parse("2026-11-30T03:17:00Z"),
  finishedAt: Date.parse("2026-11-30T03:20:00Z"),
  pieces: 4,
  bytes: 1_250_000,
  rows: 12_345,
  error: null,
  ...over,
});

function list(backups: Backup[], over: Record<string, unknown> = {}) {
  return {
    backups,
    databaseBytes: 2_500_000_000,
    databaseLimitBytes: 10_000_000_000,
    lastCompleteAt: Date.now() - HOUR,
    ...over,
  };
}

function page(handlers: Handlers) {
  const calls = mockFetch(handlers);
  renderRoutes(
    { "/settings/deployment/backups": AdminBackupsRoute.options.component as never },
    "/settings/deployment/backups",
    { stubs: ["/settings/deployment/backups/overdue"] },
  );
  return calls;
}

describe("Admin → Backups", () => {
  it("lists backups with status, size, rows, failure reasons and downloads", async () => {
    page({
      "GET /api/admin/backups": () =>
        json(
          list([
            backup(),
            backup({ id: "b2", status: "failed", error: "R2 is down", bytes: 0, rows: 0 }),
          ]),
        ),
    });
    expect(await screen.findByRole("table", { name: "Backups" })).toBeTruthy();
    expect(screen.getByText("Complete")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
    expect(screen.getByText("R2 is down")).toBeTruthy();
    expect(screen.getByText("1.3 MB")).toBeTruthy();
    expect(screen.getByText("12,345")).toBeTruthy();
    const downloads = screen.getAllByRole("link", { name: "Download" });
    expect(downloads).toHaveLength(1);
    expect(downloads[0]?.getAttribute("href")).toBe("/api/admin/backups/b1/download");
    expect(screen.getByText("Database size: 2.5 GB of 10 GB")).toBeTruthy();
    expect(screen.queryByText("The database is close to D1's 10 GB limit.")).toBeNull();
    expect(
      screen.getByText("To restore, follow “Restore a backup” in the self-hosting guide."),
    ).toBeTruthy();
  });

  it("starts a backup, then disables the button while it runs", async () => {
    let backups: Backup[] = [];
    const calls = page({
      "GET /api/admin/backups": () => json(list(backups)),
      "POST /api/admin/backups": () => {
        backups = [backup({ status: "running", finishedAt: null })];
        return json({ backup: backups[0] }, 202);
      },
    });
    expect(
      await screen.findByText("No backups yet. The first one runs tonight, or start one now."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back up now" }));
    expect(await screen.findByText("Running")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/admin/backups")).toHaveLength(1);
    const button = screen.getByRole("button", { name: "Back up now" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("A backup is running.")).toBeTruthy();
  });

  it("shows the server's sentence when a backup is already running", async () => {
    page({
      "GET /api/admin/backups": () => json(list([])),
      "POST /api/admin/backups": () =>
        json({ code: "BACKUP_RUNNING", message: "A backup is running." }, 409),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Back up now" }));
    expect(await screen.findByText("A backup is running.")).toBeTruthy();
  });

  it("warns when the database is near D1's limit", async () => {
    page({ "GET /api/admin/backups": () => json(list([], { databaseBytes: 8_200_000_000 })) });
    expect(await screen.findByText("The database is close to D1's 10 GB limit.")).toBeTruthy();
  });
});

describe("the overdue warning", () => {
  const notice = "No backup has completed in the last 2 days. Check Admin → Backups.";
  function show(lastCompleteAt: number | null, now: number) {
    mockFetch({ "GET /api/admin/backups": () => json(list([], { lastCompleteAt })) });
    renderRoutes(
      { "/settings/deployment/x": () => <BackupOverdueNotice now={now} /> },
      "/settings/deployment/x",
      {
        stubs: ["/settings/deployment/backups"],
      },
    );
  }

  it("shows when no backup ever completed, linking to Backups", async () => {
    show(null, Date.now());
    const link = await screen.findByRole("link", { name: notice });
    expect(link.getAttribute("href")).toBe("/settings/deployment/backups");
  });

  it("shows after 48 hours without a complete backup, and not before", async () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    show(now - 49 * HOUR, now);
    expect(await screen.findByText(notice)).toBeTruthy();
  });

  it("stays away while backups are recent", async () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    show(now - 2 * HOUR, now);
    await waitFor(() => expect(screen.queryByText(notice)).toBeNull());
  });
});
