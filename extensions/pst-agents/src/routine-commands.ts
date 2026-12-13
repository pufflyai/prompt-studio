import { defineCommand, defineSchedule, l10n, params } from "@pstdio/sdk/extensions";
import { ownedAgent, selectedAgentId } from "./commands";
import { requireLocalProject } from "./profiles";
import { routineSettings } from "./routine-config";
import { readRoutinePrompt } from "./routine-store";
import {
  configureRoutine,
  createRoutine,
  dispatchOccurrence,
  loadRoutine,
  pauseRoutine,
  reconcileRoutine,
} from "./routines";
import { readRecordPage } from "./storage";

const routineId = params.text({ required: true, label: "Routine" });
const expectedRevision = params.text({ required: true, label: "Current revision" });
const page = { limit: params.number({ label: "Page size" }), cursor: params.text({ label: "Page cursor" }) };
const settings = {
  name: params.text({ label: "Name" }),
  time: params.text({ required: true, label: "Daily time (HH:mm)" }),
  timezone: params.text({
    required: true,
    label: "Timezone",
    description: "IANA timezone, for example Europe/Stockholm.",
  }),
  overlap: params.select({
    label: "While a run is active",
    options: [
      { value: "skip", label: "Skip" },
      { value: "coalesce", label: "Keep one continuation" },
    ],
  }),
  prompt: params.markdown({ required: true, label: l10n("routines.prompt", "Prompt") }),
};
export const create = defineCommand({
  id: "routines.create",
  title: l10n("routines.create", "Add routine"),
  cli: true,
  params: { agentId: params.text({ resolvedFrom: "resource", label: "Supervisor" }), ...settings },
  run: (ctx, input) =>
    createRoutine(ctx, routineSettings.parse({ ...input, agentId: selectedAgentId(ctx, input.agentId) })),
});
export const configure = defineCommand({
  id: "routines.configure",
  title: l10n("routines.configure", "Configure routine"),
  cli: true,
  params: { routineId, expectedRevision, ...settings },
  async run(ctx, { routineId, expectedRevision, ...input }) {
    const { routine } = await loadRoutine(ctx, routineId);
    return configureRoutine(
      ctx,
      routineId,
      expectedRevision,
      routineSettings.parse({
        ...input,
        agentId: routine.agentId,
        name: input.name ?? routine.name,
        overlap: input.overlap ?? routine.overlap,
      }),
    );
  },
});
const list = defineCommand({
  id: "routines.list",
  title: l10n("routines.list", "List routines"),
  cli: true,
  params: { agentId: params.text({ required: true, label: "Supervisor" }), ...page },
  async run(ctx, input) {
    await ownedAgent(ctx, input.agentId);
    return readRecordPage(ctx.storage, "routines", {
      ...input,
      where: { field: "agentId", op: "eq", value: input.agentId },
    });
  },
});
export const show = defineCommand({
  id: "routines.show",
  title: l10n("routines.show", "Show routine"),
  cli: true,
  params: { routineId },
  async run(ctx, input) {
    const { routine, record } = await loadRoutine(ctx, input.routineId);
    return { ...routine, prompt: await readRoutinePrompt(ctx.storage, record.asset) };
  },
});
export const pause = defineCommand({
  id: "routines.pause",
  title: l10n("routines.pauseCommand", "Pause routine"),
  cli: true,
  params: { routineId, expectedRevision, enabled: params.boolean({ label: "Enabled" }) },
  run: (ctx, input) => pauseRoutine(ctx, input.routineId, input.expectedRevision, input.enabled ?? false),
});
export const run = defineCommand({
  id: "routines.run",
  title: l10n("routines.run", "Run routine now"),
  cli: true,
  params: { routineId, key: params.text({ required: true, label: "Occurrence UTC timestamp" }) },
  run: async (ctx, input) => {
    await reconcileRoutine(ctx, input.routineId);
    return dispatchOccurrence(ctx, input.routineId, input.key, { manual: true });
  },
});
const history = defineCommand({
  id: "routines.history",
  title: l10n("routines.history", "Routine history"),
  cli: true,
  params: { routineId, ...page },
  async run(ctx, input) {
    await loadRoutine(ctx, input.routineId);
    return readRecordPage(ctx.storage, "routine-occurrences", {
      ...input,
      where: { field: "routineId", op: "eq", value: input.routineId },
    });
  },
});
const reconcile = defineCommand({
  id: "routines.reconcile",
  title: l10n("routines.reconcile", "Refresh routine"),
  cli: true,
  params: { routineId },
  run: (ctx, input) => reconcileRoutine(ctx, input.routineId),
});

const worker = defineCommand({
  id: "routines.dispatch",
  title: l10n("routines.dispatch", "Dispatch routine"),
  automation: true,
  params: { routineId },
  async run(ctx, input) {
    await reconcileRoutine(ctx, input.routineId);
    const { routine } = await loadRoutine(ctx, input.routineId);
    if (routine.enabled && routine.nextDueAt <= new Date().toISOString())
      await dispatchOccurrence(ctx, routine.id, routine.nextDueAt);
    return { routineId: routine.id };
  },
});

// The host owns the clock, device assignment, missed schedule journal and durable workers.
export const tick = defineCommand({
  id: "routines.tick",
  title: l10n("routines.tick", "Check due routines"),
  async run(ctx) {
    await requireLocalProject(ctx);
    const { deviceId } = await ctx.workspaces.getCapacity();
    const now = new Date().toISOString();
    // A worker can change nextDueAt, the index sort key. Finish paging the
    // current minute before starting workers so they cannot move the cursor.
    const routineIds = new Set<string>();
    let cursor: string | undefined;
    do {
      const due = await ctx.storage.records.query({
        cursor,
        index: "routines",
        fields: ["id"],
        limit: 50,
        where: {
          all: [
            { field: "deviceId", op: "eq", value: deviceId },
            {
              any: [
                { field: "active", op: "eq", value: true },
                {
                  all: [
                    { field: "enabled", op: "eq", value: true },
                    { field: "nextDueAt", op: "lte", value: now },
                  ],
                },
              ],
            },
          ],
        },
      });
      for (const row of due.records) routineIds.add(String(row.fields.id));
      cursor = due.cursor ?? undefined;
    } while (cursor);
    for (const routineId of routineIds) {
      await ctx.automation.enqueue({
        command: worker.ref,
        input: { params: { routineId } },
        key: `${routineId}:${now.slice(0, 16)}`,
      });
    }
    return { dispatched: routineIds.size, moreDue: false };
  },
});
export const routineCommands = [create, configure, list, show, pause, run, history, reconcile, worker, tick];
export const routineSchedule = defineSchedule({
  id: "routines",
  title: l10n("routines.schedule", "Supervisor routines"),
  schedule: "* * * * *",
  command: tick.ref,
});
