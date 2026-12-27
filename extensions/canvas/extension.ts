import {
  defineExtension,
  defineNavigationItem,
  defineNavigationTree,
  defineSkill,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { buildChanged, buildFiles, buildMount, readBuild } from "./src/build-mount";
import { canvasKinds } from "./src/canvas-storage";
import { commands } from "./src/commands";
import { canvasPage, canvasPanel, canvasResource, canvasView, homePage } from "./src/navigation";
import { canvasTree } from "./src/navigation-tree";
import { treePresentation } from "./src/presentations";
import { canvasResources } from "./src/resources";

const tree = defineComponentView({
  id: "canvases",
  title: "UI Canvas",
  icon: canvasResource.icon,
  presentation: treePresentation,
  source: {
    // The watcher's first build, and every added, renamed or removed canvas file, changes the list.
    refreshEvents: [buildChanged],
    body: async (ctx) => {
      const build = await readBuild(buildFiles(ctx));
      return [
        {
          id: "canvases",
          label: "UI Canvas",
          collapsible: false,
          nodes: canvasTree(ctx.projectId, build.status === "ready" ? build.manifest.canvases : []),
        },
      ];
    },
  },
});
export default defineExtension({
  storage: { kinds: canvasKinds },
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
