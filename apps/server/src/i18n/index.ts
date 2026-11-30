/**
 * Server-side translation catalog (constitution XIII, FR-025). API error `message` strings come
 * from here, so i18next-cli's extraction finds them like the web app's strings.
 */
import type { ErrorCode, Translate } from "@ppm/shared";
import i18next from "i18next";
import web from "../../../web/src/i18n/en.json";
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

export function errorMessage(
  code: ErrorCode,
  params: Record<string, unknown> = {},
  key = `errors.${code}`,
): string {
  return t(key, params);
}

/**
 * Feature 007 research R8: digests read in the inbox's words, so they are rendered with the web
 * catalogue (the 004–006 sentence keys), plus this catalogue's `email.*` keys.
 */
const digestI18n = i18next.createInstance();
await digestI18n.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: { ...web, email: en.email } } },
  interpolation: { escapeValue: false },
  initAsync: false,
});

/** Translate for digests: web sentence keys and `email.digest.*`. */
export const digestT: Translate = (key, options) => digestI18n.t(key, options ?? {}) as string;
export const DIGEST_LANGUAGE = "en";
