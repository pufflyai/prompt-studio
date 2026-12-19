import { describe, expect, jest, mock, test } from "bun:test";
import { normalizeExtensionSources } from "pstdio-extensions";
import { expectRejection } from "../../test-utils/expect-rejection";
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
      principal_id: "principal-1",
      token_id: "token-1",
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
        getToken: async () => ({
          principal: { id: running.principal_id, disabled_at: null },
          token: {
            project_id: running.project_id,
            revoked_at: null,
            expires_at: new Date(Date.now() + 60_000).toISOString(),
          },
        }),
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

  test("restarts an existing queued run on an idempotent retry", async () => {
    const claimQueuedRun = mock(async () => null);
    let storedToken: Record<string, unknown> | null = null;
    const queued = {
      id: "run-queued",
      project_id: "project-1",
      principal_id: "principal-1",
      token_id: "token-1",
      command_id: "pstdio.test.command.run",
      idempotency_key: "retry-1",
      input_hash: "zRgBtG4WP6PCGSNTVaDhky5xh9vHJB8Ge1XSfSs5WGw",
      input_json: { commandId: "pstdio.test.command.run", input: {} },
      status: "queued",
      result_json: null,
      error_json: null,
      created_at: new Date().toISOString(),
      started_at: null,
      finished_at: null,
    } as const;
    const service = createAutomationService({
      automationDBService: {
        createRun: unexpectedCreate,
        createToken: async (input: Record<string, unknown>) => {
          storedToken = {
            principal: {
              id: "principal-1",
              name: input.name,
              created_by: input.createdBy,
              created_at: new Date().toISOString(),
              disabled_at: null,
            },
            token: {
              id: input.tokenId,
              principal_id: "principal-1",
              token_prefix: input.tokenPrefix,
              token_digest: input.tokenDigest,
              project_id: input.projectId,
              command_scopes_json: input.commandScopes,
              expires_at: input.expiresAt,
              last_used_at: null,
              revoked_at: null,
              created_at: new Date().toISOString(),
            },
          };
          return storedToken;
        },
        getToken: async () => storedToken,
        markTokenUsed: async () => {},
        pruneTerminalRuns: async () => [],
        getRunByIdempotency: async () => queued,
        claimQueuedRun,
      } as never,
      getCommandDeps: () =>
        ({
          extensionRuntimeCatalog: {
            get: async () => ({
              runtime: {
                ...normalizeExtensionSources([]),
                commands: [{ id: "pstdio.test.command.run", automation: true }],
              },
            }),
          },
        }) as never,
    });
    const issued = await service.issueToken({
      name: "retry test",
      projectId: "project-1",
      commandScopes: ["pstdio.test.command.run"],
      expiresInSeconds: 60,
    });

    await service.createRun({
      rawToken: issued.token,
      projectId: "project-1",
      idempotencyKey: "retry-1",
      body: { commandId: "pstdio.test.command.run", input: {} },
    });
    await Bun.sleep(0);
    await service.close();

    expect(claimQueuedRun).toHaveBeenCalledTimes(1);
  });
});

describe("automation authentication", () => {
  test("rate limits repeated secret verification for a known token id", async () => {
    let storedToken: Record<string, unknown> | null = null;
    const service = createAutomationService({
      automationDBService: {
        createRun: unexpectedCreate,
        createToken: async (input: Record<string, unknown>) => {
          storedToken = {
            principal: {
              id: "principal-1",
              project_id: input.projectId,
              name: input.name,
              created_by: input.createdBy,
              created_at: new Date().toISOString(),
              disabled_at: null,
            },
            token: {
              id: input.tokenId,
              principal_id: "principal-1",
              token_prefix: input.tokenPrefix,
              token_digest: input.tokenDigest,
              project_id: input.projectId,
              command_scopes_json: input.commandScopes,
              expires_at: input.expiresAt,
              last_used_at: null,
              revoked_at: null,
              created_at: new Date().toISOString(),
            },
          };
          return storedToken;
        },
        getToken: async () => storedToken,
        markTokenUsed: async () => {},
      } as never,
      getCommandDeps: () =>
        ({
          extensionRuntimeCatalog: {
            get: async () => ({
              runtime: {
                ...normalizeExtensionSources([]),
                commands: [{ id: "pstdio.test.command.run", automation: true }],
              },
            }),
          },
        }) as never,
      maxAuthAttemptsPerMinute: 2,
    });
    const issued = await service.issueToken({
      name: "auth test",
      projectId: "project-1",
      commandScopes: ["pstdio.test.command.run"],
      expiresInSeconds: 60,
    });
    const invalidToken = issued.token.replace(/_[^_]+$/, "_wrong-secret");

    await expectRejection(service.getRun(invalidToken, "project-1", "run-1")).toMatchObject({ status: 401 });
    await expectRejection(service.getRun(invalidToken, "project-1", "run-1")).toMatchObject({ status: 401 });
    await expectRejection(service.getRun(invalidToken, "project-1", "run-1")).toMatchObject({
      code: "automation_auth_rate_limited",
      status: 429,
    });
  });
});

describe("automation service cancellation", () => {
  test("returns after the grace period when a command ignores cancellation", async () => {
    let abortedAt: number | undefined;
    let storedToken: Record<string, unknown> | null = null;
    let storedRun: Record<string, unknown> = {
      id: "run-1",
      project_id: "project-1",
      principal_id: "principal-1",
      token_id: "token-1",
      command_id: "pstdio.test.command.blocking",
      idempotency_key: "blocking-1",
      input_hash: "hash-1",
      input_json: { commandId: "pstdio.test.command.blocking", input: {} },
      status: "queued",
      result_json: null,
      error_json: null,
      created_at: new Date().toISOString(),
      started_at: null,
      finished_at: null,
    };
    const service = createAutomationService({
      automationDBService: {
        createRun: unexpectedCreate,
        createToken: async (input: Record<string, unknown>) => {
          storedToken = {
            principal: { id: "principal-1", name: input.name, disabled_at: null },
            token: {
              id: input.tokenId,
              project_id: input.projectId,
              command_scopes_json: input.commandScopes,
              token_digest: input.tokenDigest,
              expires_at: input.expiresAt,
              revoked_at: null,
            },
          };
          return storedToken;
        },
        getToken: async () => {
          await Bun.sleep(150);
          return storedToken;
        },
        markTokenUsed: async () => {},
        listQueuedRuns: async () => [storedRun],
        claimQueuedRun: async () => {
          storedRun = { ...storedRun, status: "running" };
          return storedRun;
        },
        getRun: async () => storedRun,
        getRunById: async () => storedRun,
        transitionRun: async (_id: string, input: { status: string }) => {
          storedRun = { ...storedRun, status: input.status };
          return storedRun;
        },
      } as never,
      getCommandDeps: () =>
        ({
          activityEventsService: { create: async () => {} },
          extensionRuntimeCatalog: {
            get: async () => ({
              runtime: {
                ...normalizeExtensionSources([]),
                commands: [{ id: "pstdio.test.command.blocking", automation: true }],
              },
            }),
          },
        }) as never,
      executeCommand: async (_deps, input) =>
        new Promise(() => {
          input.signal?.addEventListener(
            "abort",
            () => {
              abortedAt = performance.now();
            },
            { once: true },
          );
        }),
      shutdownGraceMs: 5,
    });
    const issued = await service.issueToken({
      name: "cancel test",
      projectId: "project-1",
      commandScopes: ["pstdio.test.command.blocking"],
      expiresInSeconds: 60,
    });
    await service.recoverQueuedRuns();
    await Bun.sleep(0);

    await expectRejection(service.cancelRun(issued.token, "project-1", "run-1")).toMatchObject({
      code: "automation_cancellation_pending",
      status: 409,
    });

    // The grace period begins at cancellation; token verification happens before it.
    expect(abortedAt).toBeDefined();
    expect(performance.now() - abortedAt!).toBeLessThan(100);
    expect(storedRun.status).toBe("running");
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
