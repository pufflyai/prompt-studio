import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { resolvePstHome } from "pst-paths";

export const pstHomeRoot = () => resolvePstHome();

export const pstExtensionsRoot = () => join(pstHomeRoot(), "extensions");

/**
 * Walks each subdirectory of `extensionsDir`. The manifest reader validates
 * whether each directory is a valid extension package downstream.
 */
export const discoverExtensionPackages = (extensionsDir: string) => {
  if (!existsSync(extensionsDir)) return [];

  return readdirSync(extensionsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(extensionsDir, entry.name))
    .sort();
};

export const discoverExtensionPackagesInUserRoot = () => discoverExtensionPackages(pstExtensionsRoot());
