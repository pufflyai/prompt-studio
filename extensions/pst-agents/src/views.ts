import { readCollectionViewPage } from "@pstdio/sdk/data";
import {
  defineNavigationItem,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  viewDataEvents,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { agentHeader, agentSetupPage, agentSetupView, agentStateView, openProjectAgent } from "./agent-directory";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { ownedAgent, wake, wakePrompt } from "./commands";
import { openIdentity, openMemory, openSettings, runPage } from "./editors";
import { agentsChanged } from "./events";
import { approveExternal, externalApprovalParams } from "./external-targets";
import { agentIndex, runIndex } from "./indexes";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef, requireLocalProject } from "./profiles";
import { openRoutines } from "./routine-views";
import { openRunSession, projectRunStatus, readRun, runKind } from "./runs";

export const agentResource = defineResourceKind({ id: agentKind, label: l10n("agents.agent", "Agent"), icon: "bot" });
export const runResource = defineResourceKind({ id: runKind, label: l10n("agents.run", "Run") });
const title = l10n("agents.title", "Agent");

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
      const result = await readCollectionViewPage(ctx.storage, {
        index: agentIndex.name,
        fields: {
          name: { field: "name", kind: "string", sortable: true },
          harness: { field: "harness", kind: "string" },
          model: { field: "model", kind: "string" },
        },
        select: ["id", "name", "harness", "model", "enabled"],
        where: { field: "deviceId", op: "eq", value: deviceId },
        orderBy: agentIndex.orderBy,
        filter,
        sorts,
        page,
      });
      return {
        page: result.page,
        rows: result.records.map(({ fields }) => {
          const resource = agentRef(ctx, { id: String(fields.id), name: String(fields.name) });
          return {
            id: resource.id,
            title: String(fields.name),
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

const statusLabels = {
  submitting: "Starting session",
  uncertain: "Needs resolution",
  abandoned: "Abandoned",
  refused: "Wake refused",
  submitted: "Session created",
  queued: "Queued",
  in_progress: "Running",
  awaiting_input: "Awaiting input",
  accepted: "Accepted",
  running: "Running",
  "awaiting-input": "Awaiting input",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Stopped",
  disconnected: "Disconnected",
  "receipt-unavailable": "Request receipt unavailable",
};

const agentRuns = defineView({
  id: "agent-runs",
  title: l10n("agents.runs", "Runs"),
  header: { view: agentStateView.ref },
  body: {
    kind: "dataTable",
    queryMode: "paged",
    initialPageSize: 50,
    pageSizeOptions: [25, 50, 100, 200],
    refreshEvents: [agentsChanged, viewDataEvents.sessionsChanged, viewDataEvents.workspacesChanged],
    emptyTitle: l10n("agents.emptyRunsTitle", "This agent has no runs"),
    emptyDescription: l10n("agents.emptyRunsDescription", "Wake it with a task to start a new session."),
    columns: [
      { id: "createdAt", type: "date", label: l10n("agents.started", "Created") },
      { id: "harness", label: l10n("agents.harnessColumn", "Harness") },
      { id: "model", label: l10n("agents.modelColumn", "Model"), filterable: false },
      { id: "status", label: l10n("agents.status", "Status"), filterable: false },
    ],
    toolbarActions: [
      {
        id: "wake",
        label: wake.title,
        command: wake.ref,
        icon: "play",
        presentation: "primary",
        input: { prompt: wakePrompt },
        submitLabel: "Wake agent",
      },
      { id: "routines", label: openRoutines.title, command: openRoutines.ref, icon: "clock" },
      {
        id: "external-approval",
        label: approveExternal.title,
        command: approveExternal.ref,
        icon: "link",
        input: externalApprovalParams,
      },
      { id: "settings", label: openSettings.title, command: openSettings.ref, icon: "settings" },
      { id: "identity", label: openIdentity.title, command: openIdentity.ref, icon: "file-text" },
      { id: "memory", label: openMemory.title, command: openMemory.ref, icon: "book-open" },
    ],
    async query(ctx, { renderer, page, filter, sorts }) {
      if (!renderer.resource) throw new Error("Open an agent to see its runs.");
      const agent = await ownedAgent(ctx, renderer.resource.id);
      const result = await readCollectionViewPage(ctx.storage, {
        index: runIndex.name,
        fields: {
          createdAt: { field: "createdAt", kind: "date", sortable: true },
          harness: { field: "harness", kind: "string", sortable: true },
        },
        where: { field: "agentId", op: "eq", value: agent.id },
        orderBy: runIndex.orderBy,
        select: ["id", "createdAt", "status", "harness", "model", "sessionId", "admissionKey"],
        page,
        filter,
        sorts,
      });
      const sessionIds = result.records.flatMap(({ fields }) =>
        typeof fields.sessionId === "string" ? [fields.sessionId] : [],
      );
      const sessionPages = [];
      for (let start = 0; start < sessionIds.length; start += 50) {
        const ids = sessionIds.slice(start, start + 50);
        sessionPages.push(ctx.sessions.query({ ids, limit: ids.length, includeArchived: true }));
      }
      const sessions = (await Promise.all(sessionPages)).flatMap(({ items }) => items);
      const byId = new Map(sessions.map((session) => [session.id, session]));
      const rows = await Promise.all(
        result.records.map(async ({ fields }) => {
          const session = typeof fields.sessionId === "string" ? byId.get(fields.sessionId) : undefined;
          const id = String(fields.id);
          const durable = typeof fields.admissionKey === "string";
          const receipt = durable
            ? await ctx.sessions.submissions.get({ key: String(fields.admissionKey) }).catch(() => null)
            : null;
          const legacyStatus = session?.status ?? projectRunStatus(ctx.projectId, id, String(fields.status));
          const status = durable ? (receipt?.status ?? "receipt-unavailable") : legacyStatus;
          return {
            id,
            values: {
              createdAt: fields.createdAt,
              harness: fields.harness,
              model: fields.model ?? "Harness default",
              status: statusLabels[status as keyof typeof statusLabels] ?? status,
            },
          };
        }),
      );
      return { rows, page: result.page };
    },
    async onRowActivate(ctx, { row }) {
      const run = await readRun(ctx.storage, row.id);
      await ownedAgent(ctx, run.agentId);
      if (run.sessionId) await openRunSession(ctx, run);
      else if (run.status === "uncertain" || run.status === "refused") {
        ctx.navigation.open({
          kind: "dialog",
          page: runPage.ref,
          resource: {
            id: run.id,
            type: runKind,
            projectId: ctx.projectId,
            extensionId: ctx.extensionId,
          },
        });
      }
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
  main: { kind: "view", view: agentRuns.ref, cardinality: "one", presentation: "page" },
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

export const views = [agentHeader, agentSetupView, agentStateView, agentTable, agentRuns];
export const pages = [agentsPage, agentSetupPage, agentPage];
