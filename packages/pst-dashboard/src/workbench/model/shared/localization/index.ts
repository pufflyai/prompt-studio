import { type BackendModule, createInstance, type i18n, type TOptions } from "i18next";
import en from "./locales/en.json";

export { en as englishWorkbenchMessages };

const catalogs = {
  es: () => import("./locales/es.json").then((catalog) => catalog.default),
  fr: () => import("./locales/fr.json").then((catalog) => catalog.default),
  ja: () => import("./locales/ja.json").then((catalog) => catalog.default),
  ko: () => import("./locales/ko.json").then((catalog) => catalog.default),
  sv: () => import("./locales/sv.json").then((catalog) => catalog.default),
  "zh-Hans": () => import("./locales/zh-Hans.json").then((catalog) => catalog.default),
  "zh-Hant": () => import("./locales/zh-Hant.json").then((catalog) => catalog.default),
};

export const loadWorkbenchMessages = (language: string) => {
  if (language === "en") return en;
  if (!Object.hasOwn(catalogs, language)) return;
  return catalogs[language as keyof typeof catalogs]();
};

const standaloneLocalization = createInstance();
void standaloneLocalization
  .use({
    type: "backend",
    callbackApi: false,
    init() {},
    read: (language: string, ns: string) => (ns === "workbench" ? loadWorkbenchMessages(language) : undefined),
  } satisfies BackendModule)
  .init({
    resources: { en: { workbench: en } },
    partialBundledLanguages: true,
    ns: ["workbench"],
    lng: "en",
    fallbackLng: "en",
    defaultNS: "workbench",
    initAsync: false,
    interpolation: { escapeValue: false },
  });

let hostLocalization: i18n | undefined;
export const configureWorkbenchLocalization = (localization: i18n) => {
  hostLocalization = localization;
};
export const getWorkbenchLocalization = () =>
  hostLocalization?.isInitialized ? hostLocalization : standaloneLocalization;

export const workbenchText = (key: string, options?: TOptions) =>
  getWorkbenchLocalization().t(key, { ...options, ns: "workbench" });

const commandGroups = new Map([
  ["Appearance", "appearance"],
  ["Commands", "commands"],
  ["Extensions", "extensions"],
  ["Layout", "layout"],
  ["Navigation", "navigation"],
  ["Panels and tabs", "panelsAndTabs"],
  ["Resources", "resources"],
  ["System activity", "systemActivity"],
  ["Terminal", "terminal"],
  ["Workbench", "workbench"],
]);

export const workbenchCommandGroup = (group: string) => {
  const key = commandGroups.get(group);
  return key ? workbenchText(key) : group;
};

export const workbenchNavigationName = (name: string) =>
  getWorkbenchLocalization().resolvedLanguage === "en" ? name.toLowerCase() : name;
