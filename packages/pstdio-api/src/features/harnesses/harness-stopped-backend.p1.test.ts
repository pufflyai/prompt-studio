import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessContext } from "pstdio-api-contracts/extension-kernel";
import { createHarnessRegistry } from "pstdio-api-runtime-host";
import {
  type BackendWorker,
  backendWorkerCommand,
  createExtensionProcessEnvironment,
  HANDLER_MARKER,
  recordBackendStop,
  startBackendWorker,
} from "pstdio-extensions";
import { createHarnessRegistryLifecycle } from "./harness-registry-lifecycle";
import { createTestHarnessRecord } from "./test-harness-registry";

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-harness-stopped-backend-"));
  const entryPath = join(root, "extension.ts");
  const entered = join(root, "entered");
  await writeFile(
    entryPath,
    `export default {
      hang: async () => { await Bun.write(${JSON.stringify(entered)}, ""); await new Promise(() => {}); },
      fail: async () => { throw Object.assign(new Error("native cleanup failed"), { code: "backend_unavailable" }); },
    };`,
  );
  const worker = await startBackendWorker({
    command: backendWorkerCommand(),
    env: createExtensionProcessEnvironment(),
    entryPath,
  });
  const invoke = (target: BackendWorker, handler: "hang" | "fail") =>
    target.invoke({
      handlerId: (target.definition as Record<string, { [HANDLER_MARKER]: string }>)[handler][HANDLER_MARKER],
      context: {},
      surface: { kind: "object", members: {} },
      args: [],
    }) as Promise<void>;
  const waitUntilEntered = async () => {
    for (let attempt = 0; !(await Bun.file(entered).exists()); attempt++) {
      if (attempt > 500) throw new Error("The worker did not enter cleanup.");
      await Bun.sleep(10);
    }
  };
  const close = async () => {
    await worker.stop().catch(() => {});
    await rm(root, { recursive: true, force: true });
  };
  return { worker, invoke, waitUntilEntered, close };
};

const createLifecycle = (onCleanupError?: (error: unknown) => void) =>
  createHarnessRegistryLifecycle(
    (records) => createHarnessRegistry(records, () => ({}) as HarnessContext),
    onCleanupError,
  );

test("a project gets its replacement harness when an upgrade stops the old worker during cleanup", async () => {
  const { worker, invoke, waitUntilEntered, close } = await fixture();
  try {
    const old = createTestHarnessRecord("worker", { provider: { dispose: () => invoke(worker, "hang") } });
    const replacement = createTestHarnessRecord("worker");
    const errors: unknown[] = [];
    const lifecycle = createLifecycle((error) => errors.push(error));
    await (await lifecycle.get([old], "p1")).get(old.id)!.capabilities({ projectId: "p1" });

    const replacing = lifecycle.get([replacement], "p1");
    replacing.catch(() => {});
    await waitUntilEntered();
    // Another project uses the upgraded extension, which retires the worker both projects shared.
    await worker.stop();

    const handle = (await replacing).get(replacement.id)!;
    await handle.capabilities({ projectId: "p1" });
    expect((await lifecycle.get([replacement], "p1")).get(replacement.id)).toBe(handle);
    expect(errors).toEqual([]);
    await lifecycle.dispose();
  } finally {
    await close();
  }
});

test("an error the extension reports is preserved even under the host error code", async () => {
  const { worker, invoke, close } = await fixture();
  try {
    const old = createTestHarnessRecord("worker", { provider: { dispose: () => invoke(worker, "fail") } });
    const errors: unknown[] = [];
    const lifecycle = createLifecycle((error) => errors.push(error));
    await (await lifecycle.get([old], "p1")).get(old.id)!.capabilities({ projectId: "p1" });
    const replacement = createTestHarnessRecord("worker");
    const handle = (await lifecycle.get([replacement], "p1")).get(replacement.id)!;
    await handle.capabilities({ projectId: "p1" });
    expect(errors).toHaveLength(1);
    const failure = errors[0] as AggregateError;
    expect(failure.message).toBe("Harness worker cleanup failed.");
    const providerFailure = (failure.errors[0] as AggregateError).errors[0] as Error;
    expect(providerFailure.message).toBe("native cleanup failed");
    expect((await lifecycle.get([replacement], "p1")).get(replacement.id)).toBe(handle);
    await lifecycle.dispose();
  } finally {
    await close();
  }
});

test("a worker stop failure is reported while subsequent harness lookups recover", async () => {
  const { worker, invoke, waitUntilEntered, close } = await fixture();
  const stopFailure = new Error("The extension backend worker's process tree did not stop.");
  try {
    const old = createTestHarnessRecord("worker", {
      provider: {
        dispose: async () => {
          const error = await invoke(worker, "hang").catch((reason) => reason);
          throw recordBackendStop(error, () => Promise.reject(stopFailure));
        },
      },
    });
    const errors: unknown[] = [];
    const lifecycle = createLifecycle((error) => errors.push(error));
    await (await lifecycle.get([old], "p1")).get(old.id)!.capabilities({ projectId: "p1" });
    const replacement = createTestHarnessRecord("worker");
    const replacing = lifecycle.get([replacement], "p1");
    replacing.catch(() => {});
    await waitUntilEntered();
    await worker.stop();
    const handle = (await replacing).get(replacement.id)!;
    expect(errors).toHaveLength(1);
    const failure = errors[0] as AggregateError;
    expect(failure.message).toBe("Harness worker cleanup failed.");
    expect((failure.errors[0] as AggregateError).errors).toEqual([stopFailure]);
    await handle.capabilities({ projectId: "p1" });
    expect((await lifecycle.get([replacement], "p1")).get(replacement.id)).toBe(handle);
    await lifecycle.dispose();
  } finally {
    await close();
  }
});
