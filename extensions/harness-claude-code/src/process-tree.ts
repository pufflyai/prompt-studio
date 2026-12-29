import { type ChildProcess, type ChildProcessWithoutNullStreams, spawn } from "node:child_process";

/** Stops a one-shot Claude process and its descendants, then waits for it to exit. */
export const stopProcessTree = async (child: ChildProcessWithoutNullStreams, exited: Promise<void>) => {
  let killer: ChildProcess | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const killTree = async (signal: NodeJS.Signals) => {
    if (!child.pid) return;
    if (process.platform === "win32") {
      // Completed prompts already waited for close. taskkill cannot target an exited PID.
      if (killer || child.exitCode !== null || child.signalCode !== null) return;
      killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      await new Promise<void>((resolve, reject) => {
        killer!.once("error", reject);
        killer!.once("close", (code) => {
          if (code === 0) resolve();
          else reject(new Error("Could not stop the Claude process tree."));
        });
      });
      return;
    }
    try {
      process.kill(-child.pid, signal);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ESRCH") return;
      // Match the owned-child fallback for Darwin's exiting-group race (ADR 0115).
      if (process.platform === "darwin" && code === "EPERM") child.kill(signal);
      else throw error;
    }
  };
  try {
    await Promise.race([
      Promise.all([exited, killTree("SIGTERM")]),
      new Promise<void>((resolve, reject) => {
        timer = setTimeout(() => {
          if (process.platform === "win32") reject(new Error("Claude process cleanup timed out."));
          else void killTree("SIGKILL").then(resolve, reject);
        }, 1_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    try {
      killer?.kill("SIGKILL");
      if (process.platform === "win32") child.kill("SIGKILL");
      // A closed launcher and closed pipes do not prove that all descendants exited.
      else await killTree("SIGKILL");
    } finally {
      // Descendants retaining inherited pipes cannot extend the cleanup deadline.
      child.stdin.destroy();
      child.stdout.destroy();
      child.stderr.destroy();
    }
  }
};
