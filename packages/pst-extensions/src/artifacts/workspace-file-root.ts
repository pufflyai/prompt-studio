import { realpath } from "node:fs/promises";
import { join, posix, relative } from "node:path";
import { canonicalStoragePath } from "pst-api-contracts/extension-host";
import { isExtensionIdentityBackup } from "./extension-identity-backup";
import { ARTIFACT_MOUNT_ROOT } from "./extension-storage-path";
import { normalizeMountRelativePath, type SafeFileRoot, type SafeResolvedPath } from "./safe-file-root";
import { WorkspaceFileAccessError } from "./workspace-file-access-error";

const assertOutsideGit = (path: string) => {
  if (path.split(/[\\/]/).some((part) => part.toLowerCase() === ".git"))
    throw new WorkspaceFileAccessError(
      "Git metadata is unavailable through workspace file operations.",
      "git-metadata",
    );
};

/** Browsing and entry actions exclude Git metadata, including aliases that resolve into it. */
export const protectWorkspaceFileRoot = (root: SafeFileRoot) => {
  const normalizedPath = (path: string) => {
    const normalized = canonicalStoragePath(normalizeMountRelativePath(path));
    assertOutsideGit(normalized);
    return normalized;
  };
  const assertResolved = async (resolved: SafeResolvedPath) => {
    assertOutsideGit(relative((await root.resolveExisting("")).realPath, resolved.realPath));
    return resolved;
  };
  const resolveExisting = async (path: string) => assertResolved(await root.resolveExisting(normalizedPath(path)));
  return {
    resolveExisting,
    // A non-link directory read from a verified parent only needs one realpath
    // check. Resolve storage owners normally so their migrations still run.
    resolveSearchDirectory: async (parent: SafeResolvedPath, name: string) => {
      if (name.toLowerCase() === ".git" || name.includes("\\")) return;
      const path = posix.join(parent.relativePath, name);
      if (parent.relativePath === ARTIFACT_MOUNT_ROOT) return resolveExisting(path);
      const child = join(parent.realPath, name);
      if (isExtensionIdentityBackup(child)) return;
      if ((await realpath(child)) !== child) return;
      return { relativePath: path, realPath: child, operationPath: child };
    },
    tryResolveExisting: async (path: string) => {
      const resolved = await root.tryResolveExisting(normalizedPath(path));
      return resolved ? assertResolved(resolved) : undefined;
    },
    resolveForWrite: async (path: string) => {
      const normalized = normalizedPath(path);
      // Entry creation requires an existing parent. Check its real path before a writer can
      // create anything through a symlink into metadata.
      await resolveExisting(posix.dirname(normalized));
      return assertResolved(await root.resolveForWrite(normalized));
    },
  };
};
