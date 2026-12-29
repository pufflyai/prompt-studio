import {
  defineNavigationTree,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { activityPage, agentStateView, openProjectAgent } from "./agent-directory";
import { agentActivityView, settingsSections, settingsTarget } from "./agent-ui-views";
import { agentsChanged } from "./events";
import { activityPageReference } from "./navigation";
import { agentKind, agentRef, projectSupervisor } from "./profiles";
import { runKind } from "./runs";

export const agentResource = defineResourceKind({
  id: agentKind,
  label: l10n("agents.agent", "Supervisor"),
  icon: "bot",
});
export const runResource = defineResourceKind({ id: runKind, label: l10n("agents.run", "Task") });
const title = l10n("agents.title", "Supervisor");

const agentPage = definePage({
  id: "agent",
  title,
  path: "agent",
  mode: workbenchModes.project,
  parent: activityPageReference,
  resource: { kinds: [agentResource.ref] },
  // A followed link records its thread and message, so Back returns to them.
  params: { thread: { type: "string" }, reply: { type: "string" }, part: { type: "string" } },
  view: agentActivityView.ref,
});

const supervisorTree = defineView({
  id: "supervisor-navigation",
  title,
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={[agentsChanged]}
        defaultExpandedNodeIds={["supervisor"]}
        body={async (ctx) => {
          const supervisor = await projectSupervisor(ctx.storage);
          if (
            supervisor &&
            (supervisor.deleting || supervisor.deviceId !== (await ctx.workspaces.getDevice()).deviceId)
          )
            return [];
          const resource = supervisor ? agentRef(ctx, { id: supervisor.id, name: "Supervisor" }) : undefined;
          const children = resource
            ? [
                {
                  id: "activity",
                  label: agentActivityView.title,
                  resource: { ...resource, icon: "messages-square" },
                  target: { kind: "page" as const, page: activityPage.ref },
                },
                ...settingsSections.map(({ id, label, icon }) => {
                  const target = settingsTarget(resource, id);
                  return { id, label, resource: { ...target.resource, icon }, target };
                }),
              ]
            : [
                {
                  id: "activity",
                  label: agentActivityView.title,
                  icon: "messages-square",
                  target: { kind: "command" as const, target: { command: openProjectAgent.ref } },
                },
              ];
          return [
            {
              id: "agents",
              collapsible: false,
              nodes: [{ id: "supervisor", label: title, icon: "bot", collapsible: true, children }],
            },
          ];
        }}
      />
    ),
  },
});

export const agentsNavigation = defineNavigationTree({
  id: "agents",
  owner: workbenchModes.project,
  slot: "content",
  resourceScope: "project",
  view: supervisorTree.ref,
});

export const views = [agentStateView, agentActivityView, supervisorTree];
export const pages = [activityPage, agentPage];
