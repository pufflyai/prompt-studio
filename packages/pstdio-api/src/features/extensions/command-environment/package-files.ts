import type { ExtensionPackageFilesApi } from "pst-api-contracts/extension-kernel";
import { createFileMount } from "pst-extensions";

export const createExtensionPackageFilesApi = (sourcePath: string, signal?: AbortSignal): ExtensionPackageFilesApi => {
  const mount = createFileMount(sourcePath, signal);
  return {
    exists: mount.exists,
    readText: mount.readText,
    readBytes: mount.readBytes,
    list: mount.list,
    listDirs: mount.listDirs,
  };
};
