import { expect, test } from "bun:test";
import { activityList, activityOpen, routinesList, uiCommandMap } from "./agent-ui";
import { agentIndex, runIndex } from "./indexes";
import { routineFixture } from "./routine.test-fixture";
import { routineCommands, tick } from "./routine-commands";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { loadOccurrence, occurrenceKey } from "./routine-store";
import { createRoutine, dispatchOccurrence, pauseRoutine, readRoutine, reconcileRoutine } from "./routines";
import { loadRun } from "./runs";
import { saveRecords } from "./storage";
import { projectStatusCheck } from "./supervisor-defaults";

async function setup() {
  const f = await routineFixture();
  const { ctx, agent } = f;
  await ctx.storage.records.defineIndexes([agentIndex, runIndex, routineIndex, occurrenceIndex]);
  const list = async () => (await routinesList.run(ctx, { agentId: agent.id })).items;
  const initial = await list();
  const routine = initial.find((item) => item.name === projectStatusCheck.name)!;
  const review = initial.find((item) => item.id !== routine.id)!;
  await uiCommandMap["routines.delete"].run(ctx, { routineId: review.id, expectedRevision: review.revision });
  const remove = (expectedRevision = routine.revision) =>
    uiCommandMap["routines.delete"].run(ctx, { routineId: routine.id, expectedRevision });
  return { ...f, list, routine, remove };
}

test("deleting a default routine clears its schedule and occurrence prompts but preserves Activity", async () => {
  const { ctx, agent, routine, receipts, list, remove } = await setup();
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
  const opened: unknown[] = [];
  ctx.navigation.open = (target) => {
    opened.push(target);
  };
  ctx.sessions.get = async (id) => ({ id, title: "Past task" }) as never;
  expect((await activityList.run(ctx, { agentId: agent.id })).items).toMatchObject([{ id: occurrence.runId }]);
  await activityOpen.run(ctx, { agentId: agent.id, itemId: occurrence.runId! });
  expect(opened).toMatchObject([{ resource: { type: "session", id: receipt.sessionId } }]);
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
  const { ctx, agent, routine, list, remove } = await setup();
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
  return { ctx, agent, routine, list, remove };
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
  const { ctx, agent, routine, list, remove } = await longHistory();
  const { records } = ctx.storage;
  const commit = records.commitIfCurrent;
  records.commitIfCurrent = async (group) => {
    await commit(group);
    throw new Error("Interrupted after first batch");
  };
  await expect(remove()).rejects.toThrow("Interrupted");
  records.commitIfCurrent = commit;
  expect(await list()).toMatchObject([{ id: routine.id, revision: routine.revision, deleting: true, enabled: false }]);
  const cli = routineCommands.find((command) => command.id === "routines.list")!;
  expect(await cli.run(ctx, { agentId: agent.id } as never)).toMatchObject({
    items: [{ id: routine.id, revision: routine.revision, deleting: true, enabled: false }],
  });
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
  const refreshes: unknown[] = [];
  const emit = ctx.events.emit.bind(ctx.events);
  ctx.events.emit = async (_event, _value, options) => {
    refreshes.push(options);
    return emit(_event, _value, options);
  };
  const batches: unknown[] = [];
  ctx.automation.enqueue = async ({ input }) => {
    batches.push(input?.params);
    return {} as never;
  };
  await tick.run(ctx, {});
  expect(batches).toEqual([{ routineIds: [routine.id] }]);
  const worker = routineCommands.find((command) => command.id === "routines.dispatch-batch")!;
  await worker.run(ctx, batches[0] as never);
  expect(refreshes).toMatchObject([{ refresh: { membership: true } }]);
  expect(await remaining(ctx, routine.id)).toBe(0);
});

test("a worker finishing the last batch during a foreground delete is a success", async () => {
  const { ctx, routine, remove } = await longHistory();
  const worker = routineCommands.find((command) => command.id === "routines.dispatch")!;
  const { records } = ctx.storage;
  const commit = records.commitIfCurrent;
  let commits = 0;
  records.commitIfCurrent = async (group) => {
    if (++commits === 2) await worker.run(ctx, { routineId: routine.id } as never);
    return commit(group);
  };
  expect(await remove()).toMatchObject({ deleted: true });
  expect(await remaining(ctx, routine.id)).toBe(0);
});

for (const command of ["ui.routines.list", "routines.list", "routines.history"]) {
  test(`${command} skips records deleted after the index read`, async () => {
    const { ctx, agent, routine, list, remove } = await setup();
    const other = await createRoutine(ctx, { ...projectStatusCheck, name: "Other", agentId: agent.id });
    const history = command === "routines.history";
    const { records } = ctx.storage;
    if (history) {
      const id = crypto.randomUUID();
      await saveRecords(ctx.storage, [
        {
          recordId: records.id(occurrenceKey(id)),
          replace: {
            id,
            routineId: routine.id,
            status: "completed",
            dueAt: new Date().toISOString(),
            revision: routine.revision,
          },
        },
      ]);
    }
    const query = records.query.bind(records);
    records.query = async (input) => {
      const page = await query(input);
      if (input.index === (history ? occurrenceIndex : routineIndex).name) {
        records.query = query;
        await remove();
      }
      return page;
    };
    if (command === "ui.routines.list") {
      expect(await list()).toMatchObject([{ id: other.id }]);
      return;
    }
    const cli = routineCommands.find((item) => item.id === command)!;
    expect(await cli.run(ctx, { agentId: agent.id, routineId: routine.id } as never)).toMatchObject({
      items: history ? [] : [{ id: other.id }],
    });
  });
}

test("shared projects retain routines and cannot begin deletion", async () => {
  const { ctx, remove, list } = await setup();
  ctx.account.projectSyncStatus = async () => ({ state: "synced", offlineReady: true }) as never;
  await expect(remove()).rejects.toThrow("local");
  expect(await list()).toMatchObject([{ enabled: true, canDelete: false }]);
});

test("enabling sync stops cleanup between batches and during scheduler recovery", async () => {
  const { ctx, remove, routine } = await longHistory();
  const { records } = ctx.storage;
  const commit = records.commitIfCurrent;
  records.commitIfCurrent = async (group) => {
    const saved = await commit(group);
    ctx.account.projectSyncStatus = async () => ({ state: "synced", offlineReady: true }) as never;
    return saved;
  };
  await expect(remove()).rejects.toThrow("local");
  const worker = routineCommands.find((command) => command.id === "routines.dispatch")!;
  await worker.run(ctx, { routineId: routine.id } as never);
  expect(await remaining(ctx, routine.id)).toBe(1);
});

test("sync starting during occurrence reads prevents the first destructive write", async () => {
  const { ctx, remove, routine } = await longHistory();
  const records = ctx.storage.records;
  const query = records.query.bind(records);
  records.query = async (input) => {
    const page = await query(input);
    if (input.index === occurrenceIndex.name)
      ctx.account.projectSyncStatus = async () => ({ state: "synced", offlineReady: true }) as never;
    return page;
  };
  await expect(remove()).rejects.toThrow("local");
  expect((await readRoutine(ctx, routine.id)).enabled).toBe(true);
});

test("a queued alert can distinguish a deleted routine from an unavailable lookup", async () => {
  const { ctx, routine, remove } = await setup();
  const lookup = (routineId: string) => uiCommandMap["routines.show"].run(ctx, { routineId });
  expect(await lookup(routine.id)).toMatchObject({ enabled: true, revision: routine.revision });
  await remove();
  expect(await lookup(routine.id)).toEqual({ id: routine.id, enabled: false, deleted: true });
  await expect(lookup(crypto.randomUUID())).rejects.toThrow("Routine not found");
});
