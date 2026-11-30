/**
 * The sample plugin (feature 011 research R12): the template and working example.
 * - Each event it receives adds one to the count in storage key `count:<event name>`.
 * - Its daily run writes `summary:<YYYY-MM-DD>` (UTC) with the counts as JSON.
 */
import { createPlugin, type PluginStorage } from "@ppm/plugin-kit";
import { countKey, summaryKey } from "./keys";
import manifest from "./manifest";

async function count(storage: PluginStorage, eventName: string): Promise<number> {
  return Number((await storage.get(countKey(eventName))) ?? 0);
}

export default createPlugin({
  async onEvent({ event, api }) {
    // Delivery is at least once: a retry can repeat an event. A plugin whose effect must happen
    // once would first check (and then store) `event.id`; see docs/plugins/GUIDE.md "Patterns".
    // Read-then-write isn't atomic either: two deliveries handled at once can lose a count. Fine
    // for a sample; a real counter would write one key per event ID and count them.
    const current = await count(api.storage, event.name);
    await api.storage.put(countKey(event.name), String(current + 1));
  },

  async onScheduled({ run, api }) {
    // One read per subscribed event: the manifest says which counts can exist.
    const counts: Record<string, number> = {};
    for (const { name } of manifest.events) counts[name] = await count(api.storage, name);
    await api.storage.put(summaryKey(run.scheduledTime), JSON.stringify(counts));
  },
});
