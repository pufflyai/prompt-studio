import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { stopBackendWorkerTree } from "./backend-process/stop-worker-tree";

const isolatedLane =
  process.env.E2E_TEST_LANE === "quarantine" && process.platform === "darwin" && process.arch === "arm64";

export const runtimeQuarantineCase = (module: string) => {
  let pending: { worker: Worker; completion: Promise<void> } | undefined;
  return {
    cleanupTimeout: isolatedLane ? 120_000 : undefined,
    run: (name: string, direct: () => void | Promise<void>) => {
      if (!isolatedLane) return direct();
      // Bun kills test-owned children before afterEach on timeout. A supervisor
      // Worker owns this ordinary main-thread host until the fixture has drained.
      const worker = new Worker(new URL(import.meta.url), { workerData: { module, name } });
      const completion = new Promise<void>((resolve, reject) => {
        worker.once("message", (result: { error?: string }) => {
          if (result.error) reject(new Error(result.error));
          else resolve();
        });
        worker.once("error", reject);
        worker.once("exit", (code) => reject(new Error(`Quarantine supervisor exited without a result: ${code}`)));
      });
      // The hook awaits this same promise and rethrows any error after timeout.
      void completion.catch(() => {});
      pending = { worker, completion };
      return completion;
    },
    drain: async () => {
      const current = pending;
      pending = undefined;
      if (!current) return;
      const started = performance.now();
      const stop = setTimeout(() => current.worker.postMessage("stop"), 110_000);
      let deadline: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          current.completion,
          new Promise<never>((_resolve, reject) => {
            deadline = setTimeout(
              () => reject(new Error("Quarantine runtime fixture cleanup did not settle")),
              117_000,
            );
          }),
        ]);
      } finally {
        clearTimeout(stop);
        clearTimeout(deadline);
        await current.worker.terminate();
        console.log(JSON.stringify({ phase: "quarantine-fixture-drain", elapsedMs: performance.now() - started }));
      }
    },
  };
};

if (!isMainThread) {
  const child = Bun.spawn(
    [
      process.execPath,
      fileURLToPath(new URL("./quarantine-runtime-host.fixture.ts", import.meta.url)),
      workerData.module,
      workerData.name,
    ],
    { stdout: "inherit", stderr: "pipe", detached: process.platform !== "win32" },
  );
  let stopping: Promise<void> | undefined;
  parentPort!.on("message", () => {
    stopping ??= stopBackendWorkerTree(child, 5_000);
    void stopping.catch(() => {});
  });
  try {
    const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    if (stderr) process.stderr.write(stderr);
    await stopping;
    if (stopping) throw new Error("Quarantine runtime scenario exceeded its fixture drain allowance");
    if (exit !== 0) throw new Error(`Quarantine runtime scenario exited ${exit}: ${stderr}`);
    parentPort!.postMessage({});
  } catch (error) {
    parentPort!.postMessage({ error: error instanceof Error ? error.stack : String(error) });
  } finally {
    parentPort!.close();
  }
}

import { fileURLToPath } from "node:url";
