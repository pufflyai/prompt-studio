import {
  defineExtension,
  defineKeybinding,
  defineNavigationItem,
  definePage,
  defineView,
  l10n,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { commands } from "./src/commands";

const view = defineView({
  id: "home",
  title: l10n("home.title", "Home"),
  body: {
    kind: "webview",
    entry: packageAsset("./src/view.tsx", import.meta.url),
    capabilities: ["commands.query", "commands.execute", "navigation.open", "clipboard.write"],
  },
});
export const home = definePage({
  id: "home",
  title: l10n("home.title", "Home"),
  icon: "house",
  path: "home",
  mode: workbenchModes.project,
  main: { kind: "view", view: view.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const target = { kind: "page" as const, page: home.ref };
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
  commands: Object.values(commands),
  views: [view],
  pages: [home],
  navigationItems: [
    defineNavigationItem({
      id: "home",
      label: l10n("home.title", "Home"),
      icon: "house",
      owner: workbenchModes.project,
      slot: "header",
      action: target,
    }),
  ],
  keybindings: [defineKeybinding({ id: "go-home", layer: "go", key: "H", sticky: true, action: target })],
});
