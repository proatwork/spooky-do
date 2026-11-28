/**
 * The audit log (spec FR-024, contracts/http-api.md `GET /admin/audit`). Entries are shown as
 * sentences built from their snapshots, so they stay readable after renames, deactivations and
 * archiving. Member and invitation entries carry only a workspace id; the name is looked up.
 */
import { infiniteQueryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import type { TFunction } from "i18next";
import { api, unwrap } from "./api";

export type AuditPage = InferResponseType<typeof api.api.admin.audit.$get, 200>;
export type AuditEntry = AuditPage["entries"][number];

export const auditKeys = {
  all: ["audit"] as const,
  list: (workspaceId: string | undefined) => ["audit", workspaceId ?? "all"] as const,
};

/** Newest first, 50 per page; a workspace admin passes their own workspace. */
export const auditQuery = (workspaceId: string | undefined) =>
  infiniteQueryOptions({
    queryKey: auditKeys.list(workspaceId),
    queryFn: ({ pageParam }) =>
      unwrap<AuditPage>(
        api.api.admin.audit.$get({
          query: {
            ...(workspaceId ? { workspaceId } : {}),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

export interface AuditContext {
  t: TFunction;
  /** The current name of a workspace, or undefined when it isn't known. */
  workspaceName: (id: string) => string | undefined;
  /** The display name of a workspace role; other values come back unchanged. */
  roleLabel: (role: string) => string;
  /** The display name of a sign-in provider. */
  providerLabel: (provider: string | undefined) => string | undefined;
}

/** How `member.added` came about (data-model.md `audit_log_entry.details`). */
const VIA_AUTO_JOIN = "auto_join";
const VIA_INVITATION = "invitation";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** "@acme.com, @example.org"; the server stores domains without the "@". */
function domainList(value: unknown): string {
  return Array.isArray(value) ? value.map((d) => `@${text(d)}`).join(", ") : "";
}

/** Every placeholder an audit sentence may use. A type alias, so it satisfies t()'s options. */
type AuditVars = {
  actor: string;
  target: string;
  workspace: string;
  role: string;
  from: string;
  to: string;
  provider: string;
};

type Sentence = (entry: AuditEntry, vars: AuditVars) => string;

function sentences(t: TFunction): Record<string, Sentence> {
  return {
    "deployment.claimed": (_, v) => t("audit.deploymentClaimed", v),
    "workspace.created": (_, v) => t("audit.workspaceCreated", v),
    "workspace.renamed": (e, v) =>
      t("audit.workspaceRenamed", {
        ...v,
        from: text(e.details.from) || v.target,
        to: text(e.details.to) || v.target,
      }),
    "workspace.archived": (_, v) => t("audit.workspaceArchived", v),
    "workspace.restored": (_, v) => t("audit.workspaceRestored", v),
    "workspace.auto_join_changed": (e, v) =>
      e.details.enabled === true ? t("audit.autoJoinOn", v) : t("audit.autoJoinOff", v),
    "member.added": (e, v) => {
      if (e.details.via === VIA_AUTO_JOIN || !e.actor) return t("audit.memberAutoJoined", v);
      if (e.details.via === VIA_INVITATION) return t("audit.memberJoinedByInvitation", v);
      return t("audit.memberAdded", v);
    },
    "member.role_changed": (_, v) => t("audit.memberRoleChanged", v),
    "member.removed": (e, v) =>
      e.details.left === true ? t("audit.memberLeft", v) : t("audit.memberRemoved", v),
    "invitation.created": (_, v) => t("audit.invitationCreated", v),
    "invitation.resent": (_, v) => t("audit.invitationResent", v),
    "invitation.revoked": (_, v) => t("audit.invitationRevoked", v),
    "invitation.accepted": (_, v) => t("audit.invitationAccepted", v),
    "user.deactivated": (_, v) => t("audit.userDeactivated", v),
    "user.reactivated": (_, v) => t("audit.userReactivated", v),
    "user.sessions_ended": (_, v) => t("audit.userSessionsEnded", v),
    "user.password_reset_by_admin": (_, v) => t("audit.userPasswordReset", v),
    "deployment_admin.granted": (_, v) => t("audit.adminGranted", v),
    "deployment_admin.revoked": (_, v) => t("audit.adminRevoked", v),
    "provider.credentials_changed": (_, v) => t("audit.providerCredentialsChanged", v),
    "provider.tested": (e, v) =>
      e.details.ok === true ? t("audit.providerTestPassed", v) : t("audit.providerTestFailed", v),
    "provider.enabled": (_, v) => t("audit.providerEnabled", v),
    "provider.disabled": (_, v) => t("audit.providerDisabled", v),
    "settings.domains_changed": (e, v) =>
      t("audit.domainsChanged", {
        ...v,
        domains: domainList(e.details.to) || t("audit.noDomains"),
      }),
    "email.setup_changed": (_, v) => t("audit.emailSetupChanged", v),
    "email.tested": (e, v) =>
      e.details.ok === true ? t("audit.emailTestPassed", v) : t("audit.emailTestFailed", v),
    "email.enabled": (_, v) => t("audit.emailEnabled", v),
    "email.disabled": (_, v) => t("audit.emailDisabled", v),
    "settings.enforcement_changed": (e, v) =>
      e.details.enabled === true ? t("audit.enforcementOn", v) : t("audit.enforcementOff", v),
  };
}

/** One audit entry as a sentence, e.g. "Ada removed Bo from HR". */
export function auditSentence(entry: AuditEntry, ctx: AuditContext): string {
  const { t } = ctx;
  const snapshot = entry.target.snapshot;
  const role = text(entry.details.role) || text(snapshot.role);
  const vars: AuditVars = {
    actor: entry.actor?.name || t("audit.system"),
    // People by name, invitations by email, workspaces by name, providers by label.
    target:
      text(snapshot.name) ||
      text(snapshot.email) ||
      ctx.providerLabel(entry.target.id ?? undefined) ||
      entry.target.id ||
      "",
    workspace:
      (entry.workspaceId ? ctx.workspaceName(entry.workspaceId) : undefined) ??
      t("audit.unknownWorkspace"),
    role: role ? ctx.roleLabel(role) : "",
    from: text(entry.details.from) ? ctx.roleLabel(text(entry.details.from)) : "",
    to: text(entry.details.to) ? ctx.roleLabel(text(entry.details.to)) : "",
    provider: ctx.providerLabel(entry.target.id ?? undefined) ?? entry.target.id ?? "",
  };
  const sentence = sentences(t)[entry.action];
  return sentence ? sentence(entry, vars) : t("audit.unknown", { ...vars, action: entry.action });
}
