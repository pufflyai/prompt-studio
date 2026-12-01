import { execFileSync } from "node:child_process";

export const extensionSourceRevision = (root: string, configuredRef: string | undefined) => {
  const resolve = (ref: string) => execFileSync("git", ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"], {
    cwd: root, encoding: "utf8",
  }).trim();
  const head = resolve("HEAD");
  if (!configuredRef) return { head, commit: head };
  const commit = resolve(configuredRef);
  if (!/^[0-9a-f]{40}$/.test(configuredRef) && commit !== head)
    throw new Error("The release tag must resolve to the planned build commit.");
  return { head, commit };
};
