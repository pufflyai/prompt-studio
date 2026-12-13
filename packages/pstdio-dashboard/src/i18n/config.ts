import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";
import { configureWorkbenchLocalization } from "@/workbench/public/localization";
import { type DashboardLocalePreference, normalizeDashboardLocalePreference, SUPPORTED_I18N_CODES } from "./languages";
import resources from "./resources";

const localeStorageKey = "pstdio.locale";
type LocaleStorage = Pick<Storage, "getItem" | "setItem">;

const browserLocaleStorage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

let localeStorage: LocaleStorage | undefined = browserLocaleStorage();
const readLocalePreference = (storage: LocaleStorage | undefined): DashboardLocalePreference | undefined => {
  try {
    return normalizeDashboardLocalePreference(storage?.getItem(localeStorageKey));
  } catch {
    return undefined;
  }
};

let localePreference = readLocalePreference(localeStorage) ?? "system";
export const getDashboardLocalePreference = () => localePreference;

const applyLocale = async (choice: DashboardLocalePreference) => {
  localePreference = choice;
  await i18n.changeLanguage(choice === "system" ? undefined : choice);
};

export const restoreDashboardLocalePreference = (storage: LocaleStorage | undefined = browserLocaleStorage()) => {
  const saved = readLocalePreference(storage);
  localeStorage = storage;
  return applyLocale(saved ?? "system");
};

export const setDashboardLocalePreference = async (input: unknown) => {
  const choice = normalizeDashboardLocalePreference(input);
  if (!choice) throw new Error("Unsupported dashboard locale");
  try {
    localeStorage?.setItem(localeStorageKey, choice);
  } catch {
    // The selection still applies to this dashboard when storage is disabled.
  }
  await applyLocale(choice);
};

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    lng: localePreference === "system" ? undefined : localePreference,
    fallbackLng: "en",
    defaultNS: "common",
    fallbackNS: "common",
    debug: import.meta.env?.DEV ?? false,
    supportedLngs: [...SUPPORTED_I18N_CODES, "zh"],
    load: "all",
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
    detection: {
      order: ["navigator"],
      caches: [],
      convertDetectedLanguage: (locale: string) => normalizeDashboardLocalePreference(locale) ?? locale,
    },
  });

configureWorkbenchLocalization(i18n);

if (typeof window !== "undefined") {
  const updateDocumentLanguage = () => {
    document.documentElement.lang = i18n.resolvedLanguage ?? "en";
  };
  i18n.on("languageChanged", updateDocumentLanguage);
  updateDocumentLanguage();
  window.addEventListener("storage", (event) => {
    if (event.key === localeStorageKey) void restoreDashboardLocalePreference(localeStorage);
  });
}

export default i18n;
