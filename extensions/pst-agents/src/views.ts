import {
  defineNavigationTree,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { agentSetupPage, agentSetupView, agentStateView, openProjectAgent } from "./agent-directory";
import { agentActivityView, settingsSections, settingsTarget } from "./agent-ui-views";
import { agentsChanged } from "./events";
import { agentSetupPageReference } from "./navigation";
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
  parent: agentSetupPageReference,
  resource: { kinds: [agentResource.ref] },
  // A followed link records its thread and message, so Back returns to them.
  params: { thread: { type: "string" }, reply: { type: "string" }, part: { type: "string" } },
  main: { kind: "view", view: agentActivityView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

const supervisorTree = defineView({
  id: "supervisor-navigation",
  title,
  body: {
    kind: "tree",
    refreshEvents: [agentsChanged],
    defaultExpandedNodeIds: ["supervisor"],
    async body(ctx) {
      const supervisor = await projectSupervisor(ctx.storage);
      if (supervisor && (supervisor.deleting || supervisor.deviceId !== (await ctx.workspaces.getDevice()).deviceId))
        return [];
      const resource = supervisor ? agentRef(ctx, { id: supervisor.id, name: "Supervisor" }) : undefined;
      const children = resource
        ? [
            {
              id: "activity",
              label: agentActivityView.title,
              resource: { ...resource, icon: "messages-square" },
              target: { kind: "page" as const, page: agentPage.ref, resource },
            },
            ...settingsSections.map(({ id, label, icon }) => {
              const target = settingsTarget(resource, id);
              return { id, label, resource: { ...target.resource, icon }, target };
            }),
          ]
        : [
            {
              id: "open",
              label: agentSetupView.title,
              icon: "plus",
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
    },
  },
});

export const agentsNavigation = defineNavigationTree({
  id: "agents",
  owner: workbenchModes.project,
  slot: "content",
  resourceScope: "project",
  view: supervisorTree.ref,
});

export const views = [agentSetupView, agentStateView, agentActivityView, supervisorTree];
export const pages = [agentSetupPage, agentPage];
