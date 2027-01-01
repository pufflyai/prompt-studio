import { defineExtension, l10n, packageAsset } from "@pstdio/sdk/extensions";
import { listCommand, remove, resolveCommand, save } from "./src/profiles";
import { panel, view } from "./src/settings";
export default defineExtension({
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  commands: [listCommand, resolveCommand, save, remove],
  settings: {
    properties: { profiles: { scope: "device", type: "array", default: [], title: l10n("title", "Agent profiles") } },
  },
  settingsPanels: [panel],
  views: [view],
});
