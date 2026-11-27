/** Web translation catalog (constitution XIII, FR-025). English is the first language. */
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en.json";

export const defaultNS = "translation";
export const resources = { en: { translation: en } } as const;

await i18next.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  resources,
  interpolation: { escapeValue: false },
  initAsync: false,
});

export { i18next };
