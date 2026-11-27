/**
 * The account menu at the bottom of the sidebar (feature 002 FR-005): Profile, the theme switch
 * and Sign out. Picking a theme here behaves exactly as on the profile (FR-018).
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { authApi } from "../../lib/api";
import { setAppearance, useAppearance } from "../../lib/appearance";
import { meQuery } from "../../lib/me";
import { themeOptions, useThemeLabel } from "../profile/AppearanceSection";
import { UserAvatar } from "../UserAvatar";
import { Menu, MenuItem, MenuRadioGroup, MenuSeparator } from "../ui/menu";

export const SIGN_IN_PATH = "/sign-in";
const AVATAR_SIZE_PX = 28;

export function AccountMenu() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: me } = useQuery(meQuery);
  const { appearance } = useAppearance();
  const themeLabel = useThemeLabel();
  if (!me) return null;

  async function signOut() {
    // Clear the cache even if the request failed: the route guard then asks the server afresh,
    // so a session that is still valid shows up rather than a stale one. The remembered
    // appearance stays (clarification 2026-11-27).
    await authApi.signOut().catch(() => undefined);
    queryClient.clear();
    await navigate({ to: SIGN_IN_PATH });
  }

  return (
    <Menu
      label={t("userMenu.label")}
      side="top"
      triggerClassName="w-full px-2"
      trigger={
        <>
          <UserAvatar name={me.user.name} image={me.user.image} size={AVATAR_SIZE_PX} />
          <span className="min-w-0 flex-1 truncate text-left" title={me.user.name}>
            {me.user.name}
          </span>
        </>
      }
    >
      <MenuItem onClick={() => navigate({ to: "/profile" })}>{t("common.profile")}</MenuItem>
      <MenuSeparator />
      {/* While a new password is required, the server refuses everything else, PATCH /me included. */}
      {me.user.mustChangePassword ? null : (
        <>
          <MenuRadioGroup
            label={t("appearance.themeLabel")}
            value={appearance.theme}
            onValueChange={(theme) => setAppearance({ theme }, { queryClient, source: "menu" })}
            options={themeOptions(themeLabel)}
          />
          <MenuSeparator />
        </>
      )}
      <MenuItem onClick={signOut}>{t("common.signOut")}</MenuItem>
    </Menu>
  );
}
