/**
 * Publishes a project change to its hub after the D1 batch has committed (feature 003 research
 * R9). Best-effort and off the response path: a missed message is caught up by the refetch every
 * client does after reconnecting.
 */
import type { ProjectLiveMessage } from "@ppm/shared";
import type { Context } from "hono";
import type { AppEnv } from "../http/context";
import { clock } from "../ports/clock";

type Payload = ProjectLiveMessage extends infer M
  ? M extends ProjectLiveMessage
    ? Omit<M, "at">
    : never
  : never;

export function publishToProject(c: Context<AppEnv>, message: Payload): void {
  const run = async () => {
    try {
      await c.env.PROJECT_HUB.getByName(message.projectId).publish(
        { ...message, at: clock().now() } as ProjectLiveMessage,
        { excludeSessionId: c.var.principal.sessionId },
      );
    } catch (error) {
      console.error("project live publish failed", String(error));
    }
  };
  c.executionCtx.waitUntil(run());
}

/**
 * The same from a queue job (feature 009 research R9): there's no request, so no session to
 * leave out. Best-effort, as above.
 */
export async function publishFromJob(env: Env, message: Payload): Promise<void> {
  try {
    await env.PROJECT_HUB.getByName(message.projectId).publish(
      {
        ...message,
        at: clock().now(),
      } as ProjectLiveMessage,
      { excludeSessionId: "" },
    );
  } catch (error) {
    console.error("project live publish failed", String(error));
  }
}
