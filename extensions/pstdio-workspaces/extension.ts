import { defineExtension, defineKeybinding, defineViewMenu, packageAsset } from "@pstdio/sdk/extensions";
import {
  attachmentCommands,
  attachmentDetailsView,
  attachmentsView,
  workspaceAttachment,
  workspaceRelatedResources,
} from "./src/attachments";
import { commands } from "./src/commands";
import { filesTree, fileView } from "./src/files";
import { gitWorkspace } from "./src/git/provider";
import {
  action,
  attachmentDetails,
  attachments,
  createPage,
  devicePage,
  files,
  history,
  overview,
  workspace,
  workspaces,
} from "./src/pages";
import { fileSearch } from "./src/search";
import { sidebar, sidebarView } from "./src/sidebar";
import { actionView, changesView, historyView, summaryView, workspacesView } from "./src/views";
import { workspaceSessionTrees } from "./src/workspace-sessions";

const target = { kind: "page" as const, page: workspaces.ref };
export default defineExtension({
  defaultLocale: "en",
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  workspaceTypes: [gitWorkspace],
  commands: [...Object.values(commands), ...attachmentCommands],
  resourceKinds: [workspaceAttachment, workspaceRelatedResources],
  commandPaletteResources: [fileSearch],
  views: [
    fileView,
    filesTree,
    workspacesView,
    historyView,
    summaryView,
    changesView,
    actionView,
    sidebarView,
    attachmentsView,
    attachmentDetailsView,
  ],
  pages: [
    workspaces,
    workspace,
    files,
    history,
    overview,
    action,
    attachments,
    attachmentDetails,
    createPage,
    devicePage,
  ],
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
