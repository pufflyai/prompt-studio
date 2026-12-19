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

test("a hung non-streaming command does not block later index replacement", async () => {
  const { executions, read } = runtime();
  const began = Promise.withResolvers<void>();
  let commandSignal: AbortSignal | undefined;
  let nested: (() => Promise<unknown>) | undefined;
  const command = runWithRuntimeSnapshot(read, {}, async (snapshot, signal) => {
    commandSignal = signal;
    const guard = runtimeInvocationGuard(snapshot);
    nested = () => guard(undefined, async () => "ran on the previous indexes");
    began.resolve();
    await new Promise(() => {});
  }).catch((error: unknown) => error);
  await began.promise;
  const resume = await executions.pauseInstallation();
  expect(commandSignal?.reason).toBeInstanceOf(ExtensionRuntimeGenerationStaleError);
  expect(await command).toBeInstanceOf(ExtensionRuntimeGenerationStaleError);
  // A retired command keeps running until it notices its signal, but it is no longer admitted.
  await expect(nested!()).rejects.toBeInstanceOf(ExtensionRuntimeGenerationStaleError);
  resume();
  (await executions.pauseInstallation())();
});

test("a command retired by a reload that failed cannot start nested work", async () => {
  const { executions, read } = runtime();
  const began = Promise.withResolvers<void>();
  const retired = Promise.withResolvers<void>();
  const nested = Promise.withResolvers<unknown[]>();
  void runWithRuntimeSnapshot(read, {}, async (snapshot) => {
    began.resolve();
    await retired.promise;
    const guard = runtimeInvocationGuard(snapshot);
    const calls = [guard(undefined, async () => "selected"), runWithRuntimeSnapshot(read, {}, async () => "read")];
    nested.resolve(await Promise.all(calls.map((call) => call.catch((error: unknown) => error))));
  }).catch(() => {});
  await began.promise;
  // The replacement failed: installation resumes and the old snapshot stays current.
  (await executions.pauseInstallation())();
  retired.resolve();
  for (const outcome of await nested.promise) expect(outcome).toBeInstanceOf(ExtensionRuntimeGenerationStaleError);
});

test("an aborted caller signal releases its execution", async () => {
  const { executions, read } = runtime();
  const began = Promise.withResolvers<void>();
  const request = new AbortController();
  void runWithRuntimeSnapshot(read, { signal: request.signal }, async () => {
    began.resolve();
    await new Promise(() => {});
  });
  await began.promise;
  request.abort(new Error("The connection was closed"));
  const installation = executions.pauseInstallation();
  expect(await Promise.race([installation.then(() => "installed"), Bun.sleep(500).then(() => "held")])).toBe(
    "installed",
  );
  (await installation)();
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
