import { expect, test } from "bun:test";
import { routineFixture } from "./routine.test-fixture";
import { refreshRun, wakeAgent } from "./runs";

test("recovers a lost durable admission response without creating another request", async () => {
  const f = await routineFixture();
  f.loseResponse();
  const first = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "same", prompt: "Check work" });
  const repeated = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "same", prompt: "Check work" });
  expect(repeated.id).toBe(first.id);
  expect(repeated).toMatchObject({ status: "submitted", requestId: "r1", deviceId: "device" });
  expect(f.inputs).toHaveLength(1);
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
