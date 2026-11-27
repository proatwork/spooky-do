/** The signed-in person's menu (spec User Story 2): profile, administration and sign-out. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { authApi } from "../lib/api";
import { meQuery } from "../lib/me";
import { UserAvatar } from "./UserAvatar";
import { Menu, MenuItem, MenuSeparator } from "./ui/menu";

export const SIGN_IN_PATH = "/sign-in";
const AVATAR_SIZE_PX = 28;

export function UserMenu() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: me } = useQuery(meQuery);
  if (!me) return null;

  async function signOut() {
    // Clear the cache even if the request failed: the route guard then asks the server afresh,
    // so a session that is still valid shows up rather than a stale one.
    await authApi.signOut().catch(() => undefined);
    queryClient.clear();
    await navigate({ to: SIGN_IN_PATH });
  }

  return (
    <Menu
      label={t("userMenu.label")}
      align="end"
      trigger={
        <>
          <UserAvatar name={me.user.name} image={me.user.image} size={AVATAR_SIZE_PX} />
          <span>{me.user.name}</span>
        </>
      }
    >
      <MenuItem onClick={() => navigate({ to: "/profile" })}>{t("common.profile")}</MenuItem>
      {me.user.isDeploymentAdmin ? (
        <MenuItem onClick={() => navigate({ to: "/admin/workspaces" })}>
          {t("userMenu.admin")}
        </MenuItem>
      ) : null}
      <MenuSeparator />
      <MenuItem onClick={signOut}>{t("common.signOut")}</MenuItem>
    </Menu>
  );
}
