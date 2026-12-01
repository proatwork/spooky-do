/** Audit entries as sentences (spec User Story 8 scenario 3, FR-024). */
import "../src/i18n";
import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuditLog } from "../src/components/AuditLog";
import { i18next } from "../src/i18n";
import { type AuditContext, type AuditEntry, auditSentence } from "../src/lib/audit";
import { callsTo, json, mockFetch, renderRoutes } from "./helpers";

const ADA = { id: "u1", name: "Ada", email: "ada@acme.com" };
const ROLES: Record<string, string> = { admin: "Admin", member: "Member", viewer: "Viewer" };
const PROVIDERS: Record<string, string> = { google: "Google", microsoft: "Microsoft" };

const ctx: AuditContext = {
  t: i18next.t,
  workspaceName: (id) => (id === "hr" ? "HR" : undefined),
  roleLabel: (role) => ROLES[role] ?? role,
  providerLabel: (p) => (p ? PROVIDERS[p] : undefined),
};

function entry(overrides: Partial<AuditEntry> & Pick<AuditEntry, "action">): AuditEntry {
  return {
    id: "e1",
    at: Date.UTC(2026, 10, 27, 9, 30),
    actor: ADA,
    target: { type: "member", id: "u2", snapshot: { name: "Bo", email: "bo@acme.com" } },
    workspaceId: "hr",
    details: {},
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("audit sentences", () => {
  const cases: [string, AuditEntry, string][] = [
    [
      "a removal",
      entry({ action: "member.removed", details: { role: "member" } }),
      "Ada removed Bo from HR",
    ],
    [
      "someone leaving",
      entry({ action: "member.removed", actor: { id: "u2", name: "Bo" }, details: { left: true } }),
      "Bo left HR",
    ],
    [
      "a role change",
      entry({ action: "member.role_changed", details: { from: "member", to: "viewer" } }),
      "Ada changed the role of Bo in HR from Member to Viewer",
    ],
    [
      "an automatic join, by the system",
      entry({ action: "member.added", actor: null, details: { role: "member", via: "auto_join" } }),
      "Bo joined HR automatically as Member",
    ],
    [
      "a direct add",
      entry({ action: "member.added", details: { role: "admin", via: "direct" } }),
      "Ada added Bo to HR as Admin",
    ],
    [
      "an invitation, by email",
      entry({
        action: "invitation.created",
        target: {
          type: "invitation",
          id: "i1",
          snapshot: { email: "cy@acme.com", role: "viewer" },
        },
      }),
      "Ada invited cy@acme.com to HR as Viewer",
    ],
    [
      "a rename, from the snapshot",
      entry({
        action: "workspace.renamed",
        target: { type: "workspace", id: "hr", snapshot: { name: "People" } },
        details: { from: "HR", to: "People" },
      }),
      "Ada renamed HR to People",
    ],
    [
      "a deactivation",
      entry({
        action: "user.deactivated",
        target: { type: "user", id: "u2", snapshot: { name: "Bo" } },
        workspaceId: null,
      }),
      "Ada deactivated Bo",
    ],
    [
      "a provider test",
      entry({
        action: "provider.tested",
        target: { type: "provider", id: "google", snapshot: {} },
        workspaceId: null,
        details: { ok: false },
      }),
      "Ada tested Google sign-in, which failed",
    ],
    [
      "company domains",
      entry({
        action: "settings.domains_changed",
        target: { type: "settings", id: "domains", snapshot: {} },
        workspaceId: null,
        details: { from: [], to: ["acme.com", "acme.org"] },
      }),
      "Ada set the company domains to @acme.com, @acme.org",
    ],
    [
      "no company domains",
      entry({
        action: "settings.domains_changed",
        target: { type: "settings", id: "domains", snapshot: {} },
        workspaceId: null,
        details: { to: [] },
      }),
      "Ada set the company domains to no domains",
    ],
    [
      "enforcement",
      entry({
        action: "settings.enforcement_changed",
        target: { type: "settings", id: "require_company_domains", snapshot: {} },
        details: { enabled: true },
      }),
      "Ada turned on Require company email domains",
    ],
    // Feature 009 (FR-018).
    [
      "a new workflow",
      entry({
        action: "template.created",
        target: { type: "template", id: "wft_1", snapshot: { name: "Support" } },
        details: { from: { id: "wft_starter", name: "Starter" } },
      }),
      "Ada created the workflow Support from Starter",
    ],
    [
      "a renamed workflow",
      entry({
        action: "template.updated",
        target: { type: "template", id: "wft_1", snapshot: { name: "Support" } },
        details: { from: { name: "Support" }, to: { name: "Help desk" } },
      }),
      "Ada renamed the workflow Support to Help desk",
    ],
    [
      "a deleted workflow",
      entry({
        action: "template.deleted",
        target: { type: "template", id: "wft_1", snapshot: { name: "Support" } },
      }),
      "Ada deleted the workflow Support",
    ],
    [
      "an added column",
      entry({
        action: "template.column_added",
        target: { type: "template", id: "wft_1", snapshot: { name: "Support" } },
        details: { column: { id: "c1", name: "QA", category: "in_progress" } },
      }),
      "Ada added the column QA to the workflow Support",
    ],
    [
      "a renamed column",
      entry({
        action: "template.column_updated",
        target: { type: "template", id: "wft_1", snapshot: { name: "Support" } },
        details: {
          column: { id: "c1", name: "Review" },
          name: { from: "Review", to: "In review" },
        },
      }),
      "Ada renamed the column Review to In review in the workflow Support",
    ],
    [
      "a column's new category",
      entry({
        action: "template.column_updated",
        target: { type: "template", id: "wft_1", snapshot: { name: "Support" } },
        details: {
          column: { id: "c1", name: "Review" },
          category: { from: "in_progress", to: "done" },
        },
      }),
      "Ada changed the category of Review to Done in the workflow Support",
    ],
    [
      "a moved column",
      entry({
        action: "template.column_updated",
        target: { type: "template", id: "wft_1", snapshot: { name: "Support" } },
        details: { column: { id: "c1", name: "Review" }, moved: true },
      }),
      "Ada moved the column Review in the workflow Support",
    ],
    [
      "a recoloured column",
      entry({
        action: "template.column_updated",
        target: { type: "template", id: "wft_1", snapshot: { name: "Support" } },
        details: { column: { id: "c1", name: "Review" }, color: { from: "neutral", to: "teal" } },
      }),
      "Ada changed the column Review in the workflow Support",
    ],
    [
      "a removed column with tasks",
      entry({
        action: "template.column_removed",
        target: { type: "template", id: "wft_1", snapshot: { name: "Support" } },
        details: { column: { id: "c1", name: "Review" }, movedTo: { id: "c2", name: "Done" } },
      }),
      "Ada removed the column Review from the workflow Support; its tasks moved to Done",
    ],
    [
      "a removed empty column",
      entry({
        action: "template.column_removed",
        target: { type: "template", id: "wft_1", snapshot: { name: "Support" } },
        details: { column: { id: "c1", name: "Review" } },
      }),
      "Ada removed the column Review from the workflow Support",
    ],
    [
      "a workspace's new default workflow",
      entry({
        action: "workflow.settings_changed",
        target: { type: "workspace", id: "hr", snapshot: {} },
        details: { defaultTemplateId: "wft_1" },
      }),
      "Ada changed the default workflow of HR",
    ],
    [
      "the detach lock turned off",
      entry({
        action: "workflow.settings_changed",
        target: { type: "workspace", id: "hr", snapshot: {} },
        details: { allowDetach: false },
      }),
      "Ada stopped projects in HR from having their own columns",
    ],
    [
      "the detach lock turned on",
      entry({
        action: "workflow.settings_changed",
        target: { type: "workspace", id: "hr", snapshot: {} },
        details: { allowDetach: true },
      }),
      "Ada let projects in HR have their own columns",
    ],
    [
      "the company default workflow",
      entry({
        action: "workflow.settings_changed",
        target: { type: "settings", id: null, snapshot: {} },
        workspaceId: null,
        details: { defaultTemplateId: "wft_1" },
      }),
      "Ada changed the company default workflow",
    ],
    [
      "a deleted label",
      entry({
        action: "label.deleted",
        target: { type: "label", id: "lbl_1", snapshot: { name: "Bug", color: "rose" } },
        details: { removedFrom: 3 },
      }),
      "Ada deleted the label Bug in HR",
    ],
    [
      "a turned-on public link",
      entry({
        action: "project.public_link_enabled",
        target: { type: "project", id: "p1", snapshot: { name: "Website", key: "WEB" } },
      }),
      "Ada turned on the public link of Website",
    ],
    [
      "a started backup",
      entry({ action: "backup.started", target: { type: "backup", id: "b1", snapshot: {} } }),
      "Ada started a backup",
    ],
    [
      "a downloaded backup",
      entry({ action: "backup.downloaded", target: { type: "backup", id: "b1", snapshot: {} } }),
      "Ada downloaded a backup",
    ],
  ];

  it.each(cases)("reads %s as a sentence", (_, e, sentence) => {
    expect(auditSentence(e, ctx)).toBe(sentence);
  });

  it("names a workspace it can't look up generically", () => {
    expect(auditSentence(entry({ action: "member.removed", workspaceId: "gone" }), ctx)).toBe(
      "Ada removed Bo from a workspace",
    );
  });

  it("calls a missing actor Automatic", () => {
    expect(
      auditSentence(
        entry({
          action: "user.deactivated",
          actor: null,
          target: { type: "user", id: "u2", snapshot: { name: "Bo" } },
        }),
        ctx,
      ),
    ).toBe("Automatic deactivated Bo");
  });

  it("falls back to the action code for an unknown action", () => {
    expect(auditSentence(entry({ action: "thing.happened" }), ctx)).toBe("Ada: thing.happened");
  });
});

describe("audit log", () => {
  it("lists a workspace's entries and pages with the cursor", async () => {
    const calls = mockFetch({
      "GET /api/me": () =>
        json({
          user: {
            ...ADA,
            image: null,
            position: null,
            isDeploymentAdmin: false,
            mustChangePassword: false,
          },
          workspaces: [{ id: "hr", name: "HR", role: "admin", archived: false }],
        }),
      "GET /api/admin/audit": (_, url) =>
        url.searchParams.get("cursor")
          ? json({
              entries: [
                entry({
                  id: "e2",
                  action: "member.removed",
                  target: { type: "member", id: "u3", snapshot: { name: "Cy" } },
                }),
              ],
              nextCursor: null,
            })
          : json({ entries: [entry({ action: "member.removed" })], nextCursor: "c1" }),
    });
    renderRoutes({ "/": () => <AuditLog workspaceId="hr" /> }, "/");

    expect(await screen.findByText("Ada removed Bo from HR")).toBeTruthy();
    screen.getByRole("button", { name: "Show older entries" }).click();
    expect(await screen.findByText("Ada removed Cy from HR")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show older entries" })).toBeNull();
    expect(callsTo(calls, "GET", "/api/admin/audit").map((c) => c.search)).toEqual([
      "?workspaceId=hr",
      "?workspaceId=hr&cursor=c1",
    ]);
  });
});
