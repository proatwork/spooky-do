/**
 * The theme switch in the sidebar's bottom row (feature 016 FR-006, research R7): Light, Dark and
 * Auto as icons. It saves exactly as the account page's choice does, and a failed save shows
 * its message here. Hidden while a new password is required: the server refuses PATCH /me then.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { dismissAppearanceError, setAppearance, useAppearance } from "../../lib/appearance";
import { meQuery } from "../../lib/me";
import { themeOptions, useThemeLabel } from "../profile/AppearanceSection";
import { SegmentedControl } from "../ui/segmented-control";

export function ThemeSwitch() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: me } = useQuery(meQuery);
  const { appearance } = useAppearance();
  const themeLabel = useThemeLabel();
  if (!me || me.user.mustChangePassword) return null;
  return (
    <SegmentedControl
      compact
      label={t("appearance.themeLabel")}
      value={appearance.theme}
      onValueChange={(theme) => setAppearance({ theme }, { queryClient, source: "sidebar" })}
      options={themeOptions(themeLabel).map(({ value, label, icon }) => ({
        value,
        label,
        visual: icon,
      }))}
    />
  );
}

/** Shown above the bottom row when the switch's save failed (feature 002 Communication). */
export function ThemeSwitchError() {
  const { t } = useTranslation();
  const { failed } = useAppearance();
  if (failed !== "sidebar") return null;
  return (
    <div
      role="alert"
      className="mb-2 flex flex-col items-start gap-1 rounded-md border border-danger px-3 py-2 text-sm text-danger"
    >
      <p>{t("appearance.saveFailed")}</p>
      <button
        type="button"
        className="-mx-2 min-h-7 shrink-0 rounded-md px-2 text-sm font-medium text-ink hover:bg-hover"
        onClick={() => dismissAppearanceError("sidebar")}
      >
        {t("common.dismiss")}
      </button>
    </div>
  );
}
