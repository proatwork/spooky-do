/**
 * Email port (research R14). Account emails (invitations, password resets) still have only the
 * "not configured" adapter, and every branch that needs them is tested with a fake. Feature 007
 * adds provider senders for digests and test emails, below.
 */
import type { EmailProvider } from "@ppm/shared";
import { postmarkSender } from "../email/postmark";
import { resendSender } from "../email/resend";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailSender {
  isConfigured(): boolean;
  send(message: EmailMessage): Promise<void>;
}

export const notConfiguredEmailSender: EmailSender = {
  isConfigured: () => false,
  send: async () => {
    throw new Error("Email sending is not configured.");
  },
};

let override: EmailSender | undefined;

export function emailSender(): EmailSender {
  return override ?? notConfiguredEmailSender;
}

/** Test-only: install a fake sender. Returns a function that removes it. */
export function setEmailSender(sender: EmailSender | undefined): () => void {
  const previous = override;
  override = sender;
  return () => {
    override = previous;
  };
}

// ---------------------------------------------------------------------------------------------
// Provider senders (feature 007 research R1). Digests and test emails go through the provider
// the deployment admin set up; account emails above stay "not configured" until a later feature.

/** An email to send through a provider, with what digests need beyond `EmailMessage`. */
export interface OutboundEmail extends EmailMessage {
  from: { name: string; address: string };
  /** `List-Unsubscribe` and friends (research R10). */
  headers: Record<string, string>;
  /** The delivery ID; Resend drops a repeat within 24 hours (research R6). */
  idempotencyKey: string;
}

export interface ProviderConfig {
  provider: EmailProvider;
  apiKey: string;
  /** Postmark only. */
  messageStream: string | null;
  /** `EMAIL_API_BASE_URL`: development and e2e only. */
  baseUrl?: string | undefined;
}

export interface SendResult {
  /** The provider's reference; null when Resend reports the same delivery was accepted earlier. */
  messageId: string | null;
}

export interface ProviderSender {
  send(message: OutboundEmail): Promise<SendResult>;
}

/**
 * A provider refused or failed. `permanent` refusals (bad key, address or sender) aren't retried
 * (spec FR-029); temporary ones are, after `retryAfterS` when the provider says.
 */
export class EmailSendError extends Error {
  constructor(
    readonly permanent: boolean,
    readonly reason: string,
    readonly retryAfterS?: number,
  ) {
    super(reason);
    this.name = "EmailSendError";
  }
}

/** A provider call that takes longer than this counts as a temporary failure. */
export const EMAIL_SEND_TIMEOUT_MS = 10_000;

let providerOverride: ((config: ProviderConfig) => ProviderSender) | undefined;

export function emailSenderFor(config: ProviderConfig): ProviderSender {
  if (providerOverride) return providerOverride(config);
  return config.provider === "postmark" ? postmarkSender(config) : resendSender(config);
}

/** Test-only: replace every provider sender. Returns a function that removes the override. */
export function setProviderSender(
  factory: ((config: ProviderConfig) => ProviderSender) | undefined,
): () => void {
  const previous = providerOverride;
  providerOverride = factory;
  return () => {
    providerOverride = previous;
  };
}
