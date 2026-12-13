import { spawnSync } from "node:child_process";

export const managedPreviewBuilder = (cwd: string) => {
  const builder = process.env.PSTDIO_ISOLATED_BUILDER;
  if (!builder) return undefined;
  const expected = process.env.PSTDIO_ISOLATED_DOCKER_DAEMON;
  const daemon = spawnSync("docker", ["info", "--format", "{{.ID}}"], { cwd, encoding: "utf8" });
  if (!expected || daemon.status !== 0 || daemon.stdout.trim() !== expected)
    throw new Error("Docker no longer points to the managed preview's daemon.");
  return builder;
};
