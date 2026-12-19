import { expect, test } from "bun:test";
import {
  ExtensionRuntimeGenerationStaleError,
  type ProjectExtensionRuntimeSnapshot,
} from "./project-extension-runtime-snapshot";
import {
  createProjectRuntimeExecutions,
  registerRuntimeAdmission,
  runtimeInvocationGuard,
  runWithRuntimeSnapshot,
} from "./project-runtime-execution";

const runtime = () => {
  const snapshot = { project: { id: "project" } } as ProjectExtensionRuntimeSnapshot;
  const executions = createProjectRuntimeExecutions();
  registerRuntimeAdmission(
    snapshot,
    executions,
    () => true,
    async (_extensionId, invoke) => invoke(),
  );
  return { executions, read: async () => snapshot };
};

test("index installation waits for a nested event after its parent finishes", async () => {
  const { executions, read } = runtime();
  const began = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  let event: Promise<void> | undefined;
  let installed = false;
  await runWithRuntimeSnapshot(read, {}, async () => {
    event = runWithRuntimeSnapshot(read, {}, async () => {
      began.resolve();
      await finish.promise;
    });
    await began.promise;
  });
  const installation = executions.pauseInstallation().then((resume) => {
    installed = true;
    resume();
  });
  await Promise.resolve();
  expect(installed).toBe(false);
  finish.resolve();
  await Promise.all([event, installation]);
  expect(installed).toBe(true);
});

test("a deferred replacement retains the original load time including source preparation", async () => {
  const { executions, read } = runtime();
  const lease = executions.start(await read())!;
  const startedAt = performance.now() - 8000;
  try {
    await expect(executions.pauseInstallation(startedAt)).rejects.toThrow("deferred");
    expect(executions.deferredSince()).toBe(startedAt);
  } finally {
    await lease.run(async () => {});
  }
  expect(executions.deferredSince()).toBeUndefined();
});

test("a replacement cancels a held stream and releases its generation", async () => {
  const { executions, read } = runtime();
  const began = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  let streamSignal: AbortSignal | undefined;
  const stream = runWithRuntimeSnapshot(read, { streaming: true }, async (_snapshot, signal) => {
    streamSignal = signal;
    began.resolve();
    await finish.promise;
  }).catch((error: unknown) => error);
  await began.promise;
  try {
    const resume = await executions.pauseInstallation();
    expect(streamSignal?.aborted).toBe(true);
    expect(await stream).toBeInstanceOf(ExtensionRuntimeGenerationStaleError);
    resume();
  } finally {
    finish.resolve();
  }
});

test("lifecycle hooks and their nested calls stay bound to the task lease", async () => {
  const { read } = runtime();
  const lease = new AbortController();
  const guard = runtimeInvocationGuard(await read(), lease.signal);
  await guard(undefined, async (hookSignal) => {
    expect(hookSignal?.aborted).toBe(false);
    lease.abort(new Error("Task stopped"));
    expect(hookSignal?.aborted).toBe(true);
    const nested = async () => {
      throw new Error("Nested command started");
    };
    await expect(guard(undefined, nested)).rejects.toThrow("Task stopped");
  }).catch((error: unknown) => {
    expect(error).toEqual(lease.signal.reason);
  });
});
