import { defineExtension, packageAsset } from "@pstdio/sdk/extensions";
import { deliverSlack, describeSlack, gateway, inspect } from "./src/provider";
import { channelSettings, settingsPanel } from "./src/settings";
export default defineExtension({
  views: [channelSettings],
  settingsPanels: [settingsPanel],
  commands: [gateway, describeSlack, deliverSlack, inspect],
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
});
