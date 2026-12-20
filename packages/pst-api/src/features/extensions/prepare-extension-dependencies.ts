import { existsSync, symlinkSync, unlinkSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseRegistrySourceRef } from "pstdio-extensions/distribution";
import { installedDependencyHash } from "./hash-extension-dependency-inputs";
import { installDependencies, shouldInstallDependencies } from "./install-extension-dependencies";
import {
  copyUsableNodeModules,
  linkUsableNodeModules,
  localDirectoryDependencies,
} from "./install-extension-source-node-modules";
import type { InstallExtensionSourceInput } from "./install-extension-source-types";
import { trackPreparationStage } from "./preparation-stages";

const linkInstalledDependencies = (sourcePath: string, targetPath: string, installPath: string) => {
  if (!existsSync(targetPath)) return false;
  if (installedDependencyHash(sourcePath) !== installedDependencyHash(targetPath)) return false;
  const installedNodeModules = join(targetPath, "node_modules");
  const stagedNodeModules = join(installPath, "node_modules");
  if (!existsSync(installedNodeModules) || existsSync(stagedNodeModules)) return false;
  symlinkSync(installedNodeModules, stagedNodeModules, "junction");
  return true;
};

// Keep the relative layout named in the frozen lockfile without writing into
// the author's checkout. Only links outside the staged package need mirroring.
const installLocalDependencies = async (
  source: string,
  installPath: string,
  dependencies: string[],
  input: InstallExtensionSourceInput,
) => {
  const siblings = new Set<string>();
  let depth = 0;
  for (const dependency of dependencies) {
    const path = relative(source, dependency);
    if (isAbsolute(path)) continue;
    const parts = path.split(sep);
    const index = parts.findIndex((part) => part !== "..");
    if (index > 0) {
      depth = Math.max(depth, index);
      siblings.add(join(...parts.slice(0, index + 1)));
    }
  }
  if (!siblings.size || source === installPath) return installDependencies(installPath, input);
  const root = await mkdtemp(join(tmpdir(), "extension-deps-"));
  const stage = trackPreparationStage([root]);
  try {
    const staged = join(root, ...source.split(sep).slice(-depth));
    await cp(installPath, staged, { recursive: true, verbatimSymlinks: true });
    for (const sibling of siblings) {
      const link = resolve(staged, sibling);
      await mkdir(dirname(link), { recursive: true });
      await symlink(resolve(source, sibling), link, "junction");
    }
    await installDependencies(staged, input);
    await copyUsableNodeModules(staged, installPath);
  } finally {
    await rm(root, { recursive: true, force: true });
    stage.release();
  }
};

type PreparedExtensionSource =
  | { kind: "local"; path: string; ref?: string }
  | { kind: "named"; name: string; path: string; ref: string };

export const prepareInstallDependencies = async (input: {
  installInput: InstallExtensionSourceInput;
  installPath: string;
  source: PreparedExtensionSource;
  targetPath: string;
}) => {
  const { installInput, installPath, source, targetPath } = input;
  // Review fingerprints exclude node_modules. A verified replacement must build its own dependencies.
  const reviewedRelease = installInput.reviewedUpgrade && parseRegistrySourceRef(source.ref);
  let linkedInstalledDependencies =
    !reviewedRelease && (installInput.reuseInstalledDependencies || installInput.skipInstall)
      ? linkInstalledDependencies(source.path, targetPath, installPath)
      : false;

  if (installInput.skipInstall && source.kind === "local") {
    linkUsableNodeModules(source.path, installPath);
  }

  if (installInput.skipInstall || !shouldInstallDependencies(installPath)) return linkedInstalledDependencies;

  if (linkedInstalledDependencies) {
    unlinkSync(join(installPath, "node_modules"));
    linkedInstalledDependencies = false;
  }
  const local = source.kind === "local" ? localDirectoryDependencies(source.path) : [];
  if (local.length) {
    await installLocalDependencies(source.path, installPath, local, installInput);
  } else {
    const releaseUpgrade = source.kind === "named" && installInput.upgradeFromVersion != null;
    await installDependencies(installPath, {
      ...installInput,
      production: releaseUpgrade || !installInput.reuseInstalledDependencies,
    });
  }
  return linkedInstalledDependencies;
};
