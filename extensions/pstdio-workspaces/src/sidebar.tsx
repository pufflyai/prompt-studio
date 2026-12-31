import { defineNavigationTree, defineView, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { refreshEvents } from "./events";
import { workspacePages } from "./refs";
import { createWorkspaceAction } from "./row-actions";

export const sidebarView = defineView({
  id: "sidebar",
  title: l10n("sidebar.title", "Project Workspaces"),
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={refreshEvents}
        defaultExpandedSectionIds={["project-workspaces"]}
        body={async () => {
          return [
            {
              id: "project-workspaces",
              label: l10n("sidebar.title", "Project Workspaces"),
              nodes: [
                {
                  id: "workspaces",
                  label: l10n("sidebar.workspaces", "Workspaces"),
                  icon: "folder-git-2",
                  canHide: true,
                  canReorder: true,
                  target: { kind: "page", page: workspacePages.list },
                  contextMenuActions: [createWorkspaceAction],
                },
              ],
            },
          ];
        }}
      />
    ),
  },
});
export const sidebar = defineNavigationTree({
  id: "project-workspaces",
  owner: workbenchModes.project,
  slot: "content",
  resourceScope: "project",
  view: sidebarView.ref,
});
