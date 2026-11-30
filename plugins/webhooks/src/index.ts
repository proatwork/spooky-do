/**
 * The webhooks plugin (feature 012): each event this installation (one webhook) receives is sent
 * to the admin's address as a signed POST.
 * 1. One API read (`events:read`) gives names, a summary and a link; test events skip it.
 * 2. The URL is checked with the SSRF guard before every request.
 * 3. Redirects aren't followed; anything but 2xx, or no answer in 10 s, throws so the core retries.
 */
import { ApiCallError, checkOutboundUrl, createPlugin } from "@ppm/plugin-kit";
import { type EventDetails, eventDetailsSchema } from "@ppm/shared";
import { buildPayload, cutText, signature } from "./build";
import { WEBHOOK_HEADERS, WEBHOOK_USER_AGENT } from "./payload";

const WEBHOOK_TIMEOUT_MS = 10_000;
const HTTP_NOT_FOUND = 404;
const RECEIVER_TEXT_MAX = 120;
/** Bytes-ish of a receiver's error answer read at most. */
const RECEIVER_READ_MAX = 4096;

async function readDetails(
  api: { get(path: string): Promise<unknown> },
  eventId: string,
): Promise<EventDetails | null> {
  try {
    return eventDetailsSchema.parse(await api.get(`/plugin/events/${encodeURIComponent(eventId)}`));
  } catch (error) {
    // The subject is gone: send the IDs we have. Anything else (rate limit, outage) is retried.
    if (error instanceof ApiCallError && error.status === HTTP_NOT_FOUND) return null;
    throw error;
  }
}

/** The start of the receiver's answer: reads at most a few KB, cut by characters. */
async function receiverText(res: Response): Promise<string> {
  let text = "";
  try {
    const reader = res.body?.getReader();
    const decoder = new TextDecoder();
    while (reader && text.length < RECEIVER_READ_MAX) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    await reader?.cancel().catch(() => undefined);
  } catch {
    // No readable answer: the status says enough.
  }
  const clean = text.trim().replace(/\s+/g, " ");
  return clean ? `: ${cutText(clean, RECEIVER_TEXT_MAX).text}` : "";
}

export default createPlugin({
  async onEvent({ event, delivery, settings, api, fetch }) {
    const url = typeof settings.url === "string" ? settings.url : "";
    const secret = typeof settings.secret === "string" ? settings.secret : "";
    if (!url || !secret) throw new Error("This webhook has no address or signing secret.");
    if (checkOutboundUrl(url)) throw new Error("This address can't receive webhooks.");

    const test = delivery.test === true;
    const details = test ? null : await readDetails(api, event.id);
    const body = JSON.stringify(buildPayload(event, details, { test, baseUrl: api.baseUrl }));
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "user-agent": WEBHOOK_USER_AGENT,
      [WEBHOOK_HEADERS.signature]: await signature(secret, body, Math.floor(Date.now() / 1000)),
      [WEBHOOK_HEADERS.event]: event.name,
      [WEBHOOK_HEADERS.eventId]: event.id,
      ...(test ? { [WEBHOOK_HEADERS.test]: "1" } : {}),
    };

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new Error(`The receiver didn't answer within ${WEBHOOK_TIMEOUT_MS / 1000} s.`);
      }
      throw new Error("Couldn't reach the receiver.");
    }
    if (res.status < 200 || res.status > 299) {
      throw new Error(`The receiver answered ${res.status}${await receiverText(res)}`);
    }
    return { note: `The receiver answered ${res.status}.` };
  },
});
