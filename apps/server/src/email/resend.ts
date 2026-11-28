/**
 * Resend adapter (feature 007 research R1, provider-notes.md): `POST /emails` with the delivery
 * ID as `Idempotency-Key`. Bad keys, senders and fields are permanent; rate limits, quotas and
 * provider errors are temporary.
 */
import { EMAIL_RETRY_DELAYS_S } from "@ppm/shared";
import { EmailSendError, type ProviderConfig, type ProviderSender } from "../ports/email";
import { fromHeader, postJson, reasonText, retryAfter } from "./http";

export const RESEND_API_URL = "https://api.resend.com";

/** Quotas reset at midnight or at the month's end: wait the longest delay, not seconds. */
const QUOTA_ERRORS = new Set(["daily_quota_exceeded", "monthly_quota_exceeded"]);
/** Same key still in flight, or a resource briefly locked: try again later. */
const BUSY_ERRORS = new Set(["concurrent_idempotent_requests", "resource_locked"]);
/** The key was used before with a different body: the earlier attempt was accepted. */
const ALREADY_ACCEPTED = "invalid_idempotent_request";

export function resendSender(config: ProviderConfig): ProviderSender {
  const base = config.baseUrl ?? RESEND_API_URL;
  return {
    async send(message) {
      const { res, json } = await postJson(
        `${base}/emails`,
        { authorization: `Bearer ${config.apiKey}`, "idempotency-key": message.idempotencyKey },
        {
          from: fromHeader(message.from),
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
          headers: message.headers,
        },
      );
      if (res.ok) {
        const id = typeof json.id === "string" ? json.id : null;
        return { messageId: id };
      }
      const name = typeof json.name === "string" ? json.name : "";
      const reason = reasonText(json.message, `Resend answered ${res.status}.`);
      if (res.status === 409 && name === ALREADY_ACCEPTED) return { messageId: null };
      if (res.status === 429 && QUOTA_ERRORS.has(name)) {
        throw new EmailSendError(false, reason, EMAIL_RETRY_DELAYS_S.at(-1));
      }
      if (res.status === 429 || res.status >= 500 || BUSY_ERRORS.has(name)) {
        throw new EmailSendError(false, reason, retryAfter(res));
      }
      throw new EmailSendError(true, reason);
    },
  };
}
