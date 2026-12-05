import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker } from "node:worker_threads";
import { ownedDescendants, signalDescendants } from "pstdio-scripts/owned-process-tree";

const isolatedLane =
  process.env.E2E_TEST_LANE === "quarantine" && process.platform === "darwin" && process.arch === "arm64";

export const lifecycleQuarantineCase = () => {
  let pending: { worker: Worker; completion: Promise<void> } | undefined;
  return {
    cleanupTimeout: isolatedLane ? 120_000 : undefined,
    run: (direct: () => Promise<void>) => {
      if (!isolatedLane) return direct();
      // Bun kills test-owned children at the case deadline. Keep the unchanged
      // scenario on a normal Bun main thread owned by a separate supervisor.
      const worker = new Worker(new URL(import.meta.url));
      const completion = new Promise<void>((resolve, reject) => {
        worker.once("message", (result: { error?: string }) => {
          if (result.error) reject(new Error(result.error));
          else resolve();
        });
        worker.once("error", reject);
        worker.once("exit", (code) =>
          reject(new Error(`Lifecycle quarantine supervisor exited without a result: ${code}`)),
        );
      });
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
            deadline = setTimeout(() => reject(new Error("Lifecycle quarantine cleanup did not settle")), 117_000);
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
    [process.execPath, fileURLToPath(new URL("./runtime-lifecycle-scenario.fixture.ts", import.meta.url))],
    { stdout: "inherit", stderr: "pipe", detached: true },
  );
  let stopping: Promise<void> | undefined;
  const stop = async () => {
    // Capture detached descendants before their leader can exit and lose its
    // parent identity. The public helper fences signals against recycled PIDs.
    if (child.exitCode !== null || child.signalCode !== null) return;
    const failures: unknown[] = [];
    try {
      child.kill("SIGSTOP");
      const descendants = ownedDescendants(child.pid);
      signalDescendants(descendants, "SIGKILL");
    } catch (error) {
      failures.push(error);
    }
    try {
      // The live, detached scenario anchors this group. Include foreground
      // descendants that were spawned while the ownership snapshot was read.
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") failures.push(error);
    }
    try {
      child.kill("SIGKILL");
    } catch (error) {
      failures.push(error);
    }
    await child.exited;
    if (failures.length) throw new AggregateError(failures, "Lifecycle quarantine process cleanup failed");
  };
  parentPort!.on("message", () => {
    stopping ??= stop();
    void stopping.catch(() => {});
  });
  try {
    const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    if (stderr) process.stderr.write(stderr);
    await stopping;
    if (stopping) throw new Error("Lifecycle quarantine scenario exceeded its fixture drain allowance");
    if (exit !== 0) throw new Error(`Lifecycle quarantine scenario exited ${exit}: ${stderr}`);
    parentPort!.postMessage({});
  } catch (error) {
    parentPort!.postMessage({ error: error instanceof Error ? error.stack : String(error) });
  } finally {
    parentPort!.close();
  }
}
