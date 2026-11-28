/**
 * Follow or unfollow a task (feature 006 FR-002, contracts/ui-contract.md "Task drawer and full
 * page"). Every role that can see the task may use it, archived tasks included. Optimistic; the
 * outcome is said next to the button, as other inline saves in the task surface do.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "../../lib/api";
import { type TaskDetail, taskKeys } from "../../lib/tasks";
import { BellIcon, BellOffIcon } from "../icons";
import { buttonClass } from "../ui/button";

export function FollowButton({
  workspaceId,
  taskRef,
  following,
  disabled = false,
}: {
  workspaceId: string;
  taskRef: string;
  following: boolean;
  /** While the task shown is a placeholder, whether the person follows it isn't known yet. */
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<{ kind: "status" | "alert"; text: string } | null>(null);

  async function toggle() {
    const next = !following;
    const key = taskKeys.one(workspaceId, taskRef);
    const before = queryClient.getQueryData<TaskDetail>(key);
    queryClient.setQueryData<TaskDetail>(key, (old) => (old ? { ...old, following: next } : old));
    setMessage(null);
    try {
      const route = api.api.workspaces[":id"].tasks[":ref"].follow;
      const param = { param: { id: workspaceId, ref: taskRef } };
      await unwrap(next ? route.$put(param) : route.$delete(param));
      if (!next) setMessage({ kind: "status", text: t("follow.unfollowed") });
    } catch {
      queryClient.setQueryData(key, before);
      setMessage({ kind: "alert", text: t("notifications.saveFailed") });
    }
  }

  const Icon = following ? BellIcon : BellOffIcon;
  return (
    <span className="flex items-center gap-2">
      {message ? (
        <span
          role={message.kind}
          className={`max-w-56 text-xs ${message.kind === "alert" ? "text-danger" : "text-muted"}`}
        >
          {message.text}
        </span>
      ) : null}
      <button
        type="button"
        aria-pressed={following}
        title={t("follow.hint")}
        disabled={disabled}
        onClick={() => void toggle()}
        className={buttonClass("ghost", "md", "gap-1.5 px-2")}
      >
        <Icon />
        <span>{following ? t("follow.following") : t("follow.follow")}</span>
      </button>
    </span>
  );
}
