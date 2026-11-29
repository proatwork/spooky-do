/**
 * The deployment's email setup (feature 007 data-model.md `email_setup.provider`,
 * `email_setup.api_key_enc`, `email_setup.from_name`, `email_setup.from_address`,
 * `email_setup.message_stream`, `email_setup.app_url`, `email_setup.enabled`,
 * `email_setup.credentials_updated_at`, `email_setup.last_test_at`, `email_setup.last_test_ok`,
 * `email_setup.last_test_message`, `email_setup.last_run_at`; research R2).
 *
 * Every write ends its batch with the view query, so each endpoint answers the refreshed setup
 * without another round trip (contracts/http-api.md budgets).
 */
import { type EmailProvider, RECENT_DELIVERIES_WINDOW } from "@ppm/shared";
import { type Selectable, sql } from "kysely";
import type { EmailSetup as EmailSetupRow } from "../db/types";
import { type AuditEntryInput, auditInsert, auditWhenChanged } from "./audit";
import { getDb } from "./db";
import type { Actor } from "./scope";

export type SetupRow = Selectable<EmailSetupRow>;

/** The one row's key (data-model.md `email_setup.id`). */
export const SETUP_ID = 1;

/** contracts/http-api.md "EmailSetup". The key itself is never part of it (FR-002). */
export interface EmailSetupView {
  configured: boolean;
  provider: EmailProvider | null;
  hasKey: boolean;
  fromName: string | null;
  fromAddress: string | null;
  messageStream: string | null;
  appUrl: string | null;
  enabled: boolean;
  lastTest: { at: number; ok: boolean; message: string | null } | null;
  testNeeded: boolean;
  lastRunAt: number | null;
  recentFailures: number;
}

type ViewRow = SetupRow & { recent_failures: number };

/** True when no test has passed since the last change to provider, key or From address. */
export function testNeeded(
  row: Pick<SetupRow, "last_test_ok" | "last_test_at" | "credentials_updated_at">,
) {
  return !(row.last_test_ok === 1 && (row.last_test_at ?? -1) >= row.credentials_updated_at);
}

export function toView(row: ViewRow | null | undefined, recentFailures = 0): EmailSetupView {
  if (!row) {
    return {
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
      recentFailures,
    };
  }
  return {
    configured: true,
    provider: row.provider,
    hasKey: row.api_key_enc.length > 0,
    fromName: row.from_name,
    fromAddress: row.from_address,
    messageStream: row.message_stream,
    appUrl: row.app_url,
    enabled: row.enabled === 1,
    lastTest:
      row.last_test_at !== null
        ? { at: row.last_test_at, ok: row.last_test_ok === 1, message: row.last_test_message }
        : null,
    testNeeded: testNeeded(row),
    lastRunAt: row.last_run_at,
    recentFailures: Number(row.recent_failures),
  };
}

/**
 * Failures since the newest sent email, among the latest finished deliveries (FR-033), so "The
 * last {count} emails failed" is true as written.
 */
const recentFailures = sql<number>`(with recent as (
  select status, created_at, id from email_delivery where status <> 'pending'
  order by created_at desc, id desc limit ${RECENT_DELIVERIES_WINDOW}
) select count(*) from recent r where r.status = 'failed' and not exists (
  select 1 from recent s where s.status = 'sent'
    and (s.created_at > r.created_at or (s.created_at = r.created_at and s.id > r.id))
))`;

function viewQuery(d1: D1Database) {
  return getDb(d1)
    .k.selectFrom("email_setup")
    .selectAll()
    .select(recentFailures.as("recent_failures"))
    .where("id", "=", SETUP_ID);
}

/** The setup row, or null when email isn't set up. One query. */
export async function getSetup(d1: D1Database): Promise<SetupRow | null> {
  return (
    (await getDb(d1)
      .k.selectFrom("email_setup")
      .selectAll()
      .where("id", "=", SETUP_ID)
      .executeTakeFirst()) ?? null
  );
}

/** The view for `GET /admin/email`. One query, also when nothing is set up. */
export async function getSetupView(d1: D1Database): Promise<EmailSetupView> {
  const row = await viewQuery(d1).executeTakeFirst();
  if (row) return toView(row as ViewRow);
  const failures = await getDb(d1).k.selectNoFrom(recentFailures.as("n")).executeTakeFirst();
  return toView(null, Number(failures?.n ?? 0));
}

function audit(
  action: AuditEntryInput["action"],
  actor: Actor,
  details: Record<string, unknown> = {},
): AuditEntryInput {
  return { action, actor, target: { type: "email", id: null }, details };
}

export interface SetupInput {
  provider: EmailProvider;
  /** Encrypted with ports/secrets. Undefined keeps the saved key. */
  apiKeyEnc: string | undefined;
  fromName: string;
  fromAddress: string;
  messageStream: string | null;
  appUrl: string;
}

/**
 * Saves the form. Changing the provider, key or From address needs a new test and turns email
 * off in the same write (FR-004). The audit entry names the changed fields, never the key
 * (FR-006).
 */
export async function saveSetup(
  d1: D1Database,
  existing: SetupRow | null,
  input: SetupInput,
  actor: Actor,
  now: number,
): Promise<EmailSetupView> {
  const apiKeyEnc = input.apiKeyEnc ?? existing?.api_key_enc;
  if (!apiKeyEnc) throw new Error("An API key is required the first time.");
  const messageStream = input.provider === "postmark" ? input.messageStream : null;
  const changed = [
    existing?.provider !== input.provider && "provider",
    input.apiKeyEnc !== undefined && "apiKey",
    existing?.from_address !== input.fromAddress && "fromAddress",
    existing?.from_name !== input.fromName && "fromName",
    existing?.message_stream !== messageStream && "messageStream",
    existing?.app_url !== input.appUrl && "appUrl",
  ].filter((f): f is string => typeof f === "string");
  const credentials = ["provider", "apiKey", "fromAddress"].some((f) => changed.includes(f));
  const values = {
    provider: input.provider,
    api_key_enc: apiKeyEnc,
    from_name: input.fromName,
    from_address: input.fromAddress,
    message_stream: messageStream,
    app_url: input.appUrl,
    updated_at: now,
    updated_by: actor.userId,
    ...(credentials || !existing ? { credentials_updated_at: now, enabled: 0 as const } : {}),
  };
  const db = getDb(d1);
  const results = await db.batch([
    db.k
      .insertInto("email_setup")
      .values({ id: SETUP_ID, credentials_updated_at: now, enabled: 0 as const, ...values })
      .onConflict((oc) => oc.column("id").doUpdateSet(values)),
    auditInsert(
      d1,
      audit("email.setup_changed", actor, {
        fields: changed,
        turnedOff: credentials && existing?.enabled === 1,
      }),
    ),
    viewQuery(d1),
  ]);
  return toView(results[2]?.rows[0] as ViewRow);
}

export interface TestOutcome {
  ok: boolean;
  /** The provider's reason when it refused. */
  reason: string | null;
  provider: EmailProvider;
  recipient: string;
  messageId: string | null;
  deliveryId: string;
  /** The setup's credential time when the test started: a change since voids the result. */
  credentialsUpdatedAt: number;
}

/** Records a test email: the setup's last test, a `test` delivery, and the audit entry. */
export async function recordTest(
  d1: D1Database,
  actor: Actor,
  outcome: TestOutcome,
  now: number,
): Promise<EmailSetupView> {
  const db = getDb(d1);
  const results = await db.batch([
    db.k
      .updateTable("email_setup")
      .set({
        // A failed test of a setup that is on changes nothing on the setup, as 001's providers
        // do: a passing test stays on record (the FR-004 CHECK) and it keeps sending. The
        // failure shows in the answer and the delivery log.
        last_test_message: outcome.ok
          ? null
          : sql<
              string | null
            >`case when enabled = 1 then last_test_message else ${outcome.reason} end`,
        last_test_at: outcome.ok
          ? now
          : sql<number>`case when enabled = 1 then last_test_at else ${now} end`,
        last_test_ok: outcome.ok
          ? 1
          : sql<0 | 1>`case when enabled = 1 then last_test_ok else 0 end`,
      })
      .where("id", "=", SETUP_ID)
      // Credentials saved while the test was sending weren't tested (FR-004).
      .where("credentials_updated_at", "=", outcome.credentialsUpdatedAt),
    db.k.insertInto("email_delivery").values({
      id: outcome.deliveryId,
      user_id: actor.userId,
      recipient: outcome.recipient,
      kind: "test",
      status: outcome.ok ? "sent" : "failed",
      attempts: 1,
      provider: outcome.provider,
      provider_message_id: outcome.messageId,
      error: outcome.reason,
      created_at: now,
      updated_at: now,
    }),
    auditInsert(d1, audit("email.tested", actor, { ok: outcome.ok })),
    viewQuery(d1),
  ]);
  return toView(results[3]?.rows[0] as ViewRow);
}

/**
 * Turns email on or off. Turning on needs a passing test newer than the last credential change
 * (FR-004, also a CHECK); a refused enable changes and records nothing. Null when it was refused.
 */
export async function setEnabled(
  d1: D1Database,
  enabled: boolean,
  actor: Actor,
  now: number,
): Promise<EmailSetupView | null> {
  const db = getDb(d1);
  const results = await db.batch([
    db.k
      .updateTable("email_setup")
      .set({ enabled: enabled ? 1 : 0, updated_at: now, updated_by: actor.userId })
      .where("id", "=", SETUP_ID)
      .where("enabled", "=", enabled ? 0 : 1)
      .where((eb) =>
        enabled
          ? eb.and([
              eb("last_test_ok", "=", 1),
              eb("last_test_at", ">=", eb.ref("credentials_updated_at")),
            ])
          : eb.lit(true),
      ),
    auditWhenChanged(d1, audit(enabled ? "email.enabled" : "email.disabled", actor)),
    viewQuery(d1),
  ]);
  const view = toView(results[2]?.rows[0] as ViewRow | undefined);
  return view.enabled === enabled ? view : null;
}
