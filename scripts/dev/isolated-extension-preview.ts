import { readFileSync, realpathSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";

export const resolveExtensionPreview = (repoRoot: string, containerRoot: string, source: string) => {
  const folder = realpathSync(resolve(source));
  const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { name?: string };
  const name = manifest.name ?? basename(folder);
  const fromRoot = relative(realpathSync(repoRoot), folder);
  if (!isAbsolute(fromRoot) && fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`)) {
    return { name, path: [containerRoot, ...fromRoot.split(sep)].join("/") };
  }
  const path = "/workspace/extension-preview";
  return { name, path, mount: { source: folder, target: path } };
};
