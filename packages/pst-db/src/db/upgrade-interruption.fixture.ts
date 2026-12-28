import { writeSync } from "node:fs";

// Windows reports a process exit code instead of a POSIX signal. Record the
// exact checkpoint synchronously so an earlier crash cannot satisfy the test.
const marker = (point: string | number) => `upgrade:SIGKILL:${point}\n`;

export const interruptAtCheckpoint = (point: string | number) => {
  writeSync(2, marker(point));
  process.kill(process.pid, "SIGKILL");
  throw new Error("SIGKILL returned without terminating the upgrade");
};

export const verifyInterruption = async (
  child: Pick<Bun.Subprocess<"ignore", "ignore", "pipe">, "stderr" | "exited" | "signalCode">,
  point: string | number,
) => {
  const errors = await new Response(child.stderr).text();
  const code = await child.exited;
  const killed = child.signalCode === "SIGKILL" || (process.platform === "win32" && code !== 0);
  if (!killed || !errors.endsWith(marker(point)))
    throw new Error(`Upgrade did not stop at ${point} (exit ${code}, signal ${child.signalCode}). ${errors}`);
};
