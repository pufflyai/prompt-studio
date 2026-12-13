import {
  defineExtension,
  defineSettingsPanel,
  defineSettingsSection,
  defineStatusBarItem,
  defineView,
  l10n,
  packageAsset,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { cloudCommands } from "./src/project-state";

const status = defineView({
  id: "status",
  title: l10n("views.status", "Prompt Studio Cloud"),
  icon: "cloud",
  body: {
    kind: "webview",
    entry: packageAsset("./src/status-view.tsx", import.meta.url),
    capabilities: ["account.read", "commands.execute", "commands.query"],
  },
});
const details = defineView({
  id: "details",
  title: l10n("views.details", "Cloud details"),
  icon: "cloud",
  body: {
    kind: "webview",
    entry: packageAsset("./src/details-view.tsx", import.meta.url),
    capabilities: ["account.read", "account.manage", "navigation.open", "commands.execute", "commands.query"],
  },
});
const cloudSettings = defineView({
  id: "settings",
  title: l10n("views.settings", "Cloud settings"),
  icon: "cloud",
  body: {
    kind: "webview",
    entry: packageAsset("./src/settings-view.tsx", import.meta.url),
    capabilities: ["account.read", "account.manage", "navigation.open", "commands.execute", "commands.query"],
  },
});
const teamSettings = defineView({
  id: "team-settings",
  title: l10n("views.teamSettings", "Teams"),
  icon: "users",
  body: {
    kind: "webview",
    entry: packageAsset("./src/team-settings-view.tsx", import.meta.url),
    capabilities: [
      "account.read",
      "account.manage",
      "clipboard.write",
      "navigation.open",
      "commands.execute",
      "commands.query",
    ],
  },
});
const cloudSection = defineSettingsSection({ id: "cloud", title: l10n("settings.cloud", "Cloud"), order: 22 });

export default defineExtension({
  defaultLocale: "en",
  translations: {
    fr: packageAsset("./l10n/fr.json", import.meta.url),
    es: packageAsset("./l10n/es.json", import.meta.url),
    ja: packageAsset("./l10n/ja.json", import.meta.url),
    ko: packageAsset("./l10n/ko.json", import.meta.url),
    sv: packageAsset("./l10n/sv.json", import.meta.url),
    "zh-Hans": packageAsset("./l10n/zh-Hans.json", import.meta.url),
    "zh-Hant": packageAsset("./l10n/zh-Hant.json", import.meta.url),
  },
  views: [status, details, cloudSettings, teamSettings],
  commands: Object.values(cloudCommands),
  statusBarItems: [
    defineStatusBarItem({
      id: "cloud",
      view: status.ref,
      popover: details.ref,
      slot: workbenchSlots.statusBarTrailing,
    }),
  ],
  settingsSections: [cloudSection],
  settingsPanels: [
    defineSettingsPanel({
      id: "cloud",
      view: cloudSettings.ref,
      slot: workbenchSlots.globalSettings,
      section: cloudSection.ref,
    }),
    defineSettingsPanel({
      id: "team",
      view: teamSettings.ref,
      slot: workbenchSlots.globalSettings,
      section: cloudSection.ref,
    }),
  ],
});
