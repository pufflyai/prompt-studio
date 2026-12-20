import { expect, test } from "bun:test";
import { finishPendingResult } from "./result-persistence";
import { unfinishedRuns } from "./run-recovery";
import { createRunStorage } from "./run-storage-fixture";
import { readRun, runSlot, saveRun } from "./run-store";
import type { RunRecord } from "./runs";

const run = (runId: string): RunRecord => ({
  runId,
  environmentId: "env",
  requestId: runId,
  conversationId: runId,
  command: "bun test",
  root: "/",
  startedAt: "2026-01-01T00:00:00Z",
  timeoutSeconds: 300,
});
test("a large error survives recovery and clearing its checkpoint", async () => {
  const store = createRunStorage();
  const error = "故障".repeat(220000);
  const record = run("failed");
  const summary = {
    runId: record.runId,
    environmentId: "env",
    status: "error" as const,
    exitCode: null,
    durationMs: 3,
    logPath: null,
    error,
  };
  const current = await runSlot(store, record.runId);
  expect(await saveRun(current, { ...record, pendingResult: { id: "pending", summary, release: false } })).toBe(true);
  const [pending] = await Array.fromAsync(unfinishedRuns(store));
  expect(pending?.pendingResult?.summary.error === error).toBe(true);
  await finishPendingResult({ store }, pending!);
  const saved = await readRun(store, record.runId);
  expect(saved.summary?.error === error).toBe(true);
  expect(saved.pendingResult).toBeUndefined();
  expect(await Array.fromAsync(unfinishedRuns(store))).toHaveLength(0);
});

test("collector progress between pages preserves the recovery cursor and upper bound", async () => {
  const store = createRunStorage();
  const ids = Array.from({ length: 105 }, (_, i) => String(i).padStart(3, "0"));
  for (const id of ids) await saveRun(await runSlot(store, id), run(id));
  const seen: string[] = [];
  for await (const record of unfinishedRuns(store, "000", "103")) {
    seen.push(record.runId);
    if (seen.length === 1)
      await saveRun(await runSlot(store, record.runId), {
        ...record,
        summary: {
          runId: record.runId,
          environmentId: "env",
          status: "passed",
          exitCode: 0,
          durationMs: 10,
          logPath: null,
          tail: "",
        },
      });
  }
  expect(seen).toEqual(ids.slice(1, 104));
});
