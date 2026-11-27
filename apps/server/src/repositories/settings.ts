/** Deployment settings (data-model.md `deployment_settings`). */
import { sql } from "kysely";
import { auditInsert } from "./audit";
import { getDb } from "./db";

/** data-model.md `deployment_settings.config_version`: bumped on every sign-in or domain change. */
export async function getConfigVersion(d1: D1Database): Promise<number> {
  const row = await getDb(d1)
    .k.selectFrom("deployment_settings")
    .select("config_version")
    .where("id", "=", 1)
    .executeTakeFirstOrThrow();
  return row.config_version;
}

export function bumpConfigVersionQuery(
  d1: D1Database,
  updatedBy: string | null,
  now: number,
  opts: { onlyIfPreviousChanged?: boolean } = {},
) {
  const q = getDb(d1)
    .k.updateTable("deployment_settings")
    .set((eb) => ({
      config_version: eb("config_version", "+", 1),
      updated_at: now,
      updated_by: updatedBy,
    }))
    .where("id", "=", 1);
  // In a batch, SQLite's changes() refers to the statement just before this one.
  return opts.onlyIfPreviousChanged ? q.where(sql<boolean>`changes() > 0`) : q;
}

export interface DomainSettings {
  companyDomains: string[];
  requireCompanyDomains: boolean;
}

/**
 * data-model.md `deployment_settings.company_domains`, `deployment_settings.require_company_domains`.
 */
export async function getDomainSettings(d1: D1Database): Promise<DomainSettings> {
  const row = await getDb(d1)
    .k.selectFrom("deployment_settings")
    .select(["company_domains", "require_company_domains"])
    .where("id", "=", 1)
    .executeTakeFirstOrThrow();
  return {
    companyDomains: JSON.parse(row.company_domains) as string[],
    requireCompanyDomains: row.require_company_domains === 1,
  };
}

/** SQL for an email's domain (everything after the `@`; emails are validated to contain one). */
const emailDomainSql = (column: string) =>
  sql<string>`substr(${sql.ref(column)}, instr(${sql.ref(column)}, '@') + 1)`;

export interface EnforcementPreview {
  affectedAccounts: { id: string; name: string; email: string }[];
  affectedInvitations: number;
}

/**
 * Who "Require company email domains" would block (FR-021a): active accounts whose email isn't
 * verified, or isn't on one of the domains, and pending invitations to outside emails. One batch.
 */
export async function previewEnforcement(
  d1: D1Database,
  domains: string[],
  now: number,
): Promise<EnforcementPreview> {
  const db = getDb(d1);
  const domainList = domains.length > 0 ? domains : [""];
  const [accounts, invitations] = await db.batch([
    db.k
      .selectFrom("user")
      .select(["id", "name", "email"])
      .where("banned", "=", 0)
      .where((eb) =>
        eb.or([eb("emailVerified", "=", 0), eb(emailDomainSql("email"), "not in", domainList)]),
      )
      .orderBy("email"),
    db.k
      .selectFrom("invitation")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("status", "=", "pending")
      .where("expiresAt", ">", new Date(now).toISOString())
      .where(emailDomainSql("email"), "not in", domainList),
  ]);
  return {
    affectedAccounts: (accounts?.rows ?? []) as EnforcementPreview["affectedAccounts"],
    affectedInvitations: Number(invitations?.rows[0]?.n ?? 0),
  };
}

/** Saves the domains and the enforcement switch, bumps config_version and audits each change. */
export async function saveDomainSettings(
  d1: D1Database,
  next: DomainSettings,
  actor: { userId: string; name: string; email: string },
  now: number,
): Promise<void> {
  const db = getDb(d1);
  const current = await getDomainSettings(d1);
  const domainsChanged =
    JSON.stringify(current.companyDomains) !== JSON.stringify(next.companyDomains);
  const enforcementChanged = current.requireCompanyDomains !== next.requireCompanyDomains;
  await db.batch([
    db.k
      .updateTable("deployment_settings")
      .set({
        company_domains: JSON.stringify(next.companyDomains),
        require_company_domains: next.requireCompanyDomains ? 1 : 0,
      })
      .where("id", "=", 1),
    bumpConfigVersionQuery(d1, actor.userId, now),
    ...(domainsChanged
      ? [
          auditInsert(d1, {
            action: "settings.domains_changed",
            actor,
            target: { type: "settings", id: "domains" },
            details: { from: current.companyDomains, to: next.companyDomains },
          }),
        ]
      : []),
    ...(enforcementChanged
      ? [
          auditInsert(d1, {
            action: "settings.enforcement_changed",
            actor,
            target: { type: "settings", id: "require_company_domains" },
            details: { enabled: next.requireCompanyDomains },
          }),
        ]
      : []),
  ]);
}
