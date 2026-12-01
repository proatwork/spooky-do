/**
 * Builds and signs webhook requests (feature 012 research R11). Kept out of `src/index.ts`,
 * whose exports are the Worker's.
 */
import type { EventDetails, PluginEvent } from "@ppm/shared";
import { WEBHOOK_COMMENT_MAX_CHARS, WEBHOOK_PAYLOAD_VERSION, type WebhookPayload } from "./payload";

export const TEST_SUMMARY = "This is a test event.";

/** At most `max` code points, so a character is never cut in half. */
export function cutText(text: string, max: number): { text: string; truncated: boolean } {
  const points = Array.from(text);
  return points.length <= max
    ? { text, truncated: false }
    : { text: points.slice(0, max).join(""), truncated: true };
}

/** What a payload says when the event's details can't be read any more. */
export function fallbackSummary(event: PluginEvent): string {
  const what = event.subject.ref ?? event.subject.id;
  return `${event.name} happened on ${what}.`;
}

/**
 * The payload for one event. `details` is null for test events and when the subject can't be
 * read any more: the payload then carries the event's IDs only.
 */
export function buildPayload(
  event: PluginEvent,
  details: EventDetails | null,
  opts: { test: boolean; baseUrl: string },
): WebhookPayload {
  const comment = details?.comment
    ? (() => {
        const cut =
          details.comment.body === null
            ? { text: null, truncated: false }
            : cutText(details.comment.body, WEBHOOK_COMMENT_MAX_CHARS);
        return { id: details.comment.id, body: cut.text, truncated: cut.truncated };
      })()
    : null;
  const task = details?.task ?? null;
  return {
    version: WEBHOOK_PAYLOAD_VERSION,
    id: event.id,
    event: event.name,
    occurredAt: event.occurredAt,
    sequence: event.sequence,
    test: opts.test,
    workspace: { id: event.workspaceId },
    project: details?.project ?? null,
    actor: { id: event.actor.userId, name: details?.actor.name ?? null, via: event.actor.via },
    subject: event.subject,
    data: event.data,
    task: task
      ? {
          id: task.id,
          ref: task.ref,
          title: task.title,
          status: task.status,
          statusCategory: task.statusCategory,
          toStatus: task.toStatus,
          toStatusCategory: task.toStatusCategory,
          fromStatus: task.fromStatus,
          fromStatusCategory: task.fromStatusCategory,
          priority: task.priority,
          fromPriority: task.fromPriority,
          parentId: task.parentId,
          depth: task.depth,
        }
      : null,
    comment,
    attachment: details?.attachment ?? null,
    summary: opts.test ? TEST_SUMMARY : (details?.summary ?? fallbackSummary(event)),
    url: details?.url ?? opts.baseUrl,
  };
}

const encoder = new TextEncoder();

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** `t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>` (spec "Signature"). */
export async function signature(
  secret: string,
  body: string,
  unixSeconds: number,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${unixSeconds}.${body}`));
  return `t=${unixSeconds},v1=${hex(mac)}`;
}
