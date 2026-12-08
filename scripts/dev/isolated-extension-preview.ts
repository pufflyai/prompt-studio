import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";

export const resolveExtensionPreview = (repoRoot: string, containerRoot: string, source: string) => {
  const folder = realpathSync(resolve(source));
  const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as { name?: string };
  const name = basename(manifest.name ?? folder);
  const fromRoot = relative(realpathSync(repoRoot), folder);
  if (!isAbsolute(fromRoot) && fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`)) {
    return { name, path: [containerRoot, ...fromRoot.split(sep)].join("/") };
  }
  const path = "/workspace/extension-preview";
  return { name, path, mount: { source: folder, target: path } };
};

interface PreviewStack {
  compose: string[];
  service: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export const watchExtensionPreview = (preview: { path: string; name: string }, stack: PreviewStack) => {
  // Compose forwards the token from the process environment without putting it in the command line.
  const args = [
    "compose",
    ...stack.compose,
    "exec",
    "-T",
    "-w",
    "/workspace/project",
    "-e",
    "PSTDIO_API_TOKEN",
    "-e",
    "PSTDIO_API_URL",
    stack.service,
    "/home/bun/.local/bin/pstdio",
    "extensions",
    "dev",
    preview.path,
    "--name",
    preview.name,
  ];
  const result = spawnSync("docker", args, { cwd: stack.cwd, env: stack.env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
};
