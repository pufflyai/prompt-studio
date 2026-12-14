import { readCollectionViewPage } from "@pstdio/sdk/data";
import {
  defineNavigationTree,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { agentHeader, agentSetupPage, agentSetupView, agentStateView, openProjectAgent } from "./agent-directory";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { agentActivityView, settingsSections, settingsTarget } from "./agent-ui-views";
import { agentsChanged } from "./events";
import { agentIndex } from "./indexes";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef, projectSupervisor, requireLocalProject } from "./profiles";
import { runKind } from "./runs";

export const agentResource = defineResourceKind({
  id: agentKind,
  label: l10n("agents.agent", "Supervisor"),
  icon: "bot",
});
export const runResource = defineResourceKind({ id: runKind, label: l10n("agents.run", "Task") });
const title = l10n("agents.title", "Supervisor");

const agentTable = defineView({
  id: "agents",
  title,
  header: { view: agentHeader.ref },
  body: {
    kind: "resourceList",
    queryMode: "paged",
    initialPageSize: 50,
    refreshEvents: [agentsChanged],
    defaultSettings: {
      columnGrouping: "none",
      displayProperties: ["harness", "model", "enabled"],
      showChildren: false,
    },
    attributes: [
      { id: "name", label: l10n("agents.name", "Name"), type: { kind: "string" }, sortable: true, filterable: true },
      {
        id: "harness",
        label: l10n("agents.harnessColumn", "Harness"),
        type: { kind: "string" },
        displayable: true,
        filterable: true,
      },
      {
        id: "model",
        label: l10n("agents.modelColumn", "Model"),
        type: { kind: "string" },
        displayable: true,
        filterable: true,
      },
      {
        id: "enabled",
        label: l10n("agents.enabled", "Supervisor On"),
        type: { kind: "boolean" },
        displayable: true,
        editable: true,
      },
    ],
    emptyTitle: l10n("agents.emptyTitle", "Your project Supervisor"),
    emptyDescription: l10n("agents.emptyDescription", "Set up Supervisor on the device that will run it."),
    async query(ctx, { page, filter, sorts }) {
      await requireLocalProject(ctx);
      const { deviceId } = await ctx.workspaces.getCapacity();
      const supervisor = await projectSupervisor(ctx.storage);
      const result = await readCollectionViewPage(ctx.storage, {
        index: agentIndex.name,
        fields: {
          name: { field: "name", kind: "string", sortable: true },
          harness: { field: "harness", kind: "string" },
          model: { field: "model", kind: "string" },
        },
        select: ["id", "name", "harness", "model", "enabled"],
        where: {
          all: [
            { field: "id", op: "eq", value: supervisor?.deviceId === deviceId ? supervisor.id : "" },
            { not: { field: "deleting", op: "eq", value: true } },
          ],
        },
        orderBy: agentIndex.orderBy,
        filter,
        sorts,
        page,
      });
      return {
        page: result.page,
        rows: result.records.map(({ fields }) => {
          const resource = agentRef(ctx, { id: String(fields.id), name: "Supervisor" });
          return {
            id: resource.id,
            title: "Supervisor",
            icon: "bot",
            resource,
            target: { kind: "page" as const, page: agentPage.ref, resource },
            attributes: {
              name: fields.name,
              harness: fields.harness,
              model: fields.model ?? "Harness default",
              enabled: fields.enabled ?? true,
            },
          };
        }),
      };
    },
    async onAttributeChange(ctx, { rowId, attributeId, value }) {
      if (attributeId !== "enabled" || typeof value !== "boolean") throw new Error("Choose Supervisor On/Off switch.");
      const state = await showAgentState(ctx, rowId);
      return setAgentEnabled(ctx, rowId, value, state.revision);
    },
  },
});

const agentPage = definePage({
  id: "agent",
  title,
  path: "agent",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [agentResource.ref] },
  main: { kind: "view", view: agentActivityView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

const agentsPage = definePage({
  id: agentsPageReference.id,
  title,
  path: "persistent-agents",
  icon: "bot",
  mode: workbenchModes.project,
  main: { kind: "view", view: agentTable.ref, cardinality: "one", presentation: "page" },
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
      if ((await ctx.account.projectSyncStatus()).state !== "local") return [];
      const supervisor = await projectSupervisor(ctx.storage);
      if (supervisor?.deleting) return [];
      const resource =
        supervisor && supervisor.deviceId === (await ctx.workspaces.getCapacity()).deviceId
          ? agentRef(ctx, { id: supervisor.id, name: "Supervisor" })
          : undefined;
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
              label: supervisor ? openProjectAgent.title : agentSetupPage.title,
              icon: supervisor ? "bot" : "plus",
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

export const views = [agentHeader, agentSetupView, agentStateView, agentTable, agentActivityView, supervisorTree];
export const pages = [agentsPage, agentSetupPage, agentPage];
