/**
 * A task's assignees as Kaneo shows them (feature 005 contracts/ui-contract.md "Board"): one
 * avatar, a stack for several, or a "?" placeholder named "Unassigned" when nobody is.
 */
import { useTranslation } from "react-i18next";
import type { Task } from "../../lib/tasks";
import { UserAvatar } from "../UserAvatar";

const AVATAR_PX = 20;
const MAX_AVATARS = 3;

export function Assignees({ assignees }: { assignees: Task["assignees"] }) {
  const { t } = useTranslation();
  if (assignees.length === 0) {
    return (
      <span
        role="img"
        aria-label={t("tasks.unassigned")}
        title={t("tasks.unassigned")}
        style={{ width: AVATAR_PX, height: AVATAR_PX }}
        className="inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-xs text-muted"
      >
        <span aria-hidden="true">?</span>
      </span>
    );
  }
  const shown = assignees.slice(0, MAX_AVATARS);
  return (
    <span className="flex shrink-0 items-center -space-x-1.5">
      {shown.map((a) => (
        <span key={a.userId} title={a.name} className="rounded-full ring-2 ring-surface-raised">
          <UserAvatar name={a.name} image={a.image} size={AVATAR_PX} />
          <span className="sr-only">{a.name}</span>
        </span>
      ))}
      {assignees.length > MAX_AVATARS ? (
        <span className="pl-2.5 text-xs text-muted">+{assignees.length - MAX_AVATARS}</span>
      ) : null}
    </span>
  );
}
