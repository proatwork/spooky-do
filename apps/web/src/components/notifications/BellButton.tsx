/**
 * The sidebar bell (feature 006 FR-020, contracts/ui-contract.md "Sidebar"): the unread count
 * across workspaces, kept current by the live channel. The count is in the accessible name, not
 * announced on change.
 */
import { BELL_MAX_COUNT } from "@ppm/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { unreadCountQuery } from "../../lib/notifications";
import { BellIcon } from "../icons";
import { buttonClass } from "../ui/button";

export function BellButton() {
  const { t } = useTranslation();
  const { data: unread = 0 } = useQuery(unreadCountQuery);
  const label = unread > 0 ? t("notifications.bellUnread", { unread }) : t("notifications.bell");
  return (
    <Link
      to="/inbox"
      aria-label={label}
      title={label}
      className={buttonClass(
        "ghost",
        "md",
        "relative shrink-0 px-2 aria-[current=page]:bg-accent-soft",
      )}
    >
      <BellIcon />
      {unread > 0 ? (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-accent px-1 text-center text-[10px] leading-4 font-semibold text-accent-ink"
        >
          {unread > BELL_MAX_COUNT ? `${BELL_MAX_COUNT}+` : unread}
        </span>
      ) : null}
    </Link>
  );
}
