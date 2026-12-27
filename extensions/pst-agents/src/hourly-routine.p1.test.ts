import { expect, test } from "bun:test";
import { routineFixture } from "./routine.test-fixture";
import { tick } from "./routine-commands";
import { nextOccurrence } from "./routine-config";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { loadRoutine, readRoutinePrompt } from "./routine-store";
import { cancelUpcoming, configureRoutine, createRoutine, pauseRoutine } from "./routines";
import { saveRecords } from "./storage";
import { projectStatusCheck, supervisorInstructions } from "./supervisor-defaults";

test("legacy hourly checks advance one hour on the boundary and across a date change", () => {
  expect(nextOccurrence("00:00", "UTC", new Date("2026-12-31T23:00:00Z"), "hourly")).toBe("2027-01-01T00:00:00.000Z");
  expect(nextOccurrence("00:00", "UTC", new Date("2026-12-31T23:59:59Z"), "hourly")).toBe("2027-01-01T00:00:00.000Z");
});

test("new Supervisor gets a four-hour project check and skips survive edits and pause", async () => {
  const { ctx, agent } = await routineFixture();
  await ctx.storage.records.defineIndexes([routineIndex, occurrenceIndex]);
  const { records } = await ctx.storage.records.query({ index: routineIndex.name, fields: ["id", "name"] });
  expect(records).toHaveLength(2);
  const check = records.find(({ fields }) => fields.name === projectStatusCheck.name);
  const { routine, record } = await loadRoutine(ctx, String(check?.fields.id));
  expect(routine).toMatchObject({
    name: projectStatusCheck.name,
    cadence: "every-four-hours",
    enabled: true,
    overlap: "skip",
    agentId: agent.id,
  });
  expect(await readRoutinePrompt(ctx.storage, record.asset)).toBe(projectStatusCheck.prompt);
  const { nextDueAt } = await cancelUpcoming(ctx, agent.id, routine.id, routine.nextDueAt);
  expect(Date.parse(nextDueAt) - Date.parse(routine.nextDueAt)).toBe(14400000);
  await expect(
    configureRoutine(ctx, routine.id, routine.revision, {
      agentId: agent.id,
      time: "10:00",
      timezone: "UTC",
      prompt: "Triage blockers",
    }),
  ).rejects.toThrow("daily time");
  const edited = await configureRoutine(ctx, routine.id, routine.revision, {
    agentId: agent.id,
    time: routine.time,
    timezone: routine.timezone,
    prompt: "Triage blockers",
  });
  expect(edited).toMatchObject({ cadence: "every-four-hours", nextDueAt });
  const paused = await pauseRoutine(ctx, routine.id, edited.revision, false);
  const resumed = await pauseRoutine(ctx, routine.id, paused.revision, true);
  expect(resumed).toMatchObject({ cadence: "every-four-hours", enabled: true, nextDueAt });
});

test("one tick schedules all due pages and leaves the future scheduled check alone", async () => {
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

test("an existing hourly check switches to the next four-hour boundary without a duplicate", async () => {
  const { ctx, agent } = await routineFixture();
  const previous = await createRoutine(ctx, { ...projectStatusCheck, agentId: agent.id, cadence: "hourly" });
  const first = await cancelUpcoming(ctx, agent.id, previous.id, previous.nextDueAt);
  const second = await cancelUpcoming(ctx, agent.id, previous.id, first.nextDueAt);
  const changed = await configureRoutine(ctx, previous.id, previous.revision, {
    ...projectStatusCheck,
    agentId: agent.id,
  });
  expect(changed.nextDueAt >= second.nextDueAt).toBe(true);
  expect(changed.id).toBe(previous.id);
  expect(changed.cadence).toBe("every-four-hours");
  expect(Date.parse(changed.nextDueAt) % 14400000).toBe(0);
  expect(nextOccurrence("00:00", "UTC", new Date("2026-12-31T22:00:00Z"), changed.cadence)).toBe(
    "2027-01-01T00:00:00.000Z",
  );
});

test("returning to hourly checks keeps the first due time after a cancellation", async () => {
  const { ctx, agent } = await routineFixture();
  const routine = await createRoutine(ctx, { ...projectStatusCheck, agentId: agent.id });
  const { nextDueAt } = await cancelUpcoming(ctx, agent.id, routine.id, routine.nextDueAt);
  const hourly = await configureRoutine(ctx, routine.id, routine.revision, {
    ...projectStatusCheck,
    agentId: agent.id,
    cadence: "hourly",
  });
  expect(hourly.nextDueAt).toBe(nextDueAt);
  expect(
    Date.parse(nextOccurrence(hourly.time, hourly.timezone, new Date(nextDueAt), hourly.cadence)) -
      Date.parse(nextDueAt),
  ).toBe(3600000);
});

for (const [source, prompt] of [
  ["project check", projectStatusCheck.prompt],
  ["Supervisor", supervisorInstructions],
] as const) {
  const guidance = prompt.split("\n\n").find((section) => /Activity.*Slack/i.test(section));

  test(`${source} requires descriptive links for every resource in Activity and Slack updates`, () => {
    expect(guidance).toMatch(/verified clickable Markdown link/i);
    for (const resource of [/ticket/i, /pull request/i, /CI run/i, /session/i, /preview/i])
      expect(guidance).toMatch(resource);
    expect(guidance).toMatch(/link text.*plain words/i);
  });

  test(`${source} breaks progress into named work items instead of a paragraph of references`, () => {
    expect(guidance).toMatch(/one direct (?:lead )?sentence/i);
    expect(guidance).toMatch(/short bullets.*one work item (?:each|per bullet)/i);
    expect(guidance).toMatch(/name (?:each|every) work item in plain words/i);
    expect(guidance).toMatch(/never.*bare ticket IDs.*PR numbers.*unexplained shorthand/i);
    expect(guidance).toMatch(/never.*dense paragraph/i);
  });
}
