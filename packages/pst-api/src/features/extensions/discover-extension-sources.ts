import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { discoverExtensionPackages, isPreparationHost } from "pst-extensions";
import { runExtensionPreparation } from "./extension-preparation";

// existsSync also returns false for a refused folder. Reporting that as gone would turn its extensions off.
const extensionRootExists = (root: string) => {
  try {
    statSync(root);
    return true;
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw error;
  }
};

export const listExtensionSourcesInWorker = (input: { root: string }) => ({
  rootExists: extensionRootExists(input.root),
  paths: discoverExtensionPackages(input.root).filter((path) => !existsSync(join(path, ".pstdio-installing"))),
});
export const listExtensionSources = async (root: string) =>
  isPreparationHost
    ? runExtensionPreparation<ReturnType<typeof listExtensionSourcesInWorker>>("source.list", { root })
    : listExtensionSourcesInWorker({ root });
