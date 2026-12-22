import { expect, test } from "bun:test";
import { activeRun, claimEnvironment } from "./environments";
import { createRunStorage } from "./run-storage-fixture";
import { runSlot } from "./run-store";
import { checkRun, type RunRecord } from "./runs";

async function finishedRun(stopAfterRun: boolean) {
  const apiCalls: string[] = [];
  const record = {
    runId: "test",
    environmentId: "env",
    requestId: "request",
    conversationId: "conversation",
    command: "bun test",
    root: "/",
    startedAt: new Date().toISOString(),
    timeoutSeconds: 30,
    stopAfterRun,
  } satisfies RunRecord;
  const deps = {
    store: createRunStorage(),
    async api({ method, path }) {
      apiCalls.push(`${method} ${path}`);
      if (method === "POST") return { state: "terminating" } as never;
      return {
        finalizedAt: new Date().toISOString(),
        acceptance: { execution: {} },
        outcome: { finalResponse: 'REMOTE_TEST_RESULT {"exitCode":1,"durationMs":100,"timedOut":false}' },
      } as never;
    },
    storage: {
      async download() {
        return new Uint8Array();
      },
    },
    async saveLog() {
      return "test.log";
    },
  } satisfies Parameters<typeof checkRun>[0];
  await claimEnvironment(deps.store, record.environmentId, record.runId);
  return { deps, record, apiCalls };
}

test("completed runs stop the environment by default even when the suite fails", async () => {
  const { deps, record, apiCalls } = await finishedRun(true);
  const result = await checkRun(deps, record);
  expect(result?.status).toBe("failed");
  expect(apiCalls).toContain("POST /v1/workspaces/env/cancel");
  expect((await runSlot(deps.store, `${record.runId}`)).run).toMatchObject({ summary: { status: "failed" } });
});

test("an explicit request to keep the environment preserves it", async () => {
  const { deps, record, apiCalls } = await finishedRun(false);
  expect((await checkRun(deps, record))?.status).toBe("failed");
  expect(apiCalls.length).toBe(1);
});

test.each(["synchronous", "asynchronous"])("collection survives notification failure (%s)", async (mode) => {
  const { deps, record, apiCalls } = await finishedRun(true);
  await claimEnvironment(deps.store, record.environmentId, record.runId);
  const result = await checkRun(
    {
      ...deps,
      changed() {
        const error = new Error("Notification failed");
        if (mode === "synchronous") throw error;
        return Promise.reject(error);
      },
    },
    record,
  );
  expect(result?.status).toBe("failed");
  expect((await runSlot(deps.store, `${record.runId}`)).run).toMatchObject({ summary: result });
  expect(await activeRun(deps.store, record.environmentId)).toBeNull();
  expect(apiCalls).toContain("POST /v1/workspaces/env/cancel");
});
