import { expect, test } from "bun:test";
import { routinesList, uiCommandMap } from "./agent-ui";
import { agentIndex, runIndex } from "./indexes";
import { routineFixture } from "./routine.test-fixture";
import { routineCommands, tick } from "./routine-commands";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { loadOccurrence, occurrenceKey } from "./routine-store";
import { dispatchOccurrence, pauseRoutine, readRoutine, reconcileRoutine } from "./routines";
import { loadRun } from "./runs";
import { saveRecords } from "./storage";
import { projectStatusCheck } from "./supervisor-defaults";

async function setup() {
  const f = await routineFixture();
  const { ctx, agent } = f;
  await ctx.storage.records.defineIndexes([agentIndex, runIndex, routineIndex, occurrenceIndex]);
  const list = async () => (await routinesList.run(ctx, { agentId: agent.id })).items;
  const routine = (await list()).find((item) => item.name === projectStatusCheck.name)!;
  const remove = (expectedRevision = routine.revision) =>
    uiCommandMap["routines.delete"].run(ctx, { routineId: routine.id, expectedRevision });
  return { ...f, list, routine, remove };
}

test("deleting a default routine clears its schedule and occurrence prompts but preserves Activity", async () => {
  const { ctx, routine, receipts, list, remove } = await setup();
  const occurrence = await dispatchOccurrence(ctx, routine.id, new Date().toISOString(), { manual: true });
  const receipt = [...receipts.values()][0]!;
  receipt.status = "cancelled";
  receipt.exitCause = "user_stop";
  await uiCommandMap["routines.pause"].run(ctx, { routineId: routine.id, expectedRevision: routine.revision });
  const paused = await reconcileRoutine(ctx, routine.id);
  await remove(paused.revision);
  expect((await list()).map((item) => item.id)).not.toContain(routine.id);
  expect(await list()).toHaveLength(0);
  expect(await loadOccurrence(ctx, occurrence.id)).toBeNull();
  expect(await loadRun(ctx.storage, occurrence.runId!)).toBeTruthy();
  await expect(readRoutine(ctx, routine.id)).rejects.toThrow("Routine not found");
  const worker = routineCommands.find((command) => command.id === "routines.dispatch")!;
  await worker.run(ctx, { routineId: routine.id } as never);
  expect(receipts.size).toBe(1);
});

test("routine deletion refuses stale revisions and active runs", async () => {
  const { ctx, routine, remove } = await setup();
  const saved = await pauseRoutine(ctx, routine.id, routine.revision, true);
  await expect(remove()).rejects.toThrow("revision");
  await dispatchOccurrence(ctx, routine.id, new Date().toISOString(), { manual: true });
  await expect(remove(saved.revision)).rejects.toThrow("current");
  expect((await readRoutine(ctx, routine.id)).active).toBe(true);
});

async function longHistory() {
  const { ctx, routine, list, remove } = await setup();
  const ids = Array.from({ length: 100 }, () => crypto.randomUUID());
  await saveRecords(
    ctx.storage,
    ids.map((id) => ({
      recordId: ctx.storage.records.id(occurrenceKey(id)),
      replace: {
        id,
        routineId: routine.id,
        revision: routine.revision,
        status: "completed",
        dueAt: new Date().toISOString(),
      },
    })),
  );
  return { ctx, routine, list, remove };
}

async function remaining(ctx: Awaited<ReturnType<typeof setup>>["ctx"], id: string) {
  const rows = await ctx.storage.records.query({
    index: occurrenceIndex.name,
    fields: ["id"],
    where: { field: "routineId", op: "eq", value: id },
  });
  return rows.records.length;
}

test("deletion completes long histories without scheduled automation", async () => {
  const { ctx, routine, remove } = await longHistory();
  await remove();
  expect(await remaining(ctx, routine.id)).toBe(0);
});

async function interrupted() {
  const { ctx, routine, list, remove } = await longHistory();
  const { records } = ctx.storage;
  const commit = records.commitIfCurrent;
  records.commitIfCurrent = async (group) => {
    await commit(group);
    throw new Error("Interrupted after first batch");
  };
  await expect(remove()).rejects.toThrow("Interrupted");
  records.commitIfCurrent = commit;
  expect(await list()).toHaveLength(0);
  await expect(pauseRoutine(ctx, routine.id, routine.revision, true)).rejects.toThrow();
  expect(await remaining(ctx, routine.id)).toBe(1);
  return { ctx, routine, remove };
}

test("the original delete request can resume interrupted cleanup", async () => {
  const { ctx, routine, remove } = await interrupted();
  await remove();
  expect(await remaining(ctx, routine.id)).toBe(0);
});

test("the scheduler finds interrupted deletions and finishes the enqueued batch", async () => {
  const { ctx, routine } = await interrupted();
  const batches: unknown[] = [];
  ctx.automation.enqueue = async ({ input }) => {
    batches.push(input?.params);
    return {} as never;
  };
  await tick.run(ctx, {});
  expect(batches).toEqual([{ routineIds: [routine.id] }]);
  const worker = routineCommands.find((command) => command.id === "routines.dispatch-batch")!;
  await worker.run(ctx, batches[0] as never);
  expect(await remaining(ctx, routine.id)).toBe(0);
});
