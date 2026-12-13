import { expect, test } from "bun:test";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// prepared-host-compatibility covers rejection and rebuilding on the next process start.
test.each(["standalone", "api"])("%s workers can upgrade an extension after a desktop update", async (mode) => {
  const root = await mkdtemp(join(tmpdir(), "live-host-upgrade-"));
  const executable = join(root, process.platform === "win32" ? "bun.exe" : "bun");
  try {
    await copyFile(process.execPath, executable);
    const child = Bun.spawn([executable, join(import.meta.dir, "live-host-upgrade.fixture.ts"), root, mode], {
      env: { ...process.env, PSTDIO_HOME: join(root, "home") },
      stdout: "ignore",
      stderr: "pipe",
      timeout: 4000,
    });
    const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(exit, stderr).toBe(0);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
