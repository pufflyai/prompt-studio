import { readCollectionViewPage } from "@pstdio/sdk/data";
import {
  defineCommand,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { ownedAgent, selectedAgentId } from "./commands";
import { agentsChanged } from "./events";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef } from "./profiles";
import { create } from "./routine-commands";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { dispatchOccurrence, loadRoutine, pauseRoutine, reconcileRoutine } from "./routines";

const routineResource = defineResourceKind({
  id: "agent-routine",
  label: l10n("routines.routine", "Routine"),
  icon: "clock",
});
const routineId = params.text({ resolvedFrom: "resource", label: "Routine" });
const selectedRoutineId = (ctx: { resource?: { type: string; id: string } }, id?: string) => {
  const selected = id ?? (ctx.resource?.type === "agent-routine" ? ctx.resource.id : undefined);
  if (!selected) throw new Error("Open a routine or provide its ID.");
  return selected;
};
const runNow = defineCommand({
  id: "routines.run-selected",
  title: l10n("routines.runNow", "Run now"),
  params: { routineId },
  async run(ctx, input) {
    const id = selectedRoutineId(ctx, input.routineId);
    await reconcileRoutine(ctx, id);
    return dispatchOccurrence(ctx, id, new Date().toISOString(), { manual: true });
  },
});
const toggle = defineCommand({
  id: "routines.toggle",
  title: l10n("routines.toggle", "Pause or resume"),
  params: { routineId },
  async run(ctx, input) {
    const { routine } = await loadRoutine(ctx, selectedRoutineId(ctx, input.routineId));
    return pauseRoutine(ctx, routine.id, routine.revision, !routine.enabled);
  },
});
export const openRoutines = defineCommand({
  id: "routines.open",
  title: l10n("routines.title", "Routines"),
  params: { agentId: params.text({ resolvedFrom: "resource", label: "Agent" }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, selectedAgentId(ctx, input.agentId));
    ctx.navigation.open({ kind: "page", page: routinesPage.ref, resource: agentRef(ctx, agent) });
  },
});

const history = defineView({
  id: "routine-history",
  title: l10n("routines.history", "Routine history"),
  body: {
    kind: "dataTable",
    queryMode: "paged",
    initialPageSize: 50,
    pageSizeOptions: [25, 50, 100, 200],
    refreshEvents: [agentsChanged],
    emptyTitle: "No occurrences",
    emptyDescription: "Run the routine now or wait for its next daily time.",
    columns: [
      { id: "dueAt", label: "Occurrence (UTC)", type: "date" },
      { id: "status", label: "Result" },
      { id: "reason", label: "Reason" },
    ],
    toolbarActions: [
      { id: "run", label: runNow.title, command: runNow.ref, icon: "play" },
      { id: "toggle", label: toggle.title, command: toggle.ref, icon: "clock" },
    ],
    async query(ctx, { renderer, page, filter, sorts }) {
      if (!renderer.resource) throw new Error("Open a routine.");
      const { routine } = await loadRoutine(ctx, renderer.resource.id);
      const result = await readCollectionViewPage(ctx.storage, {
        index: occurrenceIndex.name,
        fields: {
          dueAt: { field: "dueAt", kind: "date", sortable: true },
          status: { field: "status", kind: "string" },
        },
        select: ["id", "dueAt", "status", "reason"],
        where: { field: "routineId", op: "eq", value: routine.id },
        orderBy: occurrenceIndex.orderBy,
        page,
        filter,
        sorts,
      });
      return {
        page: result.page,
        rows: result.records.map(({ fields }) => ({ id: String(fields.id), values: fields })),
      };
    },
  },
});
const routinePage = definePage({
  id: "routine",
  title: l10n("routines.routine", "Routine"),
  path: "routine",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [routineResource.ref] },
  main: { kind: "view", view: history.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const routines = defineView({
  id: "routines",
  title: l10n("routines.title", "Routines"),
  body: {
    kind: "dataTable",
    queryMode: "paged",
    initialPageSize: 50,
    pageSizeOptions: [25, 50, 100, 200],
    refreshEvents: [agentsChanged],
    emptyTitle: "No routines",
    emptyDescription: "Add a daily routine with a check that decides whether the agent has work.",
    columns: [
      { id: "name", label: "Name" },
      { id: "time", label: "Daily time" },
      { id: "timezone", label: "Timezone" },
      { id: "enabled", label: "Enabled", type: "boolean" },
      { id: "nextDueAt", label: "Next occurrence", type: "date" },
      { id: "lastEvaluatedAt", label: "Last evaluated", type: "date" },
      { id: "successfulCheckpoint", label: "Successful checkpoint" },
    ],
    toolbarActions: [
      {
        id: "create",
        label: create.title,
        command: create.ref,
        icon: "plus",
        presentation: "primary",
        input: create.params,
        submitLabel: "Add routine",
      },
    ],
    async query(ctx, { renderer, page, filter, sorts }) {
      if (!renderer.resource) throw new Error("Open an agent.");
      const agent = await ownedAgent(ctx, renderer.resource.id);
      const result = await readCollectionViewPage(ctx.storage, {
        index: routineIndex.name,
        fields: {
          name: { field: "name", kind: "string" },
          nextDueAt: { field: "nextDueAt", kind: "date", sortable: true },
        },
        select: ["id", "name", "time", "timezone", "enabled", "nextDueAt", "lastEvaluatedAt", "successfulCheckpoint"],
        where: { field: "agentId", op: "eq", value: agent.id },
        orderBy: routineIndex.orderBy,
        page,
        filter,
        sorts,
      });
      return {
        page: result.page,
        rows: result.records.map(({ fields }) => ({ id: String(fields.id), values: fields })),
      };
    },
    async onRowActivate(ctx, { row }) {
      const { routine } = await loadRoutine(ctx, row.id);
      ctx.navigation.open({
        kind: "page",
        page: routinePage.ref,
        resource: {
          type: "agent-routine",
          id: routine.id,
          label: routine.name,
          projectId: ctx.projectId,
          extensionId: ctx.extensionId,
        },
      });
    },
  },
});
const routinesPage = definePage({
  id: "routines",
  title: l10n("routines.title", "Routines"),
  path: "routines",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: agentKind }] },
  main: { kind: "view", view: routines.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export const routineViews = [routines, history];
export const routinePages = [routinesPage, routinePage];
export const routineResources = [routineResource];
export const routineViewCommands = [openRoutines, runNow, toggle];
