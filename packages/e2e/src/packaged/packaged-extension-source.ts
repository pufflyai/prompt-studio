import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { packWorkspacePackageTarball } from "../local-workspace-registry";

const repoRoot = join(import.meta.dirname, "../../../..");

export const preparePackagedPackageArtifacts = (root: string) =>
  Object.freeze(
    Object.fromEntries(
      ["sdk", "ui"].map((name) => [
        `@pstdio/${name}`,
        packWorkspacePackageTarball(join(repoRoot, "packages", name), root),
      ]),
    ),
  );

// Our own extensions still use the view declarations of the SDK they pin. PS-1683 moves them after that SDK is published.
const pinsSdk = (packagePath: string) =>
  ["extensions", ".pstdio/extensions"].some((folder) => resolve(packagePath).startsWith(join(repoRoot, folder) + sep));

export async function preparePackagedExtensionSource(
  root: string,
  packagePath: string,
  options: {
    install?: boolean;
    offline?: boolean;
    env?: NodeJS.ProcessEnv;
    signal?: AbortSignal;
    packageArtifacts?: Readonly<Record<string, string>>;
    dependencies?: "candidate" | "declared";
  } = {},
) {
  mkdirSync(root, { recursive: true });
  const source = join(root, "extension-source");
  rmSync(source, { recursive: true, force: true });
  // Only UI Canvas has migrated its tree to the new composed view. The general
  // candidate fixture profile still needs the old declarations in other extensions.
  const canvasCandidate =
    options.dependencies === "candidate" && resolve(packagePath) === join(repoRoot, "extensions/canvas");
  const declared = options.dependencies === "declared" || (pinsSdk(packagePath) && !canvasCandidate);
  // Test unpublished APIs through installed public packages, leaving release dependencies unchanged.
  cpSync(packagePath, source, {
    recursive: true,
    filter: (path) => basename(path) !== "node_modules",
  });
  const path = join(source, "package.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  if (!declared) {
    manifest.overrides = {};
    for (const name of ["sdk", "ui"]) {
      if (!manifest.dependencies?.[`@pstdio/${name}`]) continue;
      const artifact =
        options.packageArtifacts?.[`@pstdio/${name}`] ??
        packWorkspacePackageTarball(join(repoRoot, "packages", name), root);
      const tarball = `file:${artifact}`;
      manifest.dependencies[`@pstdio/${name}`] = tarball;
      manifest.overrides[`@pstdio/${name}`] = tarball;
    }
    writeFileSync(path, JSON.stringify(manifest));
  }
  await promisify(execFile)(
    "bun",
    [
      "install",
      ...(options.install ? [] : ["--lockfile-only"]),
      "--ignore-scripts",
      ...(declared && existsSync(join(source, "bun.lock")) ? ["--frozen-lockfile"] : []),
      ...(options.offline ? ["--offline"] : []),
    ],
    { cwd: source, env: options.env, signal: options.signal },
  );
  return source;
}
