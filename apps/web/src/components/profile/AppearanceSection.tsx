/**
 * The profile's first section (feature 002 FR-016–FR-018, FR-022): Light, Dark or Auto, and the
 * 8 accent presets. A choice applies at once and is saved to the account; there's no Save button.
 */
import { ACCENTS, type Accent, THEMES, type Theme } from "@ppm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { dismissAppearanceError, setAppearance, useAppearance } from "../../lib/appearance";
import { MonitorIcon, MoonIcon, SunIcon } from "../icons";
import { ErrorText } from "../ui/field";
import { RadioCards } from "../ui/radio-cards";
import { SegmentedControl } from "../ui/segmented-control";
import { SettingsSection } from "../ui/settings-section";

const THEME_ICONS: Record<Theme, React.ReactNode> = {
  light: <SunIcon />,
  dark: <MoonIcon />,
  auto: <MonitorIcon />,
};

/** The theme choices' labels, shared with the account menu (spec Communication). */
export function useThemeLabel(): (theme: Theme) => string {
  const { t } = useTranslation();
  const labels: Record<Theme, () => string> = {
    light: () => t("appearance.light"),
    dark: () => t("appearance.dark"),
    auto: () => t("appearance.auto"),
  };
  return (theme) => labels[theme]();
}

export function themeOptions(label: (theme: Theme) => string) {
  return THEMES.map((theme) => ({ value: theme, label: label(theme), icon: THEME_ICONS[theme] }));
}

export function AppearanceSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { appearance, failed } = useAppearance();
  const themeLabel = useThemeLabel();
  // The error is about this visit; leaving the profile clears it.
  useEffect(() => () => dismissAppearanceError("profile"), []);
  const accentLabel: Record<Accent, string> = {
    blue: t("appearance.accents.blue"),
    indigo: t("appearance.accents.indigo"),
    violet: t("appearance.accents.violet"),
    rose: t("appearance.accents.rose"),
    orange: t("appearance.accents.orange"),
    green: t("appearance.accents.green"),
    teal: t("appearance.accents.teal"),
    graphite: t("appearance.accents.graphite"),
  };

  return (
    <SettingsSection title={t("appearance.title")} description={t("appearance.intro")}>
      <SegmentedControl
        label={t("appearance.themeLabel")}
        value={appearance.theme}
        onValueChange={(theme) => setAppearance({ theme }, { queryClient, source: "profile" })}
        options={themeOptions(themeLabel).map(({ value, label, icon }) => ({
          value,
          label,
          visual: icon,
        }))}
      />
      <RadioCards
        label={t("appearance.accentLabel")}
        value={appearance.accent}
        onValueChange={(accent) => setAppearance({ accent }, { queryClient, source: "profile" })}
        options={ACCENTS.map((accent) => ({
          value: accent,
          label: accentLabel[accent],
          // The swatch shows its own preset in the current theme (styles.css).
          visual: (
            <span
              data-accent={accent}
              className="block size-4 rounded-full border border-line-strong bg-accent"
            />
          ),
        }))}
      />
      {failed === "profile" ? <ErrorText>{t("appearance.saveFailed")}</ErrorText> : null}
    </SettingsSection>
  );
}
