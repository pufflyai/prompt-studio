import { definePage, l10n, workbenchModes, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { fileView } from "./file-views";
import { workspaceFileDocument } from "./refs";
import { sidebarView } from "./sidebar";

const mode = workbenchModes.project;
const resource = { kinds: [workbenchResourceKinds.workspace] };
export const folders = definePage({
  id: "folders",
  title: l10n("sidebar.files", "Files"),
  icon: "folder",
  path: "folders",
  mode,
  view: sidebarView.ref,
});
export const files = definePage({
  id: "files",
  title: "Files",
  icon: "files",
  path: "files",
  mode,
  parent: folders.ref,
  resource,
  document: workspaceFileDocument,
  view: fileView.ref,
  reuseViewForResources: true,
});
