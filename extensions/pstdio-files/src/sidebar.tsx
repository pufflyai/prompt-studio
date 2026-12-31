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

export const sidebarView = defineView({
  id: "sidebar",
  title: l10n("sidebar.files", "Files"),
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={refreshEvents}
        defaultExpandedSectionIds={["project-files"]}
        body={async (ctx) => {
          const workspace = await ctx.workspaces.getDefault();
          const resource = workspace ? workspaceResource(workspace, ctx.project.id) : undefined;
          let filesTarget: NavigationTarget | undefined;
          if (!workspace) filesTarget = { kind: "command", target: { command: workbenchCommands.chooseProjectFolder } };
          else if (resource?.metadata?.workspaceSupportsFiles)
            filesTarget = { kind: "page", page: workspacePages.files, resource };
          return [
            {
              id: "project-files",
              label: l10n("sidebar.files", "Files"),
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
              ],
            },
          ];
        }}
      />
    ),
  },
});
export const sidebar = defineNavigationTree({
  id: "project-files",
  owner: workbenchModes.project,
  slot: "content",
  resourceScope: "project",
  view: sidebarView.ref,
});
