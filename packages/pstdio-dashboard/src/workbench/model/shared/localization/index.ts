import { createInstance, type i18n, type TOptions } from "i18next";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";
import ja from "./locales/ja.json";
import ko from "./locales/ko.json";
import sv from "./locales/sv.json";
import zhHans from "./locales/zh-Hans.json";
import zhHant from "./locales/zh-Hant.json";

export const workbenchMessages = {
  en,
  es,
  fr,
  ja,
  ko,
  sv,
  "zh-Hans": zhHans,
  "zh-Hant": zhHant,
};

const standaloneLocalization = createInstance();
void standaloneLocalization.init({
  resources: Object.fromEntries(Object.entries(workbenchMessages).map(([code, workbench]) => [code, { workbench }])),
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
