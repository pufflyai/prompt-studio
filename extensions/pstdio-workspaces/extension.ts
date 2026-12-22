import {
  defineExtension,
  defineKeybinding,
  defineViewMenu,
  packageAsset,
  savedViewsKind,
} from "@pstdio/sdk/extensions";
import { commands } from "./src/commands";
import { filesTree, fileView } from "./src/files";
import { gitWorkspace } from "./src/git/provider";
import {
  action,
  createPage,
  devicePage,
  files,
  folder,
  history,
  overview,
  relatedResources,
  workspace,
  workspaces,
} from "./src/pages";
import { relatedResourcesView } from "./src/related-resources";
import { fileSearch } from "./src/search";
import { sidebar, sidebarView } from "./src/sidebar";
import { actionView, changesView, historyView, summaryView, workspacesView } from "./src/views";
import { workspaceSessionTrees } from "./src/workspace-sessions";

const target = { kind: "page" as const, page: workspaces.ref };
export default defineExtension({
  storage: { kinds: { view: savedViewsKind } },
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
  workspaceTypes: [gitWorkspace],
  commands: Object.values(commands),
  commandPaletteResources: [fileSearch],
  views: [
    fileView,
    filesTree,
    workspacesView,
    historyView,
    summaryView,
    changesView,
    relatedResourcesView,
    actionView,
    sidebarView,
  ],
  pages: [workspaces, workspace, files, folder, history, overview, relatedResources, action, createPage, devicePage],
  viewMenus: [defineViewMenu({ id: "file-tree", owner: fileView.ref, view: filesTree.ref, side: "left" })],
  navigationTrees: [sidebar, ...workspaceSessionTrees],
  keybindings: [
    defineKeybinding({ id: "go-workspaces", layer: "go", key: "W", sticky: true, action: target }),
    defineKeybinding({
      id: "new-workspace",
      layer: "create",
      key: "W",
      action: { kind: "command", target: { command: commands["show-create"].ref } },
    }),
  ],
});
