/**
 * Which plugins hear which recorded changes (feature 011 research R7): each change raises its
 * catalog events, and each event goes to the plugins whose manifests subscribe to its name and
 * version. Installations are joined in SQL by the drain.
 */
import {
  deriveEvents,
  PLUGIN_EVENT_MAX_BYTES,
  type RecordedChange,
  type StatusCategory,
  toPluginEvent,
} from "@ppm/shared";
import type { DeliveryCandidate } from "../repositories/plugin-deliveries";
import { PLUGIN_REGISTRY, type RegisteredPlugin } from "./registry";

/** `{name}@{version}` → the plugin IDs subscribed to it. */
export function subscriptions(registry: readonly RegisteredPlugin[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { manifest } of registry) {
    for (const e of manifest.events) {
      const key = `${e.name}@${e.version}`;
      out.set(key, [...(out.get(key) ?? []), manifest.id]);
    }
  }
  return out;
}

const encoder = new TextEncoder();

/** The drain's fan-out, or undefined when no plugin subscribes to anything (no extra query). */
export function pluginFanOut(registry: readonly RegisteredPlugin[] = PLUGIN_REGISTRY) {
  const subscribed = subscriptions(registry);
  if (subscribed.size === 0) return undefined;
  return (
    changes: readonly RecordedChange[],
    categoryOf: (columnId: string) => StatusCategory | null,
  ): DeliveryCandidate[] => {
    const out: DeliveryCandidate[] = [];
    for (const change of changes) {
      for (const derived of deriveEvents(change, categoryOf)) {
        const plugins = subscribed.get(`${derived.name}@${derived.version}`);
        if (!plugins) continue;
        const payload = JSON.stringify(toPluginEvent(change, derived));
        // FR-007: events carry IDs and changed fields only, so this never trips in practice.
        if (encoder.encode(payload).length > PLUGIN_EVENT_MAX_BYTES) {
          console.error("plugin event too large, dropped", derived.name);
          continue;
        }
        for (const pluginId of plugins) {
          out.push({
            changeEventId: change.id,
            workspaceId: change.workspaceId,
            pluginId,
            event: derived.name,
            version: derived.version,
            key: derived.key,
            subjectId: change.subjectId,
            sequence: change.sequence,
            payload,
          });
        }
      }
    }
    return out;
  };
}
