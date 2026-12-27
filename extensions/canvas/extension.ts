import {
  defineExtension,
  defineNavigationItem,
  defineSkill,
  l10n,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { buildChanged, buildFiles, buildMount, readBuild } from "./src/build-mount";
import { commands } from "./src/commands";
import { canvasPage, canvasPanel, canvasResource, canvasView, homePage } from "./src/navigation";
import { canvasTree } from "./src/navigation-tree";
import { treePresentation } from "./src/presentations";
import { canvasResources } from "./src/resources";

// UI Canvas only shows what `pstdio-canvas` built, so an empty list says what to do about it.
const emptyList = {
  ready: {
    title: l10n("list.ready.title", "No canvas files in this project"),
    description: l10n(
      "list.ready.description",
      "Add a .canvas.tsx file next to a component. Each named export is one frame.",
    ),
  },
  missing: {
    title: l10n("list.missing.title", "Start the canvas watcher"),
    description: l10n(
      "list.missing.description",
      "Install @pstdio/canvas and keep bun x pstdio-canvas watch running, or ask an agent to.",
    ),
  },
  unavailable: {
    title: l10n("list.unavailable.title", "UI Canvas needs the project's local folder"),
    description: l10n(
      "list.unavailable.description",
      "It reads the canvas build from the project folder on this computer, and this project has none.",
    ),
  },
  unsupported: {
    title: l10n("list.unsupported.title", "Update @pstdio/canvas or UI Canvas"),
    description: l10n(
      "list.unsupported.description",
      "This build was written by a version of @pstdio/canvas that this UI Canvas cannot read.",
    ),
  },
};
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
      const nodes = canvasTree(ctx.projectId, build.status === "ready" ? build.manifest.canvases : []);
      const groups = nodes.filter((node) => node.children);
      const ungrouped = nodes.filter((node) => !node.children);
      return [
        ...(ungrouped.length || !groups.length
          ? [{ id: "canvases", collapsible: false, emptyState: emptyList[build.status], nodes: ungrouped }]
          : []),
        ...groups.map(({ id, label, children = [] }) => ({
          id,
          label,
          collapsible: true,
          defaultExpanded: true,
          nodes: children,
        })),
      ];
    },
  },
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
      action: { kind: "page", page: homePage.ref },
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
