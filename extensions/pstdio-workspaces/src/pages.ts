import { definePage, l10n, workbenchModes, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import {
  attachmentDetailsTitle,
  attachmentDetailsView,
  attachmentsTitle,
  attachmentsView,
  workspaceAttachment,
  workspaceRelatedResources,
} from "./attachments";
import { fileView } from "./files";
import { workspaceCommands, workspaceFileDocument } from "./refs";
import { actionView, changesView, historyView, summaryView, workspacesView } from "./views";

const mode = workbenchModes.project;
const resource = { kinds: [workbenchResourceKinds.workspace] };
const workspaceListTitle = l10n("page.workspaces", "Workspaces");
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
export const workspace = definePage({
  id: "workspace",
  title: "Workspace",
  icon: "folder-git-2",
  path: "workspace",
  mode,
  parent: workspaces.ref,
  resource,
  document: workspaceFileDocument,
  params: { comparison: { type: "string", default: "provider", values: ["provider", "current", "fork_point"] } },
  main: { kind: "panels", landing: "files", empty: summaryView.ref },
  slots: [
    {
      id: "files",
      region: "main",
      tab: { query: () => ({ label: "Files" }) },
      order: 1,
      item: { kind: "view", view: fileView.ref, presence: "open" },
    },
    {
      id: "changes",
      region: "main",
      tab: { query: () => ({ label: "Changes" }) },
      order: 2,
      item: { kind: "view", view: changesView.ref, presence: "open" },
    },
  ],
});
export const history = definePage({
  id: "history",
  title: "Session history",
  icon: "history",
  path: "history",
  mode,
  parent: workspaces.ref,
  resource,
  main: { kind: "view", view: historyView.ref, cardinality: "one", presentation: "page" },
  slots: [],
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
  title: "Workspace",
  icon: "folder-git-2",
  path: "overview",
  mode,
  parent: workspaces.ref,
  resource,
  main: { kind: "view", view: summaryView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

export const attachments = definePage({
  id: "attachments",
  title: attachmentsTitle,
  icon: "link",
  path: "attachments",
  mode,
  parent: workspaces.ref,
  resource: { kinds: [workbenchResourceKinds.workspace, workspaceRelatedResources.ref] },
  main: { kind: "view", view: attachmentsView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

export const attachmentDetails = definePage({
  id: "related-resource",
  title: attachmentDetailsTitle,
  path: "related-resource",
  mode,
  parent: workspaces.ref,
  resource: { kinds: [workspaceAttachment.ref] },
  main: { kind: "view", view: attachmentDetailsView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
