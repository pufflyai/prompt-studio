import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SwitchPhase } from "pst-db";
export const switchInput = (home: string) => ({
  home,
  startedAt: 129,
  release: "0.53.0",
  deviceId: "device",
  projects: [],
});
export const interruptLocalUpgrade = async (home: string, phase: SwitchPhase, deviceId = "device") => {
  const child = Bun.spawn([process.execPath, import.meta.path, home, phase, deviceId], {
    stdout: "ignore",
    stderr: "pipe",
  });
  const errors = await new Response(child.stderr).text();
  await child.exited;
  if (child.signalCode !== "SIGKILL") throw new Error(`Upgrade did not reach ${phase}. ${errors}`);
};
if (import.meta.main && process.argv[2] === "--packaged") {
  const [, , , root, deviceId] = process.argv;
  if (!/^pst-packaged-conversion-[A-Za-z0-9]{6}$/.test(root) || !deviceId)
    throw new Error("Expected an isolated packaged fixture and its device ID");
  await interruptLocalUpgrade(join(tmpdir(), root, "home"), "installed-core", deviceId);
} else if (import.meta.main) {
  const { convertSqliteHome } = await import("./preferences");
  const [home, stop, deviceId = "device"] = process.argv.slice(2);
  await convertSqliteHome({ ...switchInput(home), deviceId }, (phase) => {
    if (phase === stop) process.kill(process.pid, "SIGKILL");
  });
}
