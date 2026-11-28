/**
 * Postmark adapter (feature 007 research R1, provider-notes.md): `POST /email` on the admin's
 * message stream. Postmark has no idempotency key (research R6). 401 and 422 (bad token, address,
 * inactive recipient, unconfirmed sender) are permanent; 429 and 5xx are temporary.
 */
import { DEFAULT_POSTMARK_STREAM } from "@ppm/shared";
import { EmailSendError, type ProviderConfig, type ProviderSender } from "../ports/email";
import { fromHeader, postJson, reasonText, retryAfter } from "./http";

export const POSTMARK_API_URL = "https://api.postmarkapp.com";

export function postmarkSender(config: ProviderConfig): ProviderSender {
  const base = config.baseUrl ?? POSTMARK_API_URL;
  return {
    async send(message) {
      const { res, json } = await postJson(
        `${base}/email`,
        { "x-postmark-server-token": config.apiKey },
        {
          From: fromHeader(message.from),
          To: message.to,
          Subject: message.subject,
          TextBody: message.text,
          HtmlBody: message.html,
          Headers: Object.entries(message.headers).map(([Name, Value]) => ({ Name, Value })),
          MessageStream: config.messageStream ?? DEFAULT_POSTMARK_STREAM,
        },
      );
      const code = typeof json.ErrorCode === "number" ? json.ErrorCode : res.ok ? 0 : -1;
      if (res.ok && code === 0) {
        return { messageId: typeof json.MessageID === "string" ? json.MessageID : null };
      }
      const reason = reasonText(json.Message, `Postmark answered ${res.status}.`);
      if (res.status === 429 || res.status >= 500) {
        throw new EmailSendError(false, reason, retryAfter(res));
      }
      throw new EmailSendError(true, reason);
    },
  };
}
