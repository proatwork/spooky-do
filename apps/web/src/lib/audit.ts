/**
 * The audit log (spec FR-024, contracts/http-api.md `GET /admin/audit`). Entries are shown as
 * sentences built from their snapshots, so they stay readable after renames, deactivations and
 * archiving. Member and invitation entries carry only a workspace id; the name is looked up.
 */
import { STATUS_CATEGORIES, type StatusCategory } from "@ppm/shared";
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

/** A name kept in the details as `{ name }`, e.g. a template's old name or a column. */
function named(value: unknown): string {
  return value && typeof value === "object" ? text((value as { name?: unknown }).name) : "";
}

/** The `to` side of a `{ from, to }` change in the details. */
function changedTo(value: unknown): unknown {
  return value && typeof value === "object" ? (value as { to?: unknown }).to : undefined;
}

function isCategory(value: unknown): value is StatusCategory {
  return (STATUS_CATEGORIES as readonly unknown[]).includes(value);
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
    // Feature 009 (FR-018): templates by their name at the time, columns by theirs.
    "template.created": (e, v) => t("audit.templateCreated", { ...v, from: named(e.details.from) }),
    "template.updated": (e, v) =>
      t("audit.templateRenamed", {
        ...v,
        from: named(e.details.from) || v.target,
        to: named(e.details.to) || v.target,
      }),
    "template.deleted": (_, v) => t("audit.templateDeleted", v),
    "template.column_added": (e, v) =>
      t("audit.columnAdded", { ...v, column: named(e.details.column) }),
    "template.column_updated": (e, v) => {
      const column = named(e.details.column);
      const name = e.details.name as { from?: unknown; to?: unknown } | undefined;
      const category = changedTo(e.details.category);
      if (name && text(name.to)) {
        return t("audit.columnRenamed", {
          ...v,
          from: text(name.from) || column,
          to: text(name.to),
        });
      }
      if (isCategory(category)) {
        return t("audit.columnRecategorised", {
          ...v,
          column,
          category: t(`workflows.categories.${category}`),
        });
      }
      if (e.details.moved === true) return t("audit.columnMoved", { ...v, column });
      return t("audit.columnChanged", { ...v, column });
    },
    "template.column_removed": (e, v) => {
      const column = named(e.details.column);
      const movedTo = named(e.details.movedTo);
      return movedTo
        ? t("audit.columnRemovedMoved", { ...v, column, movedTo })
        : t("audit.columnRemoved", { ...v, column });
    },
    // The details name template ids, not names, so these stay general.
    "workflow.settings_changed": (e, v) => {
      if (!e.workspaceId) return t("audit.companyDefaultChanged", v);
      const changesDefault = e.details.defaultTemplateId !== undefined;
      const lock = e.details.allowDetach;
      if (changesDefault && lock === undefined) return t("audit.workflowDefaultChanged", v);
      if (!changesDefault && lock === true) return t("audit.detachOn", v);
      if (!changesDefault && lock === false) return t("audit.detachOff", v);
      return t("audit.workflowSettingsChanged", v);
    },
    "label.deleted": (_, v) => t("audit.labelDeleted", v),
    // Feature 014: a project's public link.
    "project.public_link_enabled": (_, v) => t("audit.publicLinkEnabled", v),
    "project.public_link_disabled": (_, v) => t("audit.publicLinkDisabled", v),
    "project.public_link_replaced": (_, v) => t("audit.publicLinkReplaced", v),
    // Feature 015: backups.
    "backup.started": (_, v) => t("audit.backupStarted", v),
    "backup.downloaded": (_, v) => t("audit.backupDownloaded", v),
    // Feature 008: Admin -> Files.
    "storage.location_changed": (e, v) => {
      const to = e.details.to as { kind?: string; bucket?: string } | undefined;
      return to?.kind === "s3" && typeof to.bucket === "string"
        ? t("audit.storageToBucket", { ...v, bucket: to.bucket })
        : t("audit.storageToBuiltin", v);
    },
    "storage.limits_changed": (_, v) => t("audit.storageLimitsChanged", v),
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
