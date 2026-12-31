import { definePage, l10n, workbenchModes, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { folderView, historyPageView, overviewView, workspaceView } from "./page-views";
import { workspaceFileDocument } from "./refs";
import { relatedResourcesTitle, relatedResourcesView } from "./related-resources";
import { workspacesView } from "./views";

const mode = workbenchModes.project;
const resource = { kinds: [workbenchResourceKinds.workspace] };
const workspaceListTitle = l10n("page.workspaces", "Workspaces");
const workspaceTitle = l10n("page.workspace", "Workspace");
const sessionHistoryTitle = l10n("page.sessionHistory", "Session history");

export const workspaces = definePage({
  id: "workspaces",
  title: workspaceListTitle,
  icon: "folder-git-2",
  path: "workspaces",
  mode,
  view: workspacesView.ref,
});
// Pages with a file tree reuse their view, so the tree keeps its rows when another file opens.
export const files = definePage({
  id: "files",
  title: "Files",
  icon: "files",
  path: "files",
  mode,
  parent: workspaces.ref,
  resource,
  document: workspaceFileDocument,
  // Keep old links to the project file browser working.
  view: { kind: "view", extensionId: "pstdio.files", id: "file" },
  reuseViewForResources: true,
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
  view: folderView.ref,
  reuseViewForResources: true,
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
  view: workspaceView.ref,
  reuseViewForResources: true,
});
export const history = definePage({
  id: "history",
  title: sessionHistoryTitle,
  icon: "history",
  path: "history",
  mode,
  parent: workspaces.ref,
  resource,
  view: historyPageView.ref,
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
  view: workspacesView.ref,
});
export const overview = definePage({
  id: "overview",
  title: workspaceTitle,
  icon: "folder-git-2",
  path: "overview",
  mode,
  parent: workspaces.ref,
  resource,
  view: overviewView.ref,
});
export const relatedResources = definePage({
  id: "attachments",
  title: relatedResourcesTitle,
  icon: "link",
  path: "attachments",
  mode,
  parent: workspaces.ref,
  resource,
  view: relatedResourcesView.ref,
});
