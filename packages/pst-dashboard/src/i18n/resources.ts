import type { BackendModule, ResourceLanguage } from "i18next";
import { englishWorkbenchMessages, loadWorkbenchMessages } from "@/workbench/public/localization";
import type { DashboardLocale } from "./languages";
import common from "./locales/en/common.json";
import projects from "./locales/en/projects.json";
import settings from "./locales/en/settings.json";

export const englishResources = { common, projects, settings, workbench: englishWorkbenchMessages };

export const dashboardCatalogs = {
  es: () => import("./locales/es"),
  fr: () => import("./locales/fr"),
  ja: () => import("./locales/ja"),
  ko: () => import("./locales/ko"),
  sv: () => import("./locales/sv"),
  "zh-Hans": () => import("./locales/zh-Hans"),
  "zh-Hant": () => import("./locales/zh-Hant"),
} satisfies Record<Exclude<DashboardLocale, "en">, () => Promise<ResourceLanguage>>;

// Host catalogs are packaged assets. The extension host supplies its own namespaces
// (including generic zh), so an absent host translation must never create one.
const readCatalog = (language: string, namespace: string) => {
  if (namespace === "workbench") return loadWorkbenchMessages(language);
  if (namespace !== "common" && namespace !== "projects" && namespace !== "settings") return;
  if (language === "en") return englishResources[namespace];
  if (!Object.hasOwn(dashboardCatalogs, language)) return;
  return dashboardCatalogs[language as keyof typeof dashboardCatalogs]().then((catalog) => catalog[namespace]);
};

// import() cannot be cancelled. Bound the reader itself so a stalled asset never
// holds an i18next backend slot or a serialized preference write indefinitely.
const interactiveWaitMs = 2_000;
const initialWaitMs = 250;
export const readDashboardResource = (language: string, namespace: string, initial = false) => {
  const resource = readCatalog(language, namespace);
  if (!(resource instanceof Promise)) return resource;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Language catalog timed out")),
      initial ? initialWaitMs : interactiveWaitMs,
    );
  });
  return Promise.race([resource, deadline]).finally(() => clearTimeout(timer));
};

export const dashboardBackend = {
  type: "backend",
  callbackApi: false,
  init() {},
  read: (language: string, namespace: string) => readDashboardResource(language, namespace),
} satisfies BackendModule;
