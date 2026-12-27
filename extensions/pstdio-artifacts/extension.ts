import {
  defineExtension,
  defineKeybinding,
  defineNavigationItem,
  defineSkill,
  l10n,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { artifactKinds } from "./src/artifact-catalog";
import { commands } from "./src/commands";
import { libraryTarget } from "./src/contracts";
import { artifactShortcuts } from "./src/keyboard";
import { sites } from "./src/mounts";
import { artifact, detail, library, view } from "./src/pages";
import { artifactResources } from "./src/resources";
import { renderArtifact } from "./src/rich-views";

export default defineExtension({
  storage: { kinds: artifactKinds },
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
  artifactMounts: [sites],
  resourceKinds: [artifact],
  commandPaletteResources: [artifactResources],
  views: [renderArtifact(view)],
  pages: [library, detail],
  keybindings: [
    ...artifactShortcuts,
    defineKeybinding({ id: "go-artifacts", layer: "go", key: "A", sticky: true, action: libraryTarget }),
  ],
  navigationItems: [
    defineNavigationItem({
      id: "artifacts",
      label: l10n("navigation.artifacts", "Pages"),
      icon: "file-code",
      owner: workbenchModes.project,
      action: libraryTarget,
    }),
  ],
  skills: [
    defineSkill({
      id: "publish-artifact",
      title: l10n("skills.publish", "Publish an artifact"),
      source: packageAsset("./skills/publish-artifact", import.meta.url),
    }),
  ],
});
