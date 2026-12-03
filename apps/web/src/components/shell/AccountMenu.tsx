/**
 * The account menu (feature 002 FR-005, feature 016 FR-018): the avatar at the top of the sidebar.
 * It names the person and their email, then "Account settings" and "Sign out". The theme moved to
 * the sidebar's bottom row, and the deployment's pages to Settings.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { authApi } from "../../lib/api";
import { meQuery } from "../../lib/me";
import { UserAvatar } from "../UserAvatar";
import { Menu, MenuGroup, MenuItem, MenuSeparator } from "../ui/menu";

export const SIGN_IN_PATH = "/sign-in";
const AVATAR_SIZE_PX = 28;

export function AccountMenu() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: me } = useQuery(meQuery);
  if (!me) return null;

  async function signOut() {
    // Clear the cache even if the request failed: the route guard then asks the server afresh,
    // so a session that is still valid shows up rather than a stale one. The remembered
    // appearance stays (feature 002 clarification 2026-11-27).
    await authApi.signOut().catch(() => undefined);
    queryClient.clear();
    await navigate({ to: SIGN_IN_PATH });
  }

  return (
    <Menu
      label={t("userMenu.label")}
      align="end"
      triggerClassName="shrink-0 px-1"
      // Its name is the initials it shows (if no photo), then "Account menu" (WCAG 2.5.3).
      trigger={
        <UserAvatar
          name={me.user.name}
          image={me.user.image}
          size={AVATAR_SIZE_PX}
          decorative={false}
        />
      }
    >
      <MenuGroup
        label={
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-semibold text-ink">{me.user.name}</span>
            <span className="truncate font-normal">{me.user.email}</span>
          </span>
        }
      >
        <MenuItem onClick={() => navigate({ to: "/settings/account" })}>
          {t("settings.accountSettings")}
        </MenuItem>
      </MenuGroup>
      <MenuSeparator />
      <MenuItem onClick={signOut}>{t("common.signOut")}</MenuItem>
    </Menu>
  );
}
