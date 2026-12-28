import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { initReactI18next } from "react-i18next";
import { configureWorkbenchLocalization } from "@/workbench/public/localization";
import {
  DASHBOARD_LOCALES,
  type DashboardLocalePreference,
  normalizeDashboardLocalePreference,
  SUPPORTED_I18N_CODES,
} from "./languages";
import { dashboardBackend, englishResources, readDashboardResource } from "./resources";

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

const detector = new LanguageDetector();
const systemLanguage = () => {
  for (const candidate of [detector.detect()].flat()) {
    const language = normalizeDashboardLocalePreference(candidate);
    if (language && language !== "system") return language;
  }
  return "en";
};

const namespaces = Object.keys(englishResources);
let revision = 0;
const applyLocale = async (choice: DashboardLocalePreference, persist: boolean, startup?: AbortSignal) => {
  const current = ++revision;
  const language = choice === "system" ? systemLanguage() : choice;
  const missing = namespaces.filter((ns) => !i18n.hasResourceBundle(language, ns));

  // Stage all missing resources outside i18next. A failed, superseded or cancelled
  // request must not publish a partial language or overwrite the previous choice.
  if (missing.length) {
    const resources = await Promise.all(
      missing.map((ns) => readDashboardResource(language, ns, Boolean(startup))),
    ).catch(() => undefined);
    if (startup?.aborted || current !== revision) return;
    if (!resources || resources.some((resource) => !resource)) {
      throw new Error(`${DASHBOARD_LOCALES[language]} — ${i18n.t("saveFailed", { ns: "workbench" })}`);
    }
    for (const [index, ns] of missing.entries()) i18n.addResourceBundle(language, ns, resources[index]!);
  }
  localePreference = choice;
  if (persist) {
    try {
      localeStorage?.setItem(localeStorageKey, choice);
    } catch {
      // The selection still applies to this dashboard when storage is disabled.
    }
  }
  await i18n.changeLanguage(language);
};

export const restoreDashboardLocalePreference = async (
  storage: LocaleStorage | undefined = browserLocaleStorage(),
  signal?: AbortSignal,
) => {
  if (signal?.aborted) return;
  const saved = readLocalePreference(storage);
  localeStorage = storage;
  try {
    await applyLocale(saved ?? "system", false, signal);
  } catch (error) {
    // Packaged English remains available if a browser loses contact with the asset server.
    // Leave the saved choice intact for the next restore.
    console.warn(error);
  }
};

// Built-in modules capture labels as they register. Commit the selected language
// before registration or keep the English fallback until a new explicit change.
export const restoreInitialDashboardLocale = (storage: LocaleStorage | undefined, signal: AbortSignal) =>
  restoreDashboardLocalePreference(storage, signal);

export const setDashboardLocalePreference = async (input: unknown) => {
  const choice = normalizeDashboardLocalePreference(input);
  if (!choice) throw new Error("Unsupported dashboard locale");
  await applyLocale(choice, true);
};

i18n
  .use(detector)
  .use(dashboardBackend)
  .use(initReactI18next)
  .init({
    resources: { en: { ...englishResources } },
    ns: [...namespaces],
    partialBundledLanguages: true,
    // Wait for desktop storage before deciding which other language to request.
    lng: "en",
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
