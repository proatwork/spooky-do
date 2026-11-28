/**
 * Feature 007 test support: a fake provider behind `setProviderSender`, and an email setup
 * saved straight to the database for tests that aren't about Admin → Email.
 */
import { env } from "cloudflare:workers";
import { onTestFinished } from "vitest";
import {
  EmailSendError,
  type OutboundEmail,
  type ProviderConfig,
  setProviderSender,
} from "../../src/ports/email";
import { encryptSecret } from "../../src/ports/secrets";
import { getDb } from "../../src/repositories/db";
import { testConfig } from "./fixtures";

export interface FakeProvider {
  sent: OutboundEmail[];
  configs: ProviderConfig[];
  /** Answers for the next sends, in order; a send with none left succeeds. */
  next: (EmailSendError | Error | "ok")[];
}

/** Installs a fake provider for the current test; removed when it finishes. */
export function fakeProvider(): FakeProvider {
  const fake: FakeProvider = { sent: [], configs: [], next: [] };
  let seq = 0;
  const restore = setProviderSender((config) => ({
    async send(message) {
      fake.configs.push(config);
      const answer = fake.next.shift() ?? "ok";
      if (answer !== "ok") throw answer;
      fake.sent.push(message);
      return { messageId: `msg-${++seq}` };
    },
  }));
  onTestFinished(restore);
  return fake;
}

export const temporary = (reason = "Service unavailable", retryAfterS?: number) =>
  new EmailSendError(false, reason, retryAfterS);
export const permanent = (reason = "Invalid `to` field.") => new EmailSendError(true, reason);

export const API_KEY = "re_test_key_0123456789";
export const APP_URL = "https://pm.example.com";

/** A saved setup, on by default, with a passing test. */
export async function saveEmailSetup(
  adminId: string,
  opts: { enabled?: boolean; provider?: "resend" | "postmark" } = {},
): Promise<void> {
  const now = Date.now();
  const values = {
    provider: opts.provider ?? ("resend" as const),
    api_key_enc: await encryptSecret(testConfig().secretsKey, API_KEY),
    from_name: "PPM",
    from_address: "digest@example.com",
    message_stream: null,
    app_url: APP_URL,
    enabled: opts.enabled === false ? 0 : 1,
    credentials_updated_at: now - 1000,
    last_test_at: now - 500,
    last_test_ok: 1,
    last_test_message: null,
    updated_at: now,
    updated_by: adminId,
  } as const;
  await getDb(env.DB)
    .k.insertInto("email_setup")
    .values({ id: 1, ...values })
    .onConflict((oc) => oc.column("id").doUpdateSet(values))
    .execute();
}
