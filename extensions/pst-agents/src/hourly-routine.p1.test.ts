import { expect, test } from "bun:test";
import { routineFixture } from "./routine.test-fixture";
import { tick } from "./routine-commands";
import { nextOccurrence } from "./routine-config";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { loadRoutine, readRoutinePrompt } from "./routine-store";
import { cancelUpcoming, configureRoutine, pauseRoutine } from "./routines";
import { saveRecords } from "./storage";
import { projectStatusCheck } from "./supervisor-defaults";

test("the project check advances one hour on the boundary and across a date change", () => {
  expect(nextOccurrence("00:00", "UTC", new Date("2026-12-31T23:00:00Z"), "hourly")).toBe("2027-01-01T00:00:00.000Z");
  expect(nextOccurrence("00:00", "UTC", new Date("2026-12-31T23:59:59Z"), "hourly")).toBe("2027-01-01T00:00:00.000Z");
});

test("new Supervisor gets one hourly routine and skips survive edits and pause", async () => {
  const { ctx, agent } = await routineFixture();
  await ctx.storage.records.defineIndexes([routineIndex, occurrenceIndex]);
  const { records } = await ctx.storage.records.query({ index: routineIndex.name, fields: ["id"] });
  expect(records).toHaveLength(1);
  const { routine, record } = await loadRoutine(ctx, String(records[0]!.fields.id));
  expect(routine).toMatchObject({
    name: projectStatusCheck.name,
    cadence: "hourly",
    enabled: true,
    overlap: "skip",
    agentId: agent.id,
  });
  expect(await readRoutinePrompt(ctx.storage, record.asset)).toBe(projectStatusCheck.prompt);
  const { nextDueAt } = await cancelUpcoming(ctx, agent.id, routine.id, routine.nextDueAt);
  expect(Date.parse(nextDueAt) - Date.parse(routine.nextDueAt)).toBe(3600000);
  await expect(
    configureRoutine(ctx, routine.id, routine.revision, {
      agentId: agent.id,
      time: "10:00",
      timezone: "UTC",
      prompt: "Triage blockers",
    }),
  ).rejects.toThrow("hourly routine");
  const edited = await configureRoutine(ctx, routine.id, routine.revision, {
    agentId: agent.id,
    time: routine.time,
    timezone: routine.timezone,
    prompt: "Triage blockers",
  });
  expect(edited).toMatchObject({ cadence: "hourly", nextDueAt });
  const paused = await pauseRoutine(ctx, routine.id, edited.revision, false);
  const resumed = await pauseRoutine(ctx, routine.id, paused.revision, true);
  expect(resumed).toMatchObject({ cadence: "hourly", enabled: true, nextDueAt });
});

test("one tick schedules all due pages and leaves the future hourly check alone", async () => {
  const { ctx } = await routineFixture();
  const { storage } = ctx;
  await storage.records.defineIndexes([routineIndex, occurrenceIndex]);
  const ids = Array.from({ length: 61 }, (_, i) => `due-${i}`);
  for (const id of ids) {
    await saveRecords(storage, [
      {
        recordId: storage.records.id(`routine:${id}`),
        replace: { id, deviceId: "device", enabled: true, active: false, nextDueAt: "2020-01-01T00:00:00.000Z" },
      },
    ]);
  }
  const enqueued: string[] = [];
  let admissions = 0;
  ctx.automation.enqueue = async ({ input }) => {
    if (++admissions > 60) throw new Error("Automation rate limit exceeded");
    const batch = input?.params?.routineIds;
    if (!Array.isArray(batch)) throw new Error("Expected a routine batch");
    enqueued.push(...batch);
    return {} as never;
  };
  expect(await tick.run(ctx, {})).toEqual({ dispatched: 61, moreDue: false });
  expect(admissions).toBe(7);
  expect(enqueued.sort()).toEqual(ids.sort());
});
