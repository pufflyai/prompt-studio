import type { Resource, ResourceKey } from "i18next";
import enCommon from "./locales/en/common.json";
import enProjects from "./locales/en/projects.json";
import enSettings from "./locales/en/settings.json";
import enWorkbench from "./locales/en/workbench.json";
import esCommon from "./locales/es/common.json";
import esProjects from "./locales/es/projects.json";
import esSettings from "./locales/es/settings.json";
import esWorkbench from "./locales/es/workbench.json";
import frCommon from "./locales/fr/common.json";
import frProjects from "./locales/fr/projects.json";
import frSettings from "./locales/fr/settings.json";
import frWorkbench from "./locales/fr/workbench.json";
import jaCommon from "./locales/ja/common.json";
import jaProjects from "./locales/ja/projects.json";
import jaSettings from "./locales/ja/settings.json";
import jaWorkbench from "./locales/ja/workbench.json";
import koCommon from "./locales/ko/common.json";
import koProjects from "./locales/ko/projects.json";
import koSettings from "./locales/ko/settings.json";
import koWorkbench from "./locales/ko/workbench.json";
import svCommon from "./locales/sv/common.json";
import svProjects from "./locales/sv/projects.json";
import svSettings from "./locales/sv/settings.json";
import svWorkbench from "./locales/sv/workbench.json";
import zhHansCommon from "./locales/zh-Hans/common.json";
import zhHansProjects from "./locales/zh-Hans/projects.json";
import zhHansSettings from "./locales/zh-Hans/settings.json";
import zhHansWorkbench from "./locales/zh-Hans/workbench.json";
import zhHantCommon from "./locales/zh-Hant/common.json";
import zhHantProjects from "./locales/zh-Hant/projects.json";
import zhHantSettings from "./locales/zh-Hant/settings.json";
import zhHantWorkbench from "./locales/zh-Hant/workbench.json";

const createLocaleResources = (
  common: ResourceKey,
  projects: ResourceKey,
  settings: ResourceKey,
  workbench: ResourceKey,
) => ({
  common,
  projects,
  settings,
  workbench,
});

const resources: Resource = {
  en: createLocaleResources(enCommon, enProjects, enSettings, enWorkbench),
  es: createLocaleResources(esCommon, esProjects, esSettings, esWorkbench),
  fr: createLocaleResources(frCommon, frProjects, frSettings, frWorkbench),
  ja: createLocaleResources(jaCommon, jaProjects, jaSettings, jaWorkbench),
  ko: createLocaleResources(koCommon, koProjects, koSettings, koWorkbench),
  sv: createLocaleResources(svCommon, svProjects, svSettings, svWorkbench),
  "zh-Hans": createLocaleResources(zhHansCommon, zhHansProjects, zhHansSettings, zhHansWorkbench),
  "zh-Hant": createLocaleResources(zhHantCommon, zhHantProjects, zhHantSettings, zhHantWorkbench),
};

export default resources;
