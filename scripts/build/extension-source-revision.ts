import { execFileSync } from "node:child_process";

// Release metadata and archived files must come from the requested checkout, even inside a Git hook.
export const extensionSourceGitEnvironment = (environment = process.env) =>
  Object.fromEntries(Object.entries(environment).filter(([name]) => !name.toUpperCase().startsWith("GIT_")));

export const extensionSourceGit = (root: string, args: string[], environment = process.env) =>
  execFileSync("git", args, { cwd: root, env: extensionSourceGitEnvironment(environment), encoding: "utf8" }).trim();

export const extensionSourceRevision = (root: string, configuredRef: string | undefined, environment = process.env) => {
  const resolve = (ref: string) =>
    extensionSourceGit(root, ["rev-parse", "--verify", "--end-of-options", ref + "^{commit}"], environment);
  const head = resolve("HEAD");
  if (!configuredRef) return { head, commit: head };
  const commit = resolve(configuredRef);
  if (!/^[0-9a-f]{40}$/.test(configuredRef) && commit !== head)
    throw new Error("The release tag must resolve to the planned build commit.");
  return { head, commit };
};
