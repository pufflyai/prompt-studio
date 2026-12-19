import { definePage, l10n, type PageSlot, workbenchModes, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { fileView } from "./files";
import { workspaceCommands, workspaceFileDocument } from "./refs";
import { relatedResourcesTitle, relatedResourcesView } from "./related-resources";
import { actionView, changesView, historyView, summaryView, workspacesView } from "./views";

const mode = workbenchModes.project;
const resource = { kinds: [workbenchResourceKinds.workspace] };
const workspaceListTitle = l10n("page.workspaces", "Workspaces");
const workspaceTitle = l10n("page.workspace", "Workspace");
const sessionHistoryTitle = l10n("page.sessionHistory", "Session history");
const filesSlot: PageSlot = {
  id: "files",
  region: "main",
  tab: { query: () => ({ label: "Files" }) },
  order: 1,
  item: { kind: "view", view: fileView.ref, presence: "open" },
};
const relatedResourcesSlot: PageSlot = {
  id: "related-resources",
  region: "main",
  tab: { query: () => ({ label: relatedResourcesTitle }) },
  order: 3,
  item: { kind: "view", view: relatedResourcesView.ref, presence: "open" },
};
export const workspaces = definePage({
  id: "workspaces",
  title: workspaceListTitle,
  icon: "folder-git-2",
  path: "workspaces",
  mode,
  main: {
    kind: "view",
    view: workspacesView.ref,
    cardinality: "one",
    presentation: "page",
    tab: {
      query: () => ({
        label: workspaceListTitle,
        menu: [
          {
            id: "workspaces",
            rows: [
              {
                id: "create-workspace",
                label: l10n("action.create", "Create workspace"),
                icon: "plus",
                action: { kind: "command", target: { command: workspaceCommands.create } },
              },
            ],
          },
        ],
      }),
    },
  },
  slots: [],
});
export const files = definePage({
  id: "files",
  title: "Files",
  icon: "files",
  path: "files",
  mode,
  parent: workspaces.ref,
  resource,
  document: workspaceFileDocument,
  main: { kind: "view", view: fileView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export const folder = definePage({
  id: "folder",
  title: workspaceTitle,
  icon: "folder",
  path: "folder",
  mode,
  parent: workspaces.ref,
  resource,
  document: workspaceFileDocument,
  params: { "workspace-view": { type: "string", default: "folder", values: ["folder"] } },
  main: { kind: "panels", landing: "files", empty: summaryView.ref },
  slots: [filesSlot, relatedResourcesSlot],
});
export const workspace = definePage({
  id: "workspace",
  title: workspaceTitle,
  icon: "folder-git-2",
  path: "workspace",
  mode,
  parent: workspaces.ref,
  resource,
  document: workspaceFileDocument,
  params: { comparison: { type: "string", default: "provider", values: ["provider", "current", "fork_point"] } },
  main: { kind: "panels", landing: "files", empty: summaryView.ref },
  slots: [
    filesSlot,
    {
      id: "changes",
      region: "main",
      tab: { query: () => ({ label: "Changes" }) },
      order: 2,
      item: { kind: "view", view: changesView.ref, presence: "open" },
    },
    relatedResourcesSlot,
  ],
});
export const history = definePage({
  id: "history",
  title: sessionHistoryTitle,
  icon: "history",
  path: "history",
  mode,
  parent: workspaces.ref,
  resource,
  main: { kind: "panels", landing: "history", empty: historyView.ref },
  slots: [
    {
      id: "history",
      region: "main",
      tab: { query: () => ({ label: sessionHistoryTitle }) },
      order: 1,
      item: { kind: "view", view: historyView.ref, presence: "open" },
    },
    relatedResourcesSlot,
  ],
});
export const action = definePage({
  id: "action",
  title: "Workspace action",
  path: "action",
  mode,
  parent: workspaces.ref,
  params: {
    operation: { type: "string" },
    "workspace-id": { type: "string" },
    path: { type: "string" },
    selected: { type: "string" },
    anchors: { type: "string" },
    shorthand: { type: "string" },
  },
  main: { kind: "view", view: actionView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export const createPage = definePage({
  id: "create",
  title: l10n("page.create", "Create workspace"),
  path: "create",
  mode,
  parent: workspaces.ref,
  params: { anchors: { type: "string" }, shorthand: { type: "string" } },
  main: { kind: "view", view: actionView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export const devicePage = definePage({
  id: "device",
  // Retain the public device destination as a collection alias after removing its controls.
  title: "Workspaces",
  icon: "monitor",
  path: "device",
  mode,
  parent: workspaces.ref,
  params: { "device-id": { type: "string" } },
  main: { kind: "view", view: workspacesView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

export const overview = definePage({
  id: "overview",
  title: workspaceTitle,
  icon: "folder-git-2",
  path: "overview",
  mode,
  parent: workspaces.ref,
  resource,
  main: { kind: "panels", landing: "overview", empty: summaryView.ref },
  slots: [
    {
      id: "overview",
      region: "main",
      tab: { query: () => ({ label: workspaceTitle }) },
      order: 1,
      item: { kind: "view", view: summaryView.ref, presence: "open" },
    },
    relatedResourcesSlot,
  ],
});

export const relatedResources = definePage({
  id: "attachments",
  title: relatedResourcesTitle,
  icon: "link",
  path: "attachments",
  mode,
  parent: workspaces.ref,
  resource,
  main: { kind: "view", view: relatedResourcesView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
