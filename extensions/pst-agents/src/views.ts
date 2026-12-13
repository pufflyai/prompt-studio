import { readCollectionViewPage } from "@pstdio/sdk/data";
import {
  defineNavigationItem,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { agentHeader, agentSetupPage, agentSetupView, agentStateView, openProjectAgent } from "./agent-directory";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { agentActivityView } from "./agent-ui-views";
import { agentsChanged } from "./events";
import { agentIndex } from "./indexes";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef, projectSupervisor, requireLocalProject } from "./profiles";
import { runKind } from "./runs";

export const agentResource = defineResourceKind({ id: agentKind, label: l10n("agents.agent", "Agent"), icon: "bot" });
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
        label: l10n("agents.enabled", "Agent On"),
        type: { kind: "boolean" },
        displayable: true,
        editable: true,
      },
    ],
    emptyTitle: l10n("agents.emptyTitle", "Your project agent"),
    emptyDescription: l10n(
      "agents.emptyDescription",
      "Set up one agent for this project. An existing agent stays on the device that owns it.",
    ),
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
        where: { field: "id", op: "eq", value: supervisor?.deviceId === deviceId ? supervisor.id : "" },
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
      if (attributeId !== "enabled" || typeof value !== "boolean") throw new Error("Choose the agent On/Off switch.");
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

export const agentsNavigation = defineNavigationItem({
  id: "agents",
  owner: workbenchModes.project,
  slot: "header",
  label: title,
  icon: "bot",
  action: { kind: "command", target: { command: openProjectAgent.ref } },
});

export const views = [agentHeader, agentSetupView, agentStateView, agentTable, agentActivityView];
export const pages = [agentsPage, agentSetupPage, agentPage];
