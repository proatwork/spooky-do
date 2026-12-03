/**
 * Admin → Email (feature 007 User Stories 2 and 5, contracts/ui-contract.md): not set up, the
 * write-only key, the test result, turning on only after a test, and the delivery log.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Delivery, EmailSetup } from "../src/lib/email";
import { Route as AdminEmailRoute } from "../src/routes/_app/settings/deployment/email";
import { callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

const NOT_SET_UP: EmailSetup = {
  configured: false,
  provider: null,
  hasKey: false,
  fromName: null,
  fromAddress: null,
  messageStream: null,
  appUrl: null,
  enabled: false,
  lastTest: null,
  testNeeded: true,
  lastRunAt: null,
  recentFailures: 0,
};

const SAVED: EmailSetup = {
  ...NOT_SET_UP,
  configured: true,
  provider: "resend",
  hasKey: true,
  fromName: "PPM",
  fromAddress: "digest@example.com",
  appUrl: "https://pm.example.com",
};

function delivery(over: Partial<Delivery> = {}): Delivery {
  return {
    id: "d1",
    recipient: "bo@example.com",
    kind: "digest",
    status: "sent",
    attempts: 1,
    provider: "resend",
    providerMessageId: "msg-1",
    error: null,
    entryCount: 3,
    createdAt: Date.parse("2026-11-30T08:01:00Z"),
    updatedAt: Date.parse("2026-11-30T08:01:00Z"),
    ...over,
  };
}

function component() {
  const c = AdminEmailRoute.options.component;
  if (!c) throw new Error("route has no component");
  return c as () => React.ReactNode;
}

function renderPage(setup: EmailSetup, handlers: Handlers = {}, deliveries: Delivery[] = []) {
  const calls = mockFetch({
    "GET /api/admin/email": () => json(setup),
    "GET /api/admin/email/deliveries": () => json({ items: deliveries, nextCursor: null }),
    ...handlers,
  });
  renderRoutes({ "/": component() }, "/");
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Admin → Email", () => {
  it("says the deployment doesn't send email and prefills the address in use", async () => {
    renderPage(NOT_SET_UP);
    expect(await screen.findByText("This deployment doesn't send email yet.")).toBeTruthy();
    expect(await screen.findByText("No emails sent in the last 30 days.")).toBeTruthy();
    expect(screen.getByText("Not set up")).toBeTruthy();
    const address = screen.getByLabelText("Deployment address") as HTMLInputElement;
    expect(address.value).toBe(window.location.origin);
    expect(
      (screen.getByRole("button", { name: "Send test email" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("asks for the key on the first save, then sends only what was typed", async () => {
    const calls = renderPage(NOT_SET_UP, {
      "PUT /api/admin/email": () => json(SAVED),
    });
    await screen.findByLabelText("API key");
    fireEvent.change(screen.getByLabelText("From name"), { target: { value: "PPM" } });
    fireEvent.change(screen.getByLabelText("From address"), {
      target: { value: "digest@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Deployment address"), {
      target: { value: "https://pm.example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Paste the API key from your provider.")).toBeTruthy();
    expect(callsTo(calls, "PUT", "/api/admin/email")).toHaveLength(0);

    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "re_123" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText("Saved. Send a test email before turning email on."),
    ).toBeTruthy();
    expect(callsTo(calls, "PUT", "/api/admin/email")[0]?.body).toEqual({
      provider: "resend",
      apiKey: "re_123",
      fromName: "PPM",
      fromAddress: "digest@example.com",
      appUrl: "https://pm.example.com",
      messageStream: null,
    });
  });

  it("never shows a saved key, and keeps it when the field stays empty (FR-002)", async () => {
    const calls = renderPage(SAVED, { "PUT /api/admin/email": () => json(SAVED) });
    expect(await screen.findByText("A key is saved. Paste a new one to replace it.")).toBeTruthy();
    expect((screen.getByLabelText("API key") as HTMLInputElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(callsTo(calls, "PUT", "/api/admin/email")).toHaveLength(1));
    expect(callsTo(calls, "PUT", "/api/admin/email")[0]?.body).not.toHaveProperty("apiKey");
  });

  it("refuses an address with a path before saving", async () => {
    renderPage(SAVED);
    fireEvent.change(await screen.findByLabelText("Deployment address"), {
      target: { value: "https://pm.example.com/app" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText(
        "Enter an https:// address with no path, like https://pm.example.com.",
      ),
    ).toBeTruthy();
  });

  it("shows Postmark's stream field only for Postmark", async () => {
    renderPage(SAVED);
    await screen.findByLabelText("API key");
    expect(screen.queryByLabelText("Postmark message stream")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Postmark" }));
    expect((screen.getByLabelText("Postmark message stream") as HTMLInputElement).value).toBe(
      "outbound",
    );
  });

  it("keeps Turn on disabled until a test passes (FR-004)", async () => {
    renderPage(SAVED, {
      "POST /api/admin/email/test": () =>
        json({
          ok: true,
          message: null,
          recipient: "ana@example.com",
          setup: { ...SAVED, testNeeded: false },
        }),
      "POST /api/admin/email/enable": () => json({ ...SAVED, testNeeded: false, enabled: true }),
    });
    const turnOn = (await screen.findByRole("button", { name: "Turn on" })) as HTMLButtonElement;
    expect(turnOn.disabled).toBe(true);
    expect(
      screen.getByText(
        "Send a test email first. Changing the provider, key or From address needs a new test.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send test email" }));
    expect(
      await screen.findByText("Test email sent to ana@example.com. Check your inbox."),
    ).toBeTruthy();
    await waitFor(() => expect(turnOn.disabled).toBe(false));
    fireEvent.click(turnOn);
    expect(
      await screen.findByText("Email is on. Digests go out at 08:00 in each person's time zone."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Turn off" })).toBeTruthy();
    expect(screen.getByText("On")).toBeTruthy();
  });

  it("shows the provider's reason when the test fails", async () => {
    renderPage(SAVED, {
      "POST /api/admin/email/test": () =>
        json({
          ok: false,
          message: "The example.com domain is not verified",
          recipient: "ana@example.com",
          setup: { ...SAVED, recentFailures: 1 },
        }),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Send test email" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "The test email wasn't sent: The example.com domain is not verified. Check the API key and that the From address is verified with Resend.",
    );
    expect(await screen.findByText("The last email failed. See the delivery log.")).toBeTruthy();
  });

  it("lists deliveries with their status and reason, filtered by status (US5)", async () => {
    const calls = renderPage(SAVED, {}, [
      delivery(),
      delivery({
        id: "d2",
        status: "failed",
        attempts: 5,
        error: "Service unavailable",
        providerMessageId: null,
      }),
    ]);
    const table = await screen.findByRole("table", {
      name: "Emails sent in the last 30 days, newest first",
    });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(rows[1] as HTMLElement).getByText("msg-1")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText("Service unavailable")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText("Failed")).toBeTruthy();
    expect(screen.getByText("Delivery records are kept for 30 days.")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Failed" }));
    await waitFor(() =>
      expect(callsTo(calls, "GET", "/api/admin/email/deliveries").map((c) => c.search)).toContain(
        "?status=failed",
      ),
    );
  });
});
