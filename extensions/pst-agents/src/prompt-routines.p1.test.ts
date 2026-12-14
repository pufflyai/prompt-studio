import { expect, test } from "bun:test";
import { routineFixture } from "./routine.test-fixture";
import { configure, create } from "./routine-commands";
import { executeOccurrence } from "./routine-execution";
import { occurrenceIndex, routineIndex } from "./routine-indexes";
import { loadRoutine, occurrenceKey, readRoutinePrompt, routineKey } from "./routine-store";
import { configureRoutine, createRoutine, dispatchOccurrence } from "./routines";
import { readMarkdown, saveRecords, stageMarkdown } from "./storage";
import { projectStatusActivityPrompt, projectStatusCheck } from "./supervisor-defaults";

const task = "  Review this e\u0301xample.\r\n  Keep these bytes.\t\n";
async function fixture() {
  const f = await routineFixture();
  await f.ctx.storage.records.defineIndexes([routineIndex, occurrenceIndex]);
  let processes = 0;
  f.ctx.process.spawn = () => {
    processes++;
    throw new Error("Routines must not execute a shell check");
  };
  return { ...f, processes: () => processes };
}

test("a routine needs only its prompt and schedule, submits exact bytes and never invokes a process", async () => {
  const f = await fixture();
  const routine = await createRoutine(f.ctx, { ...projectStatusCheck, agentId: f.agent.id, prompt: task });
  const occurrence = await dispatchOccurrence(f.ctx, routine.id, "2026-12-11T09:00:00.000Z", { manual: true });
  expect(occurrence.status).toBe("submitted");
  expect(f.inputs[0]?.prompt).toBe(task);
  expect(f.processes()).toBe(0);
  const { record } = await loadRoutine(f.ctx, routine.id);
  expect(JSON.parse(await readMarkdown(f.ctx.storage, record.asset))).toEqual({ prompt: task });
});

const previousHourlyPrompt =
  "Review the workplan, blocked or stale tickets, unfinished sessions, pull requests and CI since the last check. Take the next safe steps to unblock work, resume stalled tasks and verify progress. Update the relevant records. Escalate only critical blockers that still require the user after your attempts.";
const previousTwoHourPrompt =
  'Review the workplan, tickets, sessions, pull requests and CI. Resolve what you can safely and record progress in the workplan. If you need input, choose the most time-sensitive unresolved issue. Explain its impact briefly and ask one concrete question. Leave other issues for later checks. If nothing needs attention, give a short status update. Decide yourself whether anything is urgent enough to message the approved Channels destination. Write that message for the channel audience, without secrets or private context. Do not repeat an unchanged alert. Return a JSON object with "activity" containing your reply and "channel" containing your chosen message or null. Do not send separately.';

for (const { cadence, previousPrompt, expectedPrompt } of [
  { cadence: "hourly", previousPrompt: previousHourlyPrompt, expectedPrompt: projectStatusActivityPrompt },
  { cadence: "every-two-hours", previousPrompt: previousTwoHourPrompt, expectedPrompt: projectStatusCheck.prompt },
] as const) {
  test(`a saved default ${cadence} project check uses current guidance on its next wake`, async () => {
    const f = await fixture();
    const routine = await createRoutine(f.ctx, {
      ...projectStatusCheck,
      agentId: f.agent.id,
      cadence,
      prompt: previousPrompt,
    });
    const { record } = await loadRoutine(f.ctx, routine.id);
    const dueAt = "2026-12-11T09:00:00.000Z";
    const [occurrence, duplicate] = await Promise.all([
      dispatchOccurrence(f.ctx, routine.id, dueAt, { manual: true }),
      dispatchOccurrence(f.ctx, routine.id, dueAt, { manual: true }),
    ]);
    expect(occurrence.id).toBe(duplicate.id);
    expect(f.inputs).toHaveLength(1);
    expect(f.inputs[0]?.prompt).toBe(expectedPrompt);
    const current = await loadRoutine(f.ctx, routine.id);
    expect(current.routine).toMatchObject({ cadence, nextDueAt: routine.nextDueAt, revision: occurrence.revision });
    expect(current.routine.revision).not.toBe(routine.revision);
    expect(await readRoutinePrompt(f.ctx.storage, current.record.asset)).toBe(expectedPrompt);
    expect(await readRoutinePrompt(f.ctx.storage, record.asset)).toBe(previousPrompt);
  });
}

for (const status of ["checking", "ready"] as const) {
  test(`legacy ${status} occurrence ignores its saved executable and preserves its frozen payload`, async () => {
    const f = await fixture();
    const id = `legacy-${status}`;
    const revision = "legacy-configuration";
    const frozen = JSON.stringify({
      prompt: task,
      check: { command: ["must-not-run"], timeoutMs: 100 },
      ...(status === "ready" ? { result: { wakeAgent: true, context: "historical data" } } : {}),
    });
    const asset = await stageMarkdown(f.ctx.storage, frozen);
    await saveRecords(f.ctx.storage, [
      {
        recordId: f.ctx.storage.records.id(routineKey(id)),
        replace: {
          id,
          agentId: f.agent.id,
          name: "Legacy routine",
          time: "09:00",
          timezone: "UTC",
          overlap: "skip",
          deviceId: f.agent.deviceId,
          revision,
          enabled: true,
          nextDueAt: "2026-12-12T09:00:00.000Z",
          lastEvaluatedAt: null,
          successfulCheckpoint: "prior-checkpoint",
          activeOccurrenceId: id,
          pendingOccurrenceId: null,
          active: true,
        },
        asset,
      },
      {
        recordId: f.ctx.storage.records.id(occurrenceKey(id)),
        replace: { id, routineId: id, revision, dueAt: "2026-12-11T09:00:00.000Z", status },
        asset,
      },
    ]);
    expect((await executeOccurrence(f.ctx, id)).status).toBe("submitted");
    expect(f.inputs[0]?.prompt).toBe(task);
    expect(f.processes()).toBe(0);
    expect(await readMarkdown(f.ctx.storage, asset)).toBe(frozen);
    expect((await loadRoutine(f.ctx, id)).routine).toMatchObject({
      revision,
      successfulCheckpoint: "prior-checkpoint",
    });
  });
}

test("configuration saves a fresh prompt revision without modifying an older frozen asset", async () => {
  const f = await fixture();
  const routine = await createRoutine(f.ctx, {
    agentId: f.agent.id,
    name: "Saved name",
    overlap: "coalesce",
    time: "09:00",
    timezone: "UTC",
    prompt: task,
  });
  const old = await loadRoutine(f.ctx, routine.id);
  const nextTask = "\tA new prompt\r\n ";
  const updated = await configureRoutine(f.ctx, routine.id, routine.revision, {
    agentId: f.agent.id,
    time: "10:00",
    timezone: "UTC",
    prompt: nextTask,
  });
  expect(updated).toMatchObject({ name: "Saved name", overlap: "coalesce" });
  expect(updated.revision).not.toBe(routine.revision);
  expect(JSON.parse(await readMarkdown(f.ctx.storage, old.record.asset))).toEqual({ prompt: task });
  expect(JSON.parse(await readMarkdown(f.ctx.storage, (await loadRoutine(f.ctx, routine.id)).record.asset))).toEqual({
    prompt: nextTask,
  });
  await dispatchOccurrence(f.ctx, routine.id, "2026-12-11T10:00:00.000Z", { manual: true });
  expect(f.inputs[0]?.prompt).toBe(nextTask);
  expect(f.processes()).toBe(0);
});

test("the public create and flat configure commands accept Markdown prompt and schedule without executable JSON", async () => {
  const f = await fixture();
  const routine = await create.run(f.ctx, { agentId: f.agent.id, time: "09:00", timezone: "UTC", prompt: task });
  const nextTask = "\tEdited prompt\r\n ";
  const updated = await configure.run(f.ctx, {
    routineId: routine.id,
    expectedRevision: routine.revision,
    time: "10:00",
    timezone: "UTC",
    prompt: nextTask,
  });
  expect(updated.name).toBe("Routine");
  expect(updated.overlap).toBe("skip");
  await dispatchOccurrence(f.ctx, routine.id, "2026-12-11T10:00:00.000Z", { manual: true });
  expect(f.inputs[0]?.prompt).toBe(nextTask);
  expect(f.processes()).toBe(0);
});

test("new configuration refuses executable-check input without saving a routine", async () => {
  const f = await fixture();
  await expect(
    createRoutine(f.ctx, {
      agentId: f.agent.id,
      time: "09:00",
      timezone: "UTC",
      prompt: task,
      check: { command: ["not-supported"] },
    } as never),
  ).rejects.toThrow();
  expect(
    (await f.ctx.storage.records.query({ index: "routines", fields: ["name"] })).records.map((row) => row.fields.name),
  ).toEqual(["Check project status"]);
  expect(f.processes()).toBe(0);
});
