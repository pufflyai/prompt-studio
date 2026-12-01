import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";
import { type DashboardLocalePreference, normalizeDashboardLocalePreference, SUPPORTED_I18N_CODES } from "./languages";
import resources from "./resources";

const localeStorageKey = "pstdio.locale";
let localePreference: DashboardLocalePreference = "system";
try {
  const saved = globalThis.localStorage?.getItem(localeStorageKey);
  localePreference = normalizeDashboardLocalePreference(saved) ?? "system";
} catch {
  // Locale selection remains available for the lifetime of the dashboard when storage is disabled.
}

export const getDashboardLocalePreference = () => localePreference;

export const setDashboardLocalePreference = async (input: unknown) => {
  const value = normalizeDashboardLocalePreference(input);
  if (!value) throw new Error("Unsupported dashboard locale");
  localePreference = value;
  try {
    globalThis.localStorage?.setItem(localeStorageKey, value);
  } catch {
    // Use the choice for the current dashboard.
  }
  await i18n.changeLanguage(value === "system" ? undefined : value);
};

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    lng: localePreference === "system" ? undefined : localePreference,
    fallbackLng: {
      "zh-TW": ["zh-Hant"],
      "zh-HK": ["zh-Hant"],
      "zh-MO": ["zh-Hant"],
      zh: ["zh-Hans"],
      default: ["en"],
    },
    defaultNS: "common",
    fallbackNS: "common",
    debug: import.meta.env?.DEV ?? false,
    supportedLngs: [...SUPPORTED_I18N_CODES, "zh", "zh-TW", "zh-HK", "zh-MO"],
    nonExplicitSupportedLngs: true,
    load: "all",
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
    detection: {
      order: ["navigator", "htmlTag"],
      caches: [],
    },
  });

export default i18n;
