/**
 * The Queue consumer's work (feature 006 research R1, R8): drain the outbox page by page, then
 * tell each affected person's open screens. Pushes are best-effort and never fail the drain.
 */
import { pushToUser } from "../live/push";
import { pluginFanOut } from "../plugins/fan-out";
import { wakeOutbox, wakePlugins } from "../ports/jobs";
import { unreadCounts } from "../repositories/notifications";
import { drainPage } from "../repositories/outbox";

/** Pages per drain before handing the rest to a fresh wake-up, to stay well inside limits. */
export const MAX_DRAIN_PAGES = 20;

export async function drainOutbox(
  env: Env,
  opts: { maxPages?: number; pageSize?: number } = {},
): Promise<{ claimed: number }> {
  const maxPages = opts.maxPages ?? MAX_DRAIN_PAGES;
  const fanOut = pluginFanOut();
  let claimed = 0;
  let pluginDeliveries = 0;
  try {
    for (let page = 0; page < maxPages; page++) {
      const result = await drainPage(env.DB, opts.pageSize, fanOut);
      claimed += result.claimed;
      pluginDeliveries += result.pluginDeliveries;
      await push(env, result.recipients, result.myTasks);
      if (!result.more) return { claimed };
    }
    await wakeOutbox(env.EVENTS);
    return { claimed };
  } finally {
    // Feature 011 research R7: the deliveries are rows; this only wakes their worker.
    if (pluginDeliveries > 0) await wakePlugins(env.PLUGIN_QUEUE);
  }
}

async function push(
  env: Env,
  recipients: readonly string[],
  myTasks: readonly { userId: string; workspaceId: string }[],
): Promise<void> {
  try {
    const counts = await unreadCounts(env.DB, recipients);
    await Promise.all([
      ...[...counts].map(([userId, unreadCount]) =>
        pushToUser(env, userId, { type: "NOTIFICATIONS_CHANGED", unreadCount }),
      ),
      ...myTasks.map(({ userId, workspaceId }) =>
        pushToUser(env, userId, { type: "MY_TASKS_CHANGED", workspaceId }),
      ),
    ]);
  } catch (error) {
    console.error("notification push failed", String(error));
  }
}
