import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { routineFixture } from "./routine.test-fixture";
import { nextOccurrence } from "./routine-config";
import { createRoutine, dispatchOccurrence, readRoutine, reconcileRoutine } from "./routines";
import { AgentBusy, wakeAgent } from "./runs";
import { address } from "./storage";
import { planOpening } from "./supervisor-defaults";

async function fixture() {
  const f = await routineFixture();
  let processes = 0;
  f.ctx.process.spawn = () => {
    processes++;
    throw new Error("Prompt routines cannot run a process");
  };
  const routine = await createRoutine(f.ctx, {
    agentId: f.agent.id,
    name: "Review",
    time: "09:00",
    timezone: "Europe/Stockholm",
    overlap: "coalesce",
    prompt: "Review",
  });
  return { ...f, routine, processes: () => processes };
}

test("duplicates share admission and only exact completion settles a prompt occurrence", async () => {
  const f = await fixture();
  const first = await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  expect(f.inputs).toHaveLength(1);
  expect(f.processes()).toBe(0);
  expect((await readRoutine(f.ctx, f.routine.id)).successfulCheckpoint).toBeNull();
  await reconcileRoutine(f.ctx, f.routine.id);
  expect((await readRoutine(f.ctx, f.routine.id)).active).toBe(true);
  const receipt = [...f.receipts.values()][0];
  receipt.status = "completed";
  receipt.exitCause = "completed";
  await reconcileRoutine(f.ctx, f.routine.id);
  expect((await readRoutine(f.ctx, f.routine.id)).successfulCheckpoint).toBeNull();
  expect(first.runId).toBeTruthy();
});

test("coalesces at most one continuation and records cancellation without advancing checkpoint", async () => {
  const f = await fixture();
  await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  expect((await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-12T08:00:00.000Z", { manual: true })).status).toBe(
    "coalesced",
  );
  expect((await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-13T08:00:00.000Z", { manual: true })).status).toBe(
    "skipped",
  );
  const receipt = [...f.receipts.values()][0];
  receipt.status = "cancelled";
  receipt.exitCause = "user_stop";
  await reconcileRoutine(f.ctx, f.routine.id);
  expect(f.inputs).toHaveLength(2);
  expect((await readRoutine(f.ctx, f.routine.id)).successfulCheckpoint).toBeNull();
});

test("skips a missed offline occurrence and refuses an inactive assigned device", async () => {
  const f = await fixture();
  expect((await dispatchOccurrence(f.ctx, f.routine.id, "2020-12-11T08:00:00.000Z")).status).toBe("skipped");
  f.ctx.workspaces.getDevice = async () => ({ deviceId: "other", deviceName: "Other" });
  await expect(dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true })).rejects.toThrow();
  expect(f.inputs).toHaveLength(0);
});

test("uses UTC occurrence identities through IANA timezone DST transitions", () => {
  expect(nextOccurrence("02:30", "Europe/Stockholm", new Date("2026-03-29T00:00:00Z"))).toBe(
    "2026-03-30T00:30:00.000Z",
  );
  expect(nextOccurrence("02:30", "Europe/Stockholm", new Date("2026-10-25T00:31:00Z"))).toBe(
    "2026-10-25T01:30:00.000Z",
  );
});

test("recovers host admission after a lost response without resubmitting its frozen prompt", async () => {
  const f = await fixture();
  f.loseResponse();
  const first = await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  expect(first.status).toBe("ready");
  const reloaded: typeof import("./routines") = await import(`./routines.ts?worker=${crypto.randomUUID()}`);
  await reloaded.reconcileRoutine(f.ctx, f.routine.id);
  expect(f.inputs).toHaveLength(1);
  expect(f.processes()).toBe(0);
});

test("pausing before prompt admission cancels unsubmitted and coalesced work", async () => {
  const f = await fixture();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const read = f.ctx.storage.assets.read;
  f.ctx.storage.assets.read = async (asset) => {
    started.resolve();
    await release.promise;
    return read(asset);
  };
  const running = dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  await started.promise;
  const pending = await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-12T08:00:00.000Z", { manual: true });
  expect(pending.status).toBe("coalesced");
  const { pauseRoutine } = await import("./routines");
  await pauseRoutine(f.ctx, f.routine.id, f.routine.revision, false);
  release.resolve();
  expect((await running).status).toBe("cancelled");
  expect(f.inputs).toHaveLength(0);
  expect(
    (await f.ctx.storage.records.get(address(f.ctx.storage.records, `occurrence:${pending.id}`)))!.value,
  ).toMatchObject({
    status: "cancelled",
  });
  expect(f.processes()).toBe(0);
});

test("a completed pause fences a suspended host admission without starting a request", async () => {
  const f = await fixture();
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async (input) => {
    held.resolve();
    await release.promise;
    return submit(input);
  };
  const running = dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  await held.promise;
  const { pauseRoutine } = await import("./routines");
  await pauseRoutine(f.ctx, f.routine.id, f.routine.revision, false);
  release.resolve();
  expect((await running).status).toBe("failed");
  expect(f.inputs).toHaveLength(0);
  expect(f.receipts.size).toBe(0);
  expect(f.processes()).toBe(0);
  await reconcileRoutine(f.ctx, f.routine.id);
  expect(await readRoutine(f.ctx, f.routine.id)).toMatchObject({ enabled: false, active: false });
});

test("an unaccepted saved routine intent cannot resume after pause changes its frozen revision", async () => {
  const f = await fixture();
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async () => {
    throw new Error("Interrupted before host admission");
  };
  const occurrence = await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  expect(occurrence.status).toBe("ready");
  const { pauseRoutine } = await import("./routines");
  const paused = await pauseRoutine(f.ctx, f.routine.id, f.routine.revision, false);
  await pauseRoutine(f.ctx, f.routine.id, paused.revision, true);
  f.ctx.sessions.submissions.submit = submit;
  const { wakeAgent } = await import("./runs");
  expect(
    await wakeAgent(f.ctx, { agentId: f.agent.id, key: `routine:${occurrence.id}`, prompt: "Review" }),
  ).toMatchObject({ status: "refused" });
  expect(f.inputs).toHaveLength(0);
});

test("a delayed reconciliation cannot clear a newer running occurrence", async () => {
  const f = await fixture();
  const first = await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  const receipt = [...f.receipts.values()][0];
  receipt.status = "completed";
  receipt.exitCause = "completed";
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let hold = true;
  f.ctx.events.emit = async () => {
    const record = await f.ctx.storage.records.get(address(f.ctx.storage.records, `occurrence:${first.id}`));
    if (hold && (record!.value as { status: string }).status === "completed") {
      hold = false;
      held.resolve();
      await release.promise;
    }
    return { delivered: 1 };
  };
  const oldReconcile = reconcileRoutine(f.ctx, f.routine.id);
  await held.promise;
  await reconcileRoutine(f.ctx, f.routine.id);
  const next = await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-12T08:00:00.000Z", { manual: true });
  release.resolve();
  await oldReconcile;
  expect(await readRoutine(f.ctx, f.routine.id)).toMatchObject({ active: true, activeOccurrenceId: next.id });
});

test("a proven admission refusal fails its occurrence and releases the routine for a later attempt", async () => {
  const f = await fixture();
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async () => {
    const error = new Error("Harness unavailable");
    error.name = "SessionCreateRefused";
    throw error;
  };
  const refused = await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  expect(refused).toMatchObject({ status: "failed", reason: "Harness unavailable" });
  await reconcileRoutine(f.ctx, f.routine.id);
  expect(await readRoutine(f.ctx, f.routine.id)).toMatchObject({
    active: false,
    activeOccurrenceId: null,
    successfulCheckpoint: null,
  });
  f.ctx.sessions.submissions.submit = submit;
  expect((await dispatchOccurrence(f.ctx, f.routine.id, "2026-12-12T08:00:00.000Z", { manual: true })).status).toBe(
    "submitted",
  );
});

test("Off skips new scheduled and manual prompt occurrences without admission or checkpoint changes", async () => {
  const f = await fixture();
  const { setAgentEnabled, showAgentState } = await import("./agent-state");
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  for (const manual of [true, false]) {
    const due = new Date(Math.floor(Date.now() / 60_000) * 60_000 + (manual ? 0 : 1)).toISOString();
    const occurrence = await dispatchOccurrence(f.ctx, f.routine.id, due, { manual });
    expect(occurrence).toMatchObject({ status: "skipped", reason: "agent_off" });
  }
  expect(f.processes()).toBe(0);
  expect(f.inputs).toHaveLength(0);
  expect((await readRoutine(f.ctx, f.routine.id)).successfulCheckpoint).toBeNull();
});

test("routine tasks retain configured bytes after the opening instruction", async () => {
  const f = await fixture();
  const task = "  Review\r\nwork  \n";
  const routine = await createRoutine(f.ctx, {
    agentId: f.agent.id,
    name: "Verbatim",
    time: "09:00",
    timezone: "UTC",
    overlap: "skip",
    prompt: task,
  });
  await dispatchOccurrence(f.ctx, routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  expect(f.inputs[0]?.prompt).toBe(planOpening + task);
});

test("accepted legacy checkpoint recovery survives a lost occurrence link and a fresh generation while Off", async () => {
  const f = await fixture();
  const commit = f.ctx.storage.records.commit;
  let interrupt = true;
  f.ctx.storage.records.commit = async (group) => {
    if (
      interrupt &&
      group.edits.some((edit) => {
        if (!("replace" in edit)) return false;
        const value = edit.replace;
        return (
          value &&
          typeof value === "object" &&
          !Array.isArray(value) &&
          value.routineId === f.routine.id &&
          typeof value.runId === "string"
        );
      })
    ) {
      interrupt = false;
      throw new Error("Interrupted before occurrence link");
    }
    return commit(group);
  };
  await expect(dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true })).rejects.toThrow(
    "Interrupted before occurrence link",
  );
  f.ctx.storage.records.commit = commit;
  const receipt = [...f.receipts.values()][0];
  receipt.status = "completed";
  receipt.exitCause = "completed";
  const { setAgentEnabled, showAgentState } = await import("./agent-state");
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);
  const { pauseRoutine } = await import("./routines");
  await pauseRoutine(f.ctx, f.routine.id, f.routine.revision, false);
  const active = (await readRoutine(f.ctx, f.routine.id)).activeOccurrenceId!;
  // Earlier accepted work can retain its historical checkpoint candidate; no new check runs.
  await f.ctx.storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: [
      {
        id: address(f.ctx.storage.records, `occurrence:${active}`),
        kind: "routine-occurrences",
        set: { "/checkpointCandidate": "cursor-2" },
      },
    ],
  });
  f.ctx.storage.assets.read = async () => {
    throw new Error("Accepted receipt recovery must not read the routine payload");
  };
  // Bun aliases query-string imports; a separate module file gives recovery fresh local state.
  const directory = await mkdtemp(join(tmpdir(), "pstdio-routine-generation-"));
  try {
    const source = await Bun.file(new URL("./routine-execution.ts", import.meta.url)).text();
    const modulePath = join(directory, "execution.ts");
    await writeFile(
      modulePath,
      source.replace(
        /from "(\.\/[^"]+)"/g,
        (_match, relative: string) => `from "${new URL(`${relative}.ts`, import.meta.url).href}"`,
      ),
    );
    const recovered = await import(pathToFileURL(modulePath).href);
    const original = await import("./routine-execution");
    expect(recovered.executeOccurrence).not.toBe(original.executeOccurrence);
    expect(await recovered.executeOccurrence({ ...f.ctx }, active)).toMatchObject({ status: "submitted" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  await reconcileRoutine(f.ctx, f.routine.id);
  expect(await readRoutine(f.ctx, f.routine.id)).toMatchObject({ successfulCheckpoint: "cursor-2", active: false });
  expect(f.inputs).toHaveLength(1);
  expect(f.processes()).toBe(0);
});

test("a routine with Skip does not replay a missed wake after a manual task ends", async () => {
  const f = await fixture();
  const routine = await createRoutine(f.ctx, {
    agentId: f.agent.id,
    name: "Skip a busy Supervisor",
    time: "09:00",
    timezone: "UTC",
    overlap: "skip",
    prompt: "Scheduled test",
  });
  await wakeAgent(f.ctx, { agentId: f.agent.id, key: "busy", prompt: "Manual test" });
  const occurrence = await dispatchOccurrence(f.ctx, routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  expect(occurrence).toMatchObject({ status: "skipped", reason: "active_request" });
  for (const receipt of f.receipts.values()) receipt.status = "completed";
  await reconcileRoutine(f.ctx, routine.id);
  expect(f.inputs.map((input) => input.prompt)).toEqual(["Manual test"].map((text) => planOpening + text));
});

test("a person can start another thread and reply to the first while Supervisor works", async () => {
  const f = await fixture();
  const agentId = f.agent.id;
  const first = await wakeAgent(f.ctx, { agentId, key: "first", prompt: "Start the ticket" });
  const second = await wakeAgent(f.ctx, { agentId, key: "second", prompt: "What is the state of S-71?" });
  expect(second).toMatchObject({ status: "submitted", previousRunId: first.id });
  expect(second.sessionId).not.toBe(first.sessionId);
  const reply = await wakeAgent(f.ctx, { agentId, key: "reply", prompt: "Also open a PR", threadId: first.id });
  expect(reply).toMatchObject({ status: "submitted", sessionId: first.sessionId, previousRunId: second.id });
  expect(f.inputs.map(({ prompt, target }) => [prompt, target.kind === "existing" ? target.sessionId : "new"])).toEqual(
    [
      [`${planOpening}Start the ticket`, "new"],
      [`${planOpening}What is the state of S-71?`, "new"],
      [`${planOpening}Also open a PR`, first.sessionId!],
    ],
  );
});

test("a routine with Skip waits for a thread that finished after another thread started", async () => {
  const f = await fixture();
  const routine = await createRoutine(f.ctx, {
    agentId: f.agent.id,
    name: "Skip a busy Supervisor",
    time: "09:00",
    timezone: "UTC",
    overlap: "skip",
    prompt: "Scheduled test",
  });
  await wakeAgent(f.ctx, { agentId: f.agent.id, key: "first", prompt: "Long task" });
  const second = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "second", prompt: "Quick question" });
  f.receipts.get(second.admissionKey!)!.status = "completed";
  const occurrence = await dispatchOccurrence(f.ctx, routine.id, "2026-12-11T08:00:00.000Z", { manual: true });
  expect(occurrence).toMatchObject({ status: "skipped", reason: "active_request" });
  expect(f.inputs.map((input) => input.prompt)).toEqual([`${planOpening}Long task`, `${planOpening}Quick question`]);
});

test("each routine continues its own session for eight admitted checks and preserves admission guards", async () => {
  const f = await fixture();
  for (let n = 0; n < 10; n++) {
    const due = new Date(Date.UTC(2026, 11, 1 + n)).toISOString();
    if (n === 2) f.loseResponse();
    await dispatchOccurrence(f.ctx, f.routine.id, due, { manual: true });
    await dispatchOccurrence(f.ctx, f.routine.id, due, { manual: true });
    const receipt = [...f.receipts.values()][n]!;
    receipt.status = "completed";
    receipt.exitCause = "completed";
    await reconcileRoutine(f.ctx, f.routine.id);
    await reconcileRoutine(f.ctx, f.routine.id);
  }
  expect(f.inputs).toHaveLength(10);
  expect([...f.receipts.values()].map((r) => r.sessionId)).toEqual([...Array(8).fill("s1"), "s9", "s9"]);
  expect(f.inputs.every((input) => input.preconditions?.length === 1)).toBe(true);
  expect(f.inputs[1]?.target).toMatchObject({ kind: "existing", expectedRun: { status: "completed" } });
  expect(f.workspaces).toHaveLength(2);
});

test("four-hour checks advance on UTC boundaries", () => {
  expect(nextOccurrence("00:00", "UTC", new Date("2026-12-15T12:00:00Z"), "every-four-hours")).toBe(
    "2026-12-15T16:00:00.000Z",
  );
});

test("routine conversations stay separate and rotate when approved instructions change or the session is archived", async () => {
  const f = await fixture();
  const other = await createRoutine(f.ctx, { agentId: f.agent.id, time: "10:00", timezone: "UTC", prompt: "Other" });
  const check = async (id: string, day: number) => {
    await dispatchOccurrence(f.ctx, id, new Date(Date.UTC(2026, 11, day)).toISOString(), { manual: true });
    const receipt = [...f.receipts.values()].at(-1)!;
    receipt.status = "completed";
    receipt.exitCause = "completed";
    await reconcileRoutine(f.ctx, id);
    return receipt.sessionId;
  };
  const initial = await check(f.routine.id, 1);
  expect(await check(other.id, 1)).not.toBe(initial);
  expect(await check(f.routine.id, 2)).toBe(initial);
  const { updateIdentity } = await import("./profiles");
  await updateIdentity(f.ctx, f.agent.id, f.agent.identityRevision, "Delegate engineering work");
  const changed = await check(f.routine.id, 3);
  expect(changed).not.toBe(initial);
  const get = f.ctx.sessions.get;
  f.ctx.sessions.get = async (id) => ({ ...(await get(id))!, agent: "other-harness" });
  const switched = await check(f.routine.id, 4);
  expect(switched).not.toBe(changed);
  f.ctx.sessions.get = async (id) => ({ ...(await get(id))!, archived: true });
  expect(await check(f.routine.id, 5)).not.toBe(switched);
});

test("overlapping manual starts cannot invalidate an earlier workspace admission", async () => {
  const f = await fixture();
  const agentId = f.agent.id;
  const create = f.ctx.workspaces.create;
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  f.ctx.workspaces.create = async (input) => {
    entered.resolve();
    await resume.promise;
    return create(input);
  };
  const first = wakeAgent(f.ctx, { agentId, key: "a", prompt: "A" });
  await entered.promise;
  const second = wakeAgent(f.ctx, { agentId, key: "b", prompt: "B" });
  await Bun.sleep(20);
  resume.resolve();
  expect((await Promise.all([first, second])).map((run) => run.status)).toEqual(["submitted", "submitted"]);
  expect(f.inputs.map((input) => input.prompt).sort()).toEqual([`${planOpening}A`, `${planOpening}B`]);
});

test("finishing a reply on B keeps a routine waiting for earlier work on A", async () => {
  const f = await fixture();
  const agentId = f.agent.id;
  await wakeAgent(f.ctx, { agentId, key: "a", prompt: "A" });
  const b = await wakeAgent(f.ctx, { agentId, key: "b", prompt: "B" });
  const reply = await wakeAgent(f.ctx, { agentId, key: "reply", prompt: "More", threadId: b.id });
  f.receipts.get(b.admissionKey!)!.status = "completed";
  f.receipts.get(reply.admissionKey!)!.status = "completed";
  await expect(
    dispatchOccurrence(f.ctx, f.routine.id, "2026-12-11T08:00:00.000Z", { manual: true }),
  ).rejects.toBeInstanceOf(AgentBusy);
  expect(f.inputs).toHaveLength(3);
});
