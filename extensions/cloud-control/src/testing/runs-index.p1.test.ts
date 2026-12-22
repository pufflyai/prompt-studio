import { expect, test } from "bun:test";
import { cloudSlot, writeCloud } from "../cloud-records";
import { createRunStorage, seedRun } from "./run-storage-fixture";
import { listRuns, type RunRecord } from "./runs";

test("concurrent run records remain visible without a shared mutable index", async () => {
  const store = createRunStorage();
  const record = (runId: string): RunRecord => ({
    runId,
    environmentId: runId,
    requestId: runId,
    conversationId: runId,
    command: "bun test",
    root: "/workspace/repo",
    startedAt: "2026-01-01T00:00:00Z",
    timeoutSeconds: 60,
  });
  await Promise.all([seedRun(store, "run:first", record("first")), seedRun(store, "run:second", record("second"))]);
  await writeCloud(await cloudSlot(store, "settings", "unrelated"), { runId: "not-a-run" });
  expect((await listRuns(store)).map((run) => run.runId).sort()).toEqual(["first", "second"]);
});
