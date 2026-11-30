/**
 * The protocol between the core and a plugin Worker (feature 011 research R10). The core POSTs
 * these bodies through the plugin's service binding; a 2xx answer acknowledges, anything else (or
 * a timeout) is a failure and is retried. The bodies aren't strict: fields the core adds later
 * must not make deployed plugins refuse deliveries.
 */
import { pluginEventSchema } from "@ppm/shared";
import { z } from "zod";

export const PLUGIN_PATHS = { events: "/events", scheduled: "/scheduled" } as const;

export const installationSchema = z
  .object({
    id: z
      .string()
      .describe(
        "The installation: one per plugin per workspace, or several for a plugin with `instances`.",
      ),
    workspaceId: z.string().describe("The one workspace the installation and its token are in."),
    robotUserId: z
      .string()
      .describe(
        "The plugin's own member in this workspace: events whose `actor.userId` is this one are your own changes.",
      ),
  })
  .describe("The installation the call is for.");

export const settingsSchema = z
  .record(z.string(), z.union([z.string(), z.boolean()]))
  .describe(
    "The installation's settings by key, secrets decrypted. Use them for this call; never store them.",
  );

export const apiAccessSchema = z
  .object({
    baseUrl: z.string().describe("The deployment's origin. API paths start at `{baseUrl}/api`."),
    token: z
      .string()
      .describe(
        "Bearer token for this installation, with the manifest's scopes. Expires 15 minutes after the call.",
      ),
  })
  .describe("How to call the API back.");

export const eventsRequestSchema = z
  .object({
    delivery: z
      .object({
        id: z.string().describe("The delivery log entry."),
        attempt: z
          .int()
          .positive()
          .describe(
            "1 on the first try, up to 5 (standard retries) or 8 (extended); see `delivery` in the manifest.",
          ),
        test: z
          .boolean()
          .optional()
          .describe(
            "True for a test an admin sent: the event is the catalog example, its IDs don't exist, and it isn't retried.",
          ),
      })
      .describe("This delivery attempt."),
    installation: installationSchema,
    event: pluginEventSchema.describe(
      "The event: the catalog envelope, with the event's payload in `data`.",
    ),
    settings: settingsSchema,
    api: apiAccessSchema,
  })
  .describe(`The body of \`POST ${PLUGIN_PATHS.events}\`: one event for one installation.`);

export const scheduledRequestSchema = z
  .object({
    run: z
      .object({
        id: z.string().describe("The run: one per installation per matching minute."),
        cron: z.string().describe("The manifest schedule that matched."),
        scheduledTime: z.number().describe("The matching minute, epoch milliseconds (UTC)."),
      })
      .describe("This scheduled run."),
    installation: installationSchema,
    settings: settingsSchema,
    api: apiAccessSchema,
  })
  .describe(`The body of \`POST ${PLUGIN_PATHS.scheduled}\`: one scheduled run.`);

export type Installation = z.infer<typeof installationSchema>;
export type PluginSettings = z.infer<typeof settingsSchema>;
export type ApiAccess = z.infer<typeof apiAccessSchema>;
export type EventsRequest = z.infer<typeof eventsRequestSchema>;
export type ScheduledRequest = z.infer<typeof scheduledRequestSchema>;
