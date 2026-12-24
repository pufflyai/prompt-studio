import { expect, test } from "bun:test";
import { routineFixture } from "./routine.test-fixture";
import { wakeAgent } from "./runs";
import { runKey, saveRecords } from "./storage";

for (const expired of [true, false]) {
  test(`deletion before refresh lets another task start after receipt expiry = ${expired}`, async () => {
    const f = await routineFixture();
    const task = { agentId: f.agent.id, key: "first", prompt: "Review" };
    const first = await wakeAgent(f.ctx, task);
    const get = f.ctx.sessions.submissions.get;
    f.ctx.sessions.submissions.get = async (input) => {
      if (input.key !== first.admissionKey) return get(input);
      if (expired) throw new Error("expired_submission_key");
      return null;
    };
    f.ctx.sessions.get = async () => null;
    expect((await wakeAgent(f.ctx, { ...task, key: "next" })).requestId).toBe("r2");
    expect(f.inputs).toHaveLength(2);
  });
}
test("an erased task key cannot replace the active run", async () => {
  const f = await routineFixture();
  const task = { agentId: f.agent.id, key: "first", prompt: "Review" };
  const run = await wakeAgent(f.ctx, task);
  const { records } = f.ctx.storage;
  const saved = await records.read(records.id(runKey(run.id)));
  await saveRecords(f.ctx.storage, [{ recordId: saved.recordId, expectedRevision: saved.revision, deleted: true }]);
  await expect(wakeAgent(f.ctx, task)).rejects.toThrow("key was erased");
  expect(f.inputs).toHaveLength(1);
});
