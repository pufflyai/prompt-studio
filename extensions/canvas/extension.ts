import {
  defineExtension,
  defineNavigationItem,
  defineNavigationTree,
  defineSkill,
  defineView,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { buildMount } from "./src/build-mount";
import { commands } from "./src/commands";
import { canvasPage, canvasPanel, canvasResource, canvasView, homePage } from "./src/navigation";
import { treePresentation } from "./src/presentations";
import { canvasResources } from "./src/resources";

const tree = defineView({
  id: "canvases",
  title: "UI Canvas",
  icon: canvasResource.icon,
  body: { kind: "composed", render: treePresentation },
});
export default defineExtension({
  translations: {
    es: packageAsset("./l10n/es.json", import.meta.url),
    fr: packageAsset("./l10n/fr.json", import.meta.url),
    ja: packageAsset("./l10n/ja.json", import.meta.url),
    ko: packageAsset("./l10n/ko.json", import.meta.url),
    sv: packageAsset("./l10n/sv.json", import.meta.url),
    "zh-Hans": packageAsset("./l10n/zh-Hans.json", import.meta.url),
    "zh-Hant": packageAsset("./l10n/zh-Hant.json", import.meta.url),
  },
  commands: Object.values(commands),
  artifactMounts: [buildMount],
  resourceKinds: [canvasResource],
  commandPaletteResources: [canvasResources],
  views: [canvasView, tree],
  placements: [canvasPanel],
  pages: [homePage, canvasPage],
  navigationItems: [
    defineNavigationItem({
      id: "canvases",
      label: "UI Canvas",
      icon: canvasResource.icon,
      owner: workbenchModes.project,
      slot: "content",
      action: { kind: "page", page: homePage.ref, intent: "restore" },
    }),
  ],
  navigationTrees: [
    defineNavigationTree({
      id: "canvas-selection",
      owner: canvasPage.ref,
      slot: "content",
      view: tree.ref,
      resourceScope: "project",
    }),
    defineNavigationTree({
      id: "canvases",
      owner: homePage.ref,
      slot: "content",
      view: tree.ref,
      resourceScope: "project",
    }),
  ],
  skills: [
    defineSkill({
      id: "canvas",
      title: "Update canvas designs",
      source: packageAsset("./skills/canvas", import.meta.url),
    }),
  ],
});
