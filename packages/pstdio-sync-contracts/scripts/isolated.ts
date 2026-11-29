import { resolve } from "node:path";

// Repository CI owns quarantine selection and evidence; keep the existing service CLI entrypoint.
const child = Bun.spawn(
  ["bun", resolve(import.meta.dir, "../../../scripts/ci/run-isolated-conformance.ts"), ...process.argv.slice(2)],
  {
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  },
);
const forward = (signal: NodeJS.Signals) => child.kill(signal);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, forward);
process.exitCode = await child.exited.finally(() => {
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.off(signal, forward);
});
