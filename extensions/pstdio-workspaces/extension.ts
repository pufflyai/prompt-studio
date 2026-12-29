import { defineExtension, defineKeybinding, packageAsset } from "@pstdio/sdk/extensions";
import { commands } from "./src/commands";
import { filesTree, fileView } from "./src/file-views";
import { gitWorkspace } from "./src/git/provider";
import { folderView, historyPageView, overviewView, workspaceView } from "./src/page-views";
import { devicePage, files, folder, history, overview, relatedResources, workspace, workspaces } from "./src/pages";
import { relatedResourcesView } from "./src/related-resources";
import { fileSearch } from "./src/search";
import { sidebar, sidebarView } from "./src/sidebar";
import { changesView, historyView, summaryView, workspacesView } from "./src/views";
import { workspaceActions } from "./src/workspace-kind";

const target = { kind: "page" as const, page: workspaces.ref };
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
  workspaceTypes: [gitWorkspace],
  commands: Object.values(commands),
  commandPaletteResources: [fileSearch],
  resourceKinds: [workspaceActions],
  views: [
    workspaceView,
    folderView,
    historyPageView,
    overviewView,
    fileView,
    filesTree,
    workspacesView,
    historyView,
    summaryView,
    changesView,
    relatedResourcesView,
    sidebarView,
  ],
  pages: [workspaces, workspace, files, folder, history, overview, relatedResources, devicePage],
  navigationTrees: [sidebar],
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
