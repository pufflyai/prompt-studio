import { expect, test } from "bun:test";
import { routineFixture } from "./routine.test-fixture";
import { nextOccurrence } from "./routine-config";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { loadRoutine, readRoutinePrompt } from "./routine-store";
import { cancelUpcoming, configureRoutine, dispatchOccurrence, pauseRoutine } from "./routines";
import { planOpening, projectStatusCheck, weeklyReview } from "./supervisor-defaults";

test("Monday follows the local calendar across daylight saving and UTC date boundaries", () => {
  expect(nextOccurrence("09:00", "Europe/Berlin", new Date("2026-03-23T08:00:00Z"), "weekly")).toBe(
    "2026-03-30T07:00:00.000Z",
  );
  expect(nextOccurrence("09:00", "Europe/Berlin", new Date("2026-10-19T07:00:00Z"), "weekly")).toBe(
    "2026-10-26T08:00:00.000Z",
  );
  expect(nextOccurrence("09:00", "Pacific/Auckland", new Date("2026-12-27T19:59:59Z"), "weekly")).toBe(
    "2026-12-27T20:00:00.000Z",
  );
});

test("weekly reviews and four-hour project checks have distinct slots on winter Mondays", () => {
  const after = new Date("2026-12-28T07:59:00Z");
  const check = nextOccurrence(projectStatusCheck.time, projectStatusCheck.timezone, after, projectStatusCheck.cadence);
  const review = nextOccurrence(weeklyReview.time, "Europe/Berlin", after, weeklyReview.cadence);
  expect(review).not.toBe(check);
});

test("a new Supervisor can skip a weekly review, pause, resume and run it manually", async () => {
  const { ctx, agent, inputs } = await routineFixture();
  await ctx.storage.records.defineIndexes([routineIndex, occurrenceIndex]);
  const { records } = await ctx.storage.records.query({ index: routineIndex.name, fields: ["id", "name"] });
  const entry = records.find(({ fields }) => fields.name === weeklyReview.name);
  const { routine, record } = await loadRoutine(ctx, String(entry?.fields.id));
  expect(routine).toMatchObject({ cadence: "weekly", time: "09:20", enabled: true, agentId: agent.id });
  expect(await readRoutinePrompt(ctx.storage, record.asset)).toBe(weeklyReview.prompt);
  const { nextDueAt } = await cancelUpcoming(ctx, agent.id, routine.id, routine.nextDueAt);
  expect(nextDueAt).toBe(nextOccurrence(routine.time, routine.timezone, new Date(routine.nextDueAt), "weekly"));
  const paused = await pauseRoutine(ctx, routine.id, routine.revision, false);
  const resumed = await pauseRoutine(ctx, routine.id, paused.revision, true);
  expect(resumed.nextDueAt).toBe(nextDueAt);
  await dispatchOccurrence(ctx, routine.id, new Date().toISOString(), { manual: true });
  expect(inputs[0]?.prompt).toBe(planOpening + weeklyReview.prompt);
});

test("weekly schedules accept a different local time without becoming daily", async () => {
  const { ctx } = await routineFixture();
  await ctx.storage.records.defineIndexes([routineIndex]);
  const { records } = await ctx.storage.records.query({ index: routineIndex.name, fields: ["id", "name"] });
  const entry = records.find(({ fields }) => fields.name === weeklyReview.name);
  const { routine } = await loadRoutine(ctx, String(entry?.fields.id));
  const changed = await configureRoutine(ctx, routine.id, routine.revision, {
    agentId: routine.agentId,
    time: "12:15",
    timezone: "UTC",
    prompt: "Check for stale instructions.",
  });
  expect(changed.cadence).toBe("weekly");
  expect(new Date(changed.nextDueAt).getUTCDay()).toBe(1);
  expect(changed.nextDueAt).toEndWith("T12:15:00.000Z");
});
