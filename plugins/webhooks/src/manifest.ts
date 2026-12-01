/**
 * The webhooks plugin's manifest (feature 012 research R11). The core imports it as
 * `@ppm/plugin-webhooks/manifest` into apps/server/src/plugins/registry.ts. One webhook is one
 * installation; a workspace can have up to 20.
 */
import { definePlugin } from "@ppm/plugin-kit";

export const WEBHOOKS_MAX = 20;

export default definePlugin({
  id: "webhooks",
  name: "Webhooks",
  version: "1.0.0",
  description:
    "Sends this workspace's changes to another system's address as signed HTTP requests, so you can connect tools without a dedicated plugin.",
  events: [
    { name: "project.created", version: 1 },
    { name: "task.created", version: 1 },
    { name: "comment.created", version: 1 },
    { name: "task.priority_changed", version: 1 },
    { name: "task.status_changed", version: 1 },
    // Feature 008: "File attached" and its removal.
    { name: "attachment.added", version: 1 },
    { name: "attachment.removed", version: 1 },
  ],
  scopes: ["events:read", "projects:read", "tasks:read", "comments:read"],
  settings: [
    { key: "url", label: "Address (https)", type: "url", required: true },
    { key: "secret", label: "Signing secret", type: "secret", required: true, generated: true },
  ],
  schedules: [],
  outboundHosts: ["*"],
  instances: { max: WEBHOOKS_MAX, itemName: "webhook" },
  delivery: { retries: "extended" },
  // The receiver gets 10 s; the details read and signing fit in the rest.
  limits: { timeoutMs: 20_000, queryBudget: 8 },
});
