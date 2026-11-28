/**
 * What both provider adapters share (feature 007 research R1): the From header, the call with a
 * timeout, and turning network failures and `Retry-After` into `EmailSendError`s.
 */
import { MAX_DELIVERY_ERROR_LENGTH } from "@ppm/shared";
import { EMAIL_SEND_TIMEOUT_MS, EmailSendError } from "../ports/email";

/** `"Name" <address>`, quoted so commas or quotes in the name can't break the header. */
export function fromHeader(from: { name: string; address: string }): string {
  return `"${from.name.replace(/["\\]/g, "\\$&")}" <${from.address}>`;
}

/** The provider's reason, cut to what the delivery log keeps (data-model.md `email_delivery.error`). */
export function reasonText(value: unknown, fallback: string): string {
  const text = typeof value === "string" && value.trim() ? value.trim() : fallback;
  return text.length > MAX_DELIVERY_ERROR_LENGTH
    ? `${text.slice(0, MAX_DELIVERY_ERROR_LENGTH - 1)}…`
    : text;
}

/** `Retry-After` in seconds; HTTP dates and nonsense are ignored. */
export function retryAfter(res: Response): number | undefined {
  const value = Number(res.headers.get("retry-after"));
  return Number.isFinite(value) && value > 0 ? Math.ceil(value) : undefined;
}

/** POSTs JSON; a timeout or network failure is a temporary `EmailSendError`. */
export async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ res: Response; json: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(EMAIL_SEND_TIMEOUT_MS),
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new EmailSendError(
      false,
      timedOut ? "The email provider didn't answer in time." : "Couldn't reach the email provider.",
    );
  }
  let json: Record<string, unknown> = {};
  try {
    const parsed: unknown = await res.json();
    if (parsed && typeof parsed === "object") json = parsed as Record<string, unknown>;
  } catch {
    // A body that isn't JSON leaves the status to decide.
  }
  return { res, json };
}
