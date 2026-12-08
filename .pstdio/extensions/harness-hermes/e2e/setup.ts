import { mkdir } from "node:fs/promises";
import { join } from "node:path";

export const pcRevision = "9859e0682034fe19f83b861e08066a1663894197";
export const pcRoot = join(process.env.HERMES_E2E_CACHE ?? "/workspace/hermes-e2e", pcRevision);
export async function execute(command: string[], cwd = pcRoot) {
  const child = Bun.spawn(command, { cwd, stdout: "inherit", stderr: "inherit" });
  if (await child.exited) throw new Error(`${command[0]} ${command[1]} failed.`);
}
if (import.meta.main) {
  await mkdir(pcRoot, { recursive: true });
  await execute(["git", "init", "-q"]);
  await execute(["git", "fetch", "-q", "--depth=1", "https://github.com/pufflyai/pocketcoder.git", pcRevision]);
  await execute(["git", "checkout", "--detach", "FETCH_HEAD"]);
  await execute(["bun", "install", "--frozen-lockfile"]);
  await execute(["bun", "build", "packages/supervisor/src/index.ts", "--target=bun", "--outdir=deploy/image/dist"]);
  await execute(["bun", "node_modules/playwright/cli.js", "install", "chromium"]);
  // Only the measured supervisor and launcher are copied out of this build stage.
  await Bun.write(
    join(pcRoot, "deploy/image/HermesE2E.Dockerfile"),
    "FROM scratch\nCOPY dist/index.js /opt/pocketcoder/supervisor.js\nCOPY pocketcoder-supervisor /usr/local/bin/pocketcoder-supervisor\n",
  );
  await execute([
    "docker",
    "build",
    "-q",
    "-t",
    "pstdio-hermes-e2e-supervisor",
    "-f",
    "deploy/image/HermesE2E.Dockerfile",
    "deploy/image",
  ]);
  await execute(
    [
      "docker",
      "build",
      "-q",
      "-t",
      "pstdio-hermes-e2e",
      "--build-arg",
      "POCKETCODER_WORKSPACE_IMAGE=pstdio-hermes-e2e-supervisor",
      "-f",
      "cloud/Dockerfile",
      ".",
    ],
    join(import.meta.dir, ".."),
  );
}
