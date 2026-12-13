import { expect, test } from "bun:test";
import { routineFixture } from "./routine.test-fixture";
import { refreshRun, retrySavedRun, wakeAgent } from "./runs";

test("recovers a lost durable admission response without creating another request", async () => {
  const f = await routineFixture();
  f.loseResponse();
  const first = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "same", prompt: "Check work" });
  const repeated = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "same", prompt: "Check work" });
  expect(repeated.id).toBe(first.id);
  expect(repeated).toMatchObject({ status: "submitted", requestId: "r1", deviceId: "device" });
  expect(f.inputs).toHaveLength(1);
  expect(f.workspaces).toEqual([repeated.contextWorkspaceId!]);
  expect(f.inputs[0]?.target).toMatchObject({ workspaceId: repeated.contextWorkspaceId });
  await expect(wakeAgent(f.ctx, { agentId: f.agent.id, key: "same", prompt: "Other work" })).rejects.toThrow();
});

test("reads terminal evidence for the exact request rather than the latest session", async () => {
  const f = await routineFixture();
  const first = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "one", prompt: "Check work" });
  expect(await refreshRun(f.ctx, first.id)).toMatchObject({ requestStatus: "running" });
  await expect(wakeAgent(f.ctx, { agentId: f.agent.id, key: "two", prompt: "More work" })).rejects.toThrow();
  const receipt = [...f.receipts.values()][0];
  receipt.status = "completed";
  receipt.exitCause = "completed";
  expect(await refreshRun(f.ctx, first.id)).toMatchObject({ requestStatus: "completed", exitCause: "completed" });
  await wakeAgent(f.ctx, { agentId: f.agent.id, key: "two", prompt: "More work" });
  expect(f.inputs).toHaveLength(2);
});

test("records a host-proven pre-admission refusal and permits a fresh wake after repair", async () => {
  const f = await routineFixture();
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async () => {
    const error = new Error("Enable the configured harness.");
    error.name = "SessionCreateRefused";
    throw error;
  };
  const request = { agentId: f.agent.id, key: "refused", prompt: "Check" };
  const refused = await wakeAgent(f.ctx, request);
  expect(refused).toMatchObject({ status: "refused", reason: "Enable the configured harness." });
  f.ctx.sessions.submissions.submit = submit;
  expect((await wakeAgent(f.ctx, request)).status).toBe("refused");
  expect((await wakeAgent(f.ctx, { ...request, key: "repaired" })).status).toBe("submitted");
});

test("retains established terminal evidence after the host session is deleted", async () => {
  const f = await routineFixture();
  const first = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "first", prompt: "Check" });
  const receipt = [...f.receipts.values()][0];
  receipt.status = "completed";
  receipt.exitCause = "completed";
  await refreshRun(f.ctx, first.id);
  const get = f.ctx.sessions.submissions.get;
  f.ctx.sessions.submissions.get = async (input) => {
    if (input.key === receipt.key) throw new Error("expired_submission_key");
    return get(input);
  };
  expect((await wakeAgent(f.ctx, { agentId: f.agent.id, key: "second", prompt: "Next" })).status).toBe("submitted");
});

test("same-key callers share one outstanding admission and a refusal cannot outlive another attempt", async () => {
  const f = await routineFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let submissions = 0;
  f.ctx.sessions.submissions.submit = async () => {
    submissions++;
    entered.resolve();
    await release.promise;
    const error = new Error("Harness temporarily unavailable");
    error.name = "SessionCreateRefused";
    throw error;
  };
  const request = { agentId: f.agent.id, key: "same-race", prompt: "Check" };
  const first = wakeAgent(f.ctx, request);
  await entered.promise;
  const second = wakeAgent(f.ctx, request);
  await Promise.resolve();
  await expect(wakeAgent(f.ctx, { ...request, key: "different" })).rejects.toThrow();
  release.resolve();
  const results = await Promise.all([first, second]);
  expect(submissions).toBe(1);
  expect(results.map((run) => run.status)).toEqual(["refused", "refused"]);
});

test("retry recovers the stored task and reuses the run folder after a lost request", async () => {
  const f = await routineFixture();
  const submit = f.ctx.sessions.submissions.submit;
  const observed: string[] = [];
  f.ctx.sessions.submissions.submit = async (input) => {
    if (input.target.kind === "new") observed.push(input.target.workspaceId);
    if (observed.length === 1) throw new Error("Transport disconnected before admission");
    return submit(input);
  };
  const saved = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "recover", prompt: "  Keep these words.  " });
  expect(saved.status).toBe("uncertain");
  const recovered = await retrySavedRun(f.ctx, saved.id, "manual");
  expect(recovered).toMatchObject({ status: "submitted", requestId: "r1" });
  expect(observed).toEqual([saved.contextWorkspaceId!, saved.contextWorkspaceId!]);
  expect(f.inputs[0]?.prompt).toBe("  Keep these words.  ");
  expect(f.workspaces).toHaveLength(1);
});

test("replaying a run cannot submit it again after receipt expiration", async () => {
  const f = await routineFixture();
  const request = { agentId: f.agent.id, key: "remember", prompt: "Check work" };
  const original = await wakeAgent(f.ctx, request);
  f.receipts.clear();
  expect(await wakeAgent(f.ctx, request)).toMatchObject({ requestId: original.requestId });
  expect(f.inputs).toHaveLength(1);
});
