import { expect, mock, test } from "bun:test";
import { expectRejection } from "../../test-utils/expect-rejection";
import { SessionCancellationCleanupError } from "../sessions/session-request-cancellation";
import { createAutomationRunExecutor } from "./automation-execution";

test("automation execution stays running when session cancellation cleanup is unconfirmed", async () => {
  const controller = new AbortController();
  const running = {
    id: "run-1",
    project_id: "project-1",
    principal_id: "principal-1",
    token_id: "token-1",
    command_id: "example.command",
    idempotency_key: "key-1",
    input_hash: "hash-1",
    input_json: { commandId: "example.command", input: {} },
    status: "running",
  };
  const transitionRun = mock(async () => running);
  const executor = createAutomationRunExecutor({
    automationDBService: {
      claimQueuedRun: async () => running,
      getToken: async () => ({
        principal: { id: running.principal_id, disabled_at: null },
        token: {
          project_id: running.project_id,
          revoked_at: null,
          expires_at: new Date(Date.now() + 60_000).toISOString(),
        },
      }),
      transitionRun,
    } as never,
    getCommandDeps: () => ({ activityEventsService: { create: async () => {} } }) as never,
    executeCommand: async () => {
      controller.abort();
      throw new SessionCancellationCleanupError(new Error("remote stop failed"));
    },
  });

  await expectRejection(executor.executeRun(running.id, controller.signal)).toBeInstanceOf(
    SessionCancellationCleanupError,
  );
  expect(transitionRun).not.toHaveBeenCalled();
});

test("cancellation while verifying a queued credential starts no command", async () => {
  const controller = new AbortController();
  const checking = Promise.withResolvers<void>();
  const verified = Promise.withResolvers<unknown>();
  const running = {
    id: "waiting-run",
    project_id: "project",
    principal_id: "principal",
    token_id: "token",
    command_id: "example.command",
    idempotency_key: "waiting",
    input_json: { input: {} },
    status: "running",
  };
  const executeCommand = mock(async () => ({ outcome: { ok: true, value: null } }) as never);
  const transitionRun = mock(async () => running);
  const executor = createAutomationRunExecutor({
    automationDBService: {
      claimQueuedRun: async () => running,
      getToken: async () => {
        checking.resolve();
        return verified.promise;
      },
      transitionRun,
    } as never,
    getCommandDeps: () => ({ activityEventsService: { create: async () => {} } }) as never,
    executeCommand,
  });
  const execution = executor.executeRun(running.id, controller.signal);
  await checking.promise;
  controller.abort();
  verified.resolve({
    principal: { id: running.principal_id },
    token: { project_id: running.project_id, expires_at: new Date(Date.now() + 60_000).toISOString() },
  });
  await execution;
  expect(executeCommand).not.toHaveBeenCalled();
  expect(transitionRun).toHaveBeenCalledWith(running.id, { status: "cancelled" });
});

test.each([
  "revoked",
  "expired",
  "foreign-project",
  "foreign-principal",
])("queued execution rejects a %s credential before calling a command", async (kind) => {
  const running = {
    id: "invalid-run",
    project_id: "project",
    principal_id: "principal",
    token_id: "token",
    command_id: "example.command",
    idempotency_key: "invalid",
    input_json: { input: {} },
    status: "running",
  };
  const credential = {
    principal: { id: kind === "foreign-principal" ? "other" : "principal", disabled_at: null },
    token: {
      project_id: kind === "foreign-project" ? "other" : "project",
      revoked_at: kind === "revoked" ? new Date().toISOString() : null,
      expires_at: new Date(Date.now() + (kind === "expired" ? -60_000 : 60_000)).toISOString(),
    },
  };
  const executeCommand = mock(async () => ({ outcome: { ok: true, value: null } }) as never);
  const transitionRun = mock(async () => running);
  const executor = createAutomationRunExecutor({
    automationDBService: {
      claimQueuedRun: async () => running,
      getToken: async () => credential,
      transitionRun,
    } as never,
    getCommandDeps: () => ({ activityEventsService: { create: async () => {} } }) as never,
    executeCommand,
  });
  await executor.executeRun(running.id, new AbortController().signal);
  expect(executeCommand).not.toHaveBeenCalled();
  expect(transitionRun).toHaveBeenCalledWith(running.id, {
    status: "rejected",
    error: { code: "invalid_machine_token", message: "The run credential is no longer valid.", retryable: false },
  });
});
