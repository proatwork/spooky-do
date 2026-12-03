/**
 * Company domains and enforcement (spec User Story 5): parsing the list, the preview dialog that
 * names who will be blocked before anything changes, and saving with `confirm: true`.
 */
import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { needsPreview, parseDomainList } from "../src/lib/domains";
import { Route } from "../src/routes/_app/settings/deployment/domains";
import { callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

const ACME = { companyDomains: ["acme.com"], requireCompanyDomains: false };

function renderDomains(handlers: Handlers = {}, saved = ACME) {
  const calls = mockFetch({
    "GET /api/admin/settings/domains": () => json(saved),
    "PUT /api/admin/settings/domains": (body) => json({ settings: body }),
    ...handlers,
  });
  const component = Route.options.component;
  if (!component) throw new Error("domains route has no component");
  renderRoutes({ "/": component }, "/");
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("domain list", () => {
  it("accepts one per line or comma-separated, with or without @, and drops duplicates", () => {
    expect(parseDomainList("@acme.com\n acme.de, @ACME.com\n\n")).toEqual({
      ok: true,
      domains: ["acme.com", "acme.de"],
    });
  });

  it("names the first invalid entry", () => {
    expect(parseDomainList("acme.com\nhttps://evil.test/x")).toEqual({
      ok: false,
      problem: "invalid",
      value: "https://evil.test/x",
    });
  });

  it("refuses more than 20 domains", () => {
    const many = Array.from({ length: 21 }, (_, i) => `d${i}.com`).join("\n");
    expect(parseDomainList(many)).toEqual({ ok: false, problem: "tooMany" });
  });

  it("previews turning enforcement on, and changing domains while it's on", () => {
    const on = { ...ACME, requireCompanyDomains: true };
    expect(needsPreview(ACME, on)).toBe(true);
    expect(needsPreview(on, { ...on, companyDomains: ["acme.com", "acme.de"] })).toBe(true);
    expect(needsPreview(on, on)).toBe(false);
    expect(needsPreview(on, ACME)).toBe(false);
    expect(needsPreview(ACME, { ...ACME, companyDomains: ["acme.de"] })).toBe(false);
  });
});

describe("domains page", () => {
  it("shows the affected accounts before turning enforcement on, then saves with confirm", async () => {
    const calls = renderDomains({
      "POST /api/admin/settings/domains/preview": () =>
        json({
          affectedAccounts: [
            { id: "u2", name: "Bo Li", email: "bo@gmail.com" },
            { id: "u3", name: "Cy Ng", email: "cy@outlook.com" },
          ],
          affectedInvitations: 1,
        }),
    });
    expect(((await screen.findByLabelText("Company domains")) as HTMLTextAreaElement).value).toBe(
      "@acme.com",
    );
    fireEvent.click(screen.getByLabelText(/Require company email domains/));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const dialog = within(await screen.findByRole("dialog"));
    expect(
      dialog.getByText(
        "2 accounts outside @acme.com will be blocked from signing in: Bo Li (bo@gmail.com), Cy Ng (cy@outlook.com). Pending invitations to outside emails will stop working.",
      ),
    ).toBeTruthy();
    // Nothing is saved before the confirmation.
    expect(callsTo(calls, "PUT", "/api/admin/settings/domains")).toHaveLength(0);
    expect(callsTo(calls, "POST", "/api/admin/settings/domains/preview")[0]?.body).toEqual({
      companyDomains: ["acme.com"],
      requireCompanyDomains: true,
    });

    fireEvent.click(dialog.getByRole("button", { name: "Block them and save" }));

    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(callsTo(calls, "PUT", "/api/admin/settings/domains")[0]?.body).toEqual({
      companyDomains: ["acme.com"],
      requireCompanyDomains: true,
      confirm: true,
    });
  });

  it("cancelling the preview saves nothing", async () => {
    const calls = renderDomains({
      "POST /api/admin/settings/domains/preview": () =>
        json({ affectedAccounts: [], affectedInvitations: 0 }),
    });
    fireEvent.click(await screen.findByLabelText(/Require company email domains/));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(/^No accounts are outside @acme\.com\./)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));

    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(callsTo(calls, "PUT", "/api/admin/settings/domains")).toHaveLength(0);
  });

  it("saves domain changes directly while enforcement is off", async () => {
    const calls = renderDomains();
    fireEvent.change(await screen.findByLabelText("Company domains"), {
      target: { value: "@acme.com\n@acme.de" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/admin/settings/domains/preview")).toHaveLength(0);
    expect(callsTo(calls, "PUT", "/api/admin/settings/domains")[0]?.body).toEqual({
      companyDomains: ["acme.com", "acme.de"],
      requireCompanyDomains: false,
      confirm: true,
    });
  });

  it("rejects an invalid domain and requiring domains without any", async () => {
    const calls = renderDomains({}, { companyDomains: [], requireCompanyDomains: false });
    const textarea = await screen.findByLabelText("Company domains");
    fireEvent.change(textarea, { target: { value: "not a domain" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText("not a domain isn't a valid domain. Use a form like @acme.com."),
    ).toBeTruthy();

    fireEvent.change(textarea, { target: { value: "" } });
    fireEvent.click(screen.getByLabelText(/Require company email domains/));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText("Add at least one company domain before requiring them."),
    ).toBeTruthy();
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(0);
  });
});
