import {
  defineNavigationTree,
  defineView,
  l10n,
  type NavigationTarget,
  workbenchCommands,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { refreshEvents } from "./events";
import { workspaceResource } from "./model";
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
        body={async (ctx) => {
          const workspace = await ctx.workspaces.getDefault();
          const resource = workspace ? workspaceResource(workspace, ctx.project.id) : undefined;
          let filesTarget: NavigationTarget | undefined;
          if (!workspace) filesTarget = { kind: "command", target: { command: workbenchCommands.chooseProjectFolder } };
          else if (resource?.metadata?.workspaceSupportsFiles)
            filesTarget = { kind: "page", page: workspacePages.files, resource };
          return [
            {
              id: "project-workspaces",
              label: l10n("sidebar.title", "Project Workspaces"),
              nodes: [
                ...(filesTarget
                  ? [
                      {
                        id: "files",
                        label: l10n("sidebar.files", "Files"),
                        icon: "files",
                        canHide: true,
                        canReorder: true,
                        target: filesTarget,
                      },
                    ]
                  : []),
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
