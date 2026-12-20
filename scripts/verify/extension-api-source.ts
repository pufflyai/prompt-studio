import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

// Release tags and stable-line candidates can still use the original workspace layout.
export const extensionApiFile = "packages/pst-api-contracts/src/extension-kernel/types/extension.ts";
const paths = [extensionApiFile, "packages/pstdio-api-contracts/src/extension-kernel/types/extension.ts"];

export const candidateExtensionApiFile = (root: string) => {
  const file = paths.map((path) => join(root, path)).find(existsSync);
  if (!file) throw new Error(`Missing extension API declaration in ${root}`);
  return file;
};

export const extensionApiSourceAt = (root: string, ref: string) => {
  for (const file of paths) {
    const source = spawnSync("git", ["show", `${ref}:${file}`], { cwd: root, encoding: "utf8" });
    if (source.status === 0) return source.stdout;
  }
  return null;
};
