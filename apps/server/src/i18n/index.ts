/**
 * Server-side translation catalog (constitution XIII, FR-025). API error `message` strings come
 * from here, so i18next-cli's extraction finds them like the web app's strings.
 */
import type { ErrorCode } from "@ppm/shared";
import i18next from "i18next";
import en from "./en.json";

const i18n = i18next.createInstance();
await i18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
  initAsync: false,
});

export const t = i18n.t.bind(i18n);

export function errorMessage(code: ErrorCode, params: Record<string, unknown> = {}): string {
  return t(`errors.${code}`, params);
}
