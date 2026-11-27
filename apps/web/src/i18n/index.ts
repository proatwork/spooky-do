/** Web translation catalog (constitution XIII, FR-025). English is the first language. */
import { DEFAULT_APP_NAME } from "@ppm/shared";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en.json";

export const defaultNS = "translation";
export const resources = { en: { translation: en } } as const;

/** Set by the Worker on every page it serves; the default only when something else served it. */
const appName = document.documentElement.dataset.appName || DEFAULT_APP_NAME;
if (!document.title) document.title = appName;

await i18next.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  resources,
  // The product name is one value everywhere (feature 002 FR-008a): the Worker writes the
  // deployment's APP_NAME into <html data-app-name> (apps/server/src/http/page.ts).
  interpolation: {
    escapeValue: false,
    defaultVariables: { appName },
  },
  initAsync: false,
});

export { i18next };
