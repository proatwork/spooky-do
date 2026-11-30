/**
 * The sample plugin's manifest (feature 011 research R2, R12). The core imports it as
 * `@ppm/plugin-sample/manifest` into apps/server/src/plugins/registry.ts.
 */
import { definePlugin } from "@ppm/plugin-kit";

export default definePlugin({
  id: "sample",
  name: "Sample",
  version: "1.0.0",
  description:
    "Counts completed tasks and new comments, and writes a daily summary. The template for new plugins.",
  events: [
    { name: "task.completed", version: 1 },
    { name: "comment.created", version: 1 },
  ],
  scopes: ["tasks:read", "storage"],
  settings: [
    { key: "greeting", label: "Greeting", type: "text", required: false },
    { key: "token", label: "API token", type: "secret", required: false },
  ],
  schedules: ["0 6 * * *"],
  outboundHosts: [],
  limits: {},
});
