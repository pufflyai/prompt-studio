import { type ChildProcess, spawnSync } from "node:child_process";
import { join } from "node:path";
import { ownedProcesses, readProcessTable } from "./owned-processes";

const stopTree = (pid: number) => {
  const executable = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
  const result = spawnSync(executable, ["/PID", String(pid), "/T", "/F"], { encoding: "utf8", windowsHide: true });
  if (result.error) throw result.error;
  if (result.status === null) throw new Error(`taskkill interrupted for PID ${pid}`);
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
};

export const stopWindowsDesktop = async (child: ChildProcess) => {
  const pid = child.pid;
  if (!pid) throw new Error("Missing owned desktop PID");
  // Electron workers can exit while taskkill walks the tree. Capture descendants
  // before the parent disappears, including workers that own their own children.
  const owned = await ownedProcesses([pid]).catch((error: unknown) => ({ error }));
  if (child.exitCode !== null || child.signalCode !== null) return;
  const { status, output } = stopTree(pid);
  if (status === 0) return;
  if ("error" in owned) throw owned.error;
  // The synchronous call blocked the child's exit callback. Check the actual processes
  // before treating a nonzero result as a failed teardown. Never signal a PID again.
  const targets = new Set(owned);
  // Only the first PID on a line is a target. Later PIDs describe its ancestry.
  for (const line of output.split(/\r?\n/)) {
    const target = /\bPID (\d+)/i.exec(line);
    if (target) targets.add(Number(target[1]));
  }
  const states = new Map([...targets].map((target) => [target, "unknown"]));
  const live = (await readProcessTable(states)).filter(([id, parent]) => targets.has(id) || targets.has(parent));
  if (live.length)
    throw new Error(`taskkill exited ${status}, owned PIDs remain: ${live.map(([id]) => id).join(", ")}\n${output}`);
  console.warn(`taskkill exited ${status} but the owned desktop tree exited (PID ${pid}).`);
};
