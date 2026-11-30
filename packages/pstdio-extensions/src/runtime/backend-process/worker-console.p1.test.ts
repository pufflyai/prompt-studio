import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test.skipIf(process.platform !== "win32")(
  "an extension backend of a detached Windows runtime has no visible console",
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "pstdio-worker-console-"));
    const entry = join(folder, "extension.ts");
    const host = join(folder, "host.ts");
    const output = join(folder, "result.json");
    await writeFile(
      entry,
      `import { dlopen } from "bun:ffi";
      const kernel = dlopen("kernel32.dll", { GetConsoleWindow: { args: [], returns: "ptr" } });
      const user = dlopen("user32.dll", { IsWindowVisible: { args: ["ptr"], returns: "i32" } });
      const isVisible = () => {
        const window = kernel.symbols.GetConsoleWindow();
        return Boolean(window && user.symbols.IsWindowVisible(window));
      };
      // Windows can show a new console shortly after its process starts.
      const deadline = performance.now() + 1_000;
      while (!isVisible() && performance.now() < deadline) await Bun.sleep(50);
      export default { visible: isVisible() };`,
    );
    await writeFile(
      host,
      `import { writeFileSync } from "node:fs";
      import { startBackendWorker } from ${JSON.stringify(new URL("./supervisor.ts", import.meta.url).href)};
      import { backendWorkerCommand } from ${JSON.stringify(new URL("./pool.ts", import.meta.url).href)};
      const worker = await startBackendWorker({
        command: backendWorkerCommand(),
        env: {},
        entryPath: ${JSON.stringify(entry)},
      });
      writeFileSync(${JSON.stringify(output)}, JSON.stringify(worker.definition));
      await worker.stop();
      process.exit(0);`,
    );
    // Desktop starts its runtime detached. A host that owns even a hidden console would share it
    // with the worker, so the worker would look hidden whatever the supervisor does.
    const runtime = spawn(process.execPath, ["--no-env-file", host], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    const exited = once(runtime, "exit");
    try {
      expect((await exited)[0]).toBe(0);
      expect(JSON.parse(await readFile(output, "utf8"))).toEqual({ visible: false });
    } finally {
      if (runtime.exitCode === null) {
        runtime.kill("SIGKILL");
        await exited;
      }
      await rm(folder, { recursive: true, force: true });
    }
  },
  20_000,
);
