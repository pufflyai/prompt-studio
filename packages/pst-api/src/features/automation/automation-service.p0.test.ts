import { describe, expect, jest, mock, test } from "bun:test";
import { createAutomationService } from "./automation-service";

// These tests cover existing deliveries. Recovery and cancellation must never create a second run.
const unexpectedCreate = async () => {
  throw new Error("Unexpected new automation run");
};

describe("automation service recovery", () => {
  test("contains a detached claim failure so queued recovery does not create an unhandled rejection", async () => {
    const service = createAutomationService({
      automationDBService: {
        createRun: unexpectedCreate,
        listQueuedRuns: async () => [{ id: "run-claim-failure" }],
        claimQueuedRun: async () => {
          throw new Error("db claim failed");
        },
      } as never,
      getCommandDeps: () => ({}) as never,
    });

    expect(await service.recoverQueuedRuns()).toBe(1);
    await Bun.sleep(0);
    expect(await service.close()).toBeUndefined();
  });

  test("aborts active command execution before orderly shutdown waits", async () => {
    let observedAbort = false;
    const running = {
      id: "run-1",
      project_id: "project-1",
      principal_id: "extension:pstdio.test",
      command_id: "pstdio.test.command.blocking",
      idempotency_key: "blocking-1",
      input_hash: "hash-1",
      input_json: { commandId: "pstdio.test.command.blocking", input: {} },
      status: "running",
      result_json: null,
      error_json: null,
      created_at: new Date().toISOString(),
      started_at: new Date().toISOString(),
      finished_at: null,
    } as const;
    const service = createAutomationService({
      automationDBService: {
        createRun: unexpectedCreate,
        listQueuedRuns: async () => [{ id: "run-1" }],
        claimQueuedRun: async () => running,
        transitionRun: async () => running,
      } as never,
      getCommandDeps: () =>
        ({
          activityEventsService: { create: async () => {} },
        }) as never,
      executeCommand: async (_deps, input) =>
        new Promise((resolve) => {
          input.signal?.addEventListener(
            "abort",
            () => {
              observedAbort = true;
              resolve({ outcome: { ok: false, status: "error", reason: "aborted" } } as never);
            },
            { once: true },
          );
        }),
      shutdownGraceMs: 50,
    });

    await service.recoverQueuedRuns();
    await Bun.sleep(0);
    await service.close();

    expect(observedAbort).toBe(true);
  });
});

test("delayed durable automation stays queued across shutdown and resumes only after its deadline", async () => {
  jest.useFakeTimers();
  const claimQueuedRun = mock(async () => null);
  const notBefore = new Date(Date.now() + 150).toISOString();
  const options = {
    automationDBService: {
      createRun: unexpectedCreate,
      listQueuedRuns: async () => [{ id: "later", input_json: { notBefore } }],
      claimQueuedRun,
    } as never,
    getCommandDeps: () => ({}) as never,
  };
  const first = createAutomationService(options);
  const recovered = createAutomationService(options);
  try {
    await first.recoverQueuedRuns();
    jest.advanceTimersByTime(149);
    expect(claimQueuedRun).not.toHaveBeenCalled();
    await first.close();
    await recovered.recoverQueuedRuns();
    await recovered.recoverQueuedRuns();
    expect(claimQueuedRun).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    await Promise.resolve();
    expect(claimQueuedRun).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
    await first.close();
    await recovered.close();
  }
});
