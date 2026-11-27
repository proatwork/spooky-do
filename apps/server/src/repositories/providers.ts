/**
 * Sign-in providers (data-model.md `sign_in_provider.provider`, `sign_in_provider.enabled`,
 * `sign_in_provider.client_id`, `sign_in_provider.client_secret_enc`,
 * `sign_in_provider.pending_client_id`, `sign_in_provider.pending_client_secret_enc`,
 * `sign_in_provider.pending_microsoft_tenant_id`, `sign_in_provider.microsoft_tenant_id`,
 * `sign_in_provider.last_test_at`, `sign_in_provider.last_test_ok`,
 * `sign_in_provider.last_test_message`, `sign_in_provider.updated_by`), and
 * data-model.md `deployment_settings.config_version`, bumped on every change.
 */
import type { Selectable } from "kysely";
import type { SignInProvider } from "../db/types";
import { type AuditEntryInput, auditInsert, auditWhenChanged } from "./audit";
import { getDb } from "./db";
import type { Actor } from "./scope";
import { bumpConfigVersionQuery } from "./settings";

export type ProviderId = "google" | "microsoft";
export const PROVIDER_IDS: readonly ProviderId[] = ["google", "microsoft"];
export type ProviderRow = Selectable<SignInProvider>;

export async function enabledProviders(d1: D1Database): Promise<ProviderId[]> {
  const rows = await getDb(d1)
    .k.selectFrom("sign_in_provider")
    .select("provider")
    .where("enabled", "=", 1)
    .orderBy("provider")
    .execute();
  return rows.map((r) => r.provider);
}

export async function listProviders(d1: D1Database): Promise<ProviderRow[]> {
  return getDb(d1).k.selectFrom("sign_in_provider").selectAll().orderBy("provider").execute();
}

export async function getProvider(
  d1: D1Database,
  provider: ProviderId,
): Promise<ProviderRow | null> {
  return (
    (await getDb(d1)
      .k.selectFrom("sign_in_provider")
      .selectAll()
      .where("provider", "=", provider)
      .executeTakeFirst()) ?? null
  );
}

function audit(
  action: AuditEntryInput["action"],
  actor: Actor,
  provider: ProviderId,
  details: Record<string, unknown> = {},
) {
  return { action, actor, target: { type: "provider" as const, id: provider }, details };
}

export interface CredentialsInput {
  clientId: string;
  /** Encrypted with ports/secrets (R12). Undefined keeps the saved secret. */
  clientSecretEnc: string | undefined;
  microsoftTenantId: string | null;
}

/**
 * Saves credentials. While the provider is enabled they become *pending*: the current ones keep
 * working until the pending ones pass "Test" (research R12). A disabled provider's credentials are
 * replaced directly and need a new test before it can be enabled.
 */
export async function saveCredentials(
  d1: D1Database,
  provider: ProviderId,
  input: CredentialsInput,
  actor: Actor,
  now: number,
): Promise<{ pending: boolean }> {
  const db = getDb(d1);
  const existing = await getProvider(d1, provider);
  const auditEntry = auditInsert(
    d1,
    audit("provider.credentials_changed", actor, provider, { pending: Boolean(existing?.enabled) }),
  );
  if (existing?.enabled === 1) {
    await db.batch([
      db.k
        .updateTable("sign_in_provider")
        .set({
          pending_client_id: input.clientId,
          pending_client_secret_enc: input.clientSecretEnc ?? existing.client_secret_enc,
          pending_microsoft_tenant_id: input.microsoftTenantId,
          updated_by: actor.userId,
        })
        .where("provider", "=", provider),
      auditEntry,
    ]);
    return { pending: true };
  }
  const secret = input.clientSecretEnc ?? existing?.client_secret_enc;
  if (!secret) throw new Error("A client secret is required the first time.");
  const values = {
    client_id: input.clientId,
    client_secret_enc: secret,
    microsoft_tenant_id: input.microsoftTenantId,
    pending_client_id: null,
    pending_client_secret_enc: null,
    pending_microsoft_tenant_id: null,
    credentials_updated_at: now,
    last_test_ok: null,
    last_test_at: null,
    last_test_message: null,
    updated_by: actor.userId,
  };
  await db.batch([
    db.k
      .insertInto("sign_in_provider")
      .values({ provider, enabled: 0, ...values })
      .onConflict((oc) => oc.column("provider").doUpdateSet(values)),
    bumpConfigVersionQuery(d1, actor.userId, now),
    auditEntry,
  ]);
  return { pending: false };
}

/** Records a "Test" result. A passing test promotes pending credentials (R12). */
export async function recordTest(
  d1: D1Database,
  provider: ProviderId,
  result: { ok: boolean; message: string; usedPending: boolean },
  actor: Actor,
  now: number,
): Promise<void> {
  const db = getDb(d1);
  const promote = result.ok && result.usedPending;
  const existing = await getProvider(d1, provider);
  if (!existing) return;
  // A failed test of an enabled provider (pending or current credentials) only records its
  // message: the working credentials keep working (R12), and an enabled provider must keep a
  // passing test on record (FR-017 CHECK).
  const keepStatus = !result.ok && existing.enabled === 1;
  await db.batch([
    db.k
      .updateTable("sign_in_provider")
      .set({
        ...(keepStatus ? {} : { last_test_at: now, last_test_ok: result.ok ? 1 : 0 }),
        last_test_message: result.message,
        ...(promote
          ? {
              client_id: existing.pending_client_id ?? existing.client_id,
              client_secret_enc: existing.pending_client_secret_enc ?? existing.client_secret_enc,
              microsoft_tenant_id: existing.pending_microsoft_tenant_id,
              pending_client_id: null,
              pending_client_secret_enc: null,
              pending_microsoft_tenant_id: null,
              credentials_updated_at: now,
            }
          : {}),
      })
      .where("provider", "=", provider),
    ...(promote ? [bumpConfigVersionQuery(d1, actor.userId, now)] : []),
    auditInsert(
      d1,
      audit("provider.tested", actor, provider, { ok: result.ok, promoted: promote }),
    ),
  ]);
}

/** FR-017: enabling needs a passing test newer than the last credential change (also a CHECK). */
export async function setEnabled(
  d1: D1Database,
  provider: ProviderId,
  enabled: boolean,
  actor: Actor,
  now: number,
) {
  const db = getDb(d1);
  const [updated] = await db.batch([
    db.k
      .updateTable("sign_in_provider")
      .set({ enabled: enabled ? 1 : 0, updated_by: actor.userId })
      .where("provider", "=", provider)
      .where((eb) =>
        enabled
          ? eb.and([
              eb("last_test_ok", "=", 1),
              eb("last_test_at", ">=", eb.ref("credentials_updated_at")),
            ])
          : eb.lit(true),
      )
      .returning("provider"),
    // Only when the guarded UPDATE changed a row: the audit entry, then (chained on the audit
    // insert's changes()) the version bump. A refused enable records nothing.
    auditWhenChanged(
      d1,
      audit(enabled ? "provider.enabled" : "provider.disabled", actor, provider),
    ),
    bumpConfigVersionQuery(d1, actor.userId, now, { onlyIfPreviousChanged: true }),
  ]);
  return (updated?.rows.length ?? 0) > 0;
}

/** People whose only way to sign in is this provider (no password, no other provider). */
export async function providerOnlyUserIds(d1: D1Database, provider: ProviderId): Promise<string[]> {
  const rows = await getDb(d1)
    .k.selectFrom("account as a")
    .select("a.userId")
    .where("a.providerId", "=", provider)
    .where(({ not, exists, selectFrom }) =>
      not(
        exists(
          selectFrom("account as other")
            .select("other.id")
            .whereRef("other.userId", "=", "a.userId")
            .where("other.providerId", "!=", provider),
        ),
      ),
    )
    .distinct()
    .execute();
  return rows.map((r) => r.userId);
}

/** "Test" round-trip state, kept in better-auth's `verification` table for 10 minutes. */
export const TEST_STATE_TTL_MS = 10 * 60 * 1000;
const TEST_STATE_IDENTIFIER_PREFIX = "provider-test:";

export interface TestState {
  provider: ProviderId;
  codeVerifier: string;
  usePending: boolean;
  actor: Pick<Actor, "userId" | "name" | "email">;
}

export async function saveTestState(
  d1: D1Database,
  state: string,
  value: TestState,
  now: number,
): Promise<void> {
  const iso = new Date(now).toISOString();
  await getDb(d1)
    .k.insertInto("verification")
    .values({
      id: state,
      identifier: `${TEST_STATE_IDENTIFIER_PREFIX}${state}`,
      value: JSON.stringify(value),
      expiresAt: new Date(now + TEST_STATE_TTL_MS).toISOString(),
      createdAt: iso,
      updatedAt: iso,
    })
    .execute();
}

/** Reads and deletes the state in one round trip (single use). */
export async function consumeTestState(
  d1: D1Database,
  state: string,
  now: number,
): Promise<TestState | null> {
  const row = await getDb(d1)
    .k.deleteFrom("verification")
    .where("identifier", "=", `${TEST_STATE_IDENTIFIER_PREFIX}${state}`)
    .where("expiresAt", ">", new Date(now).toISOString())
    .returning("value")
    .executeTakeFirst();
  return row ? (JSON.parse(row.value) as TestState) : null;
}
