import { defineExtension, packageAsset } from "@pstdio/sdk/extensions";
import { terminals } from "./src/resources";
import { renderTerminal } from "./src/rich-views";
import { openTerminal, openWorkspaceTerminal, terminal, terminalPlacement, terminalResource } from "./src/terminal";

export default defineExtension({
  storage: { kinds: { terminal: {}, lastTerminal: { upgrade: { prefix: "last-terminal:" } } } },
  commandPaletteResources: [terminals],
  resourceKinds: [terminalResource],
  commands: [openTerminal, openWorkspaceTerminal],
  views: [renderTerminal(terminal)],
  placements: [terminalPlacement],
  translations: {
    es: packageAsset("./l10n/es.json", import.meta.url),
    fr: packageAsset("./l10n/fr.json", import.meta.url),
    ja: packageAsset("./l10n/ja.json", import.meta.url),
    ko: packageAsset("./l10n/ko.json", import.meta.url),
    sv: packageAsset("./l10n/sv.json", import.meta.url),
    "zh-Hans": packageAsset("./l10n/zh-Hans.json", import.meta.url),
    "zh-Hant": packageAsset("./l10n/zh-Hant.json", import.meta.url),
  },
});
