/**
 * Preset colours for labels and columns (feature 009 research R2): neutral uses the surface
 * tokens, every other preset is one of 002's tested accents, applied with `data-accent` so its
 * `--accent` and `--accent-soft` hold inside the element in both themes. Colour is never the only
 * signal: a name or icon always goes with it.
 */
import type { ColorPreset } from "@ppm/shared";
import { useTranslation } from "react-i18next";

/** The `data-accent` value for a preset; none for neutral, which keeps the page's own tokens. */
export function presetAccent(color: ColorPreset): ColorPreset | undefined {
  return color === "neutral" ? undefined : color;
}

/** A round sample of a preset, for colour menus; labelled by the menu item beside it. */
export function Swatch({ color }: { color: ColorPreset }) {
  return (
    <span
      data-accent={presetAccent(color)}
      aria-hidden="true"
      className={`inline-block size-3 shrink-0 rounded-full border border-line ${
        color === "neutral" ? "bg-surface-raised" : "bg-accent"
      }`}
    />
  );
}

/** The translated name of a preset ("Blue", "Neutral"), for menus and screen readers. */
export function usePresetName() {
  const { t } = useTranslation();
  return (color: ColorPreset) => t(`colors.${color}`);
}
