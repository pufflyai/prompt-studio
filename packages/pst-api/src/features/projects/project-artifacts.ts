import { existsSync } from "node:fs";
import { createSharedArtifactMount } from "../../services/shared-files/artifact-mount";
import { resolveWorkspaceFilesPath } from "../extensions/command-environment/workspace-files";
import { resolveLocalWorkspaceTarget } from "../extensions/command-environment/workspace-target";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { createPublicationStorageAccess } from "../extensions/publication/storage-access";

/** Restoring files is a setup phase, so only this initializing workspace may write them. */
export const restoreProjectArtifacts = (deps: ExtensionsRouteDeps, projectId: string, workspaceId: string) =>
  refreshProjectArtifacts(deps, projectId, { provisioningWorkspaceId: workspaceId });
export const refreshProjectArtifacts = async (
  deps: ExtensionsRouteDeps,
  projectId: string,
  input: { provisioningWorkspaceId: string } | { owners?: ReadonlySet<string>; signal: AbortSignal },
) => {
  const provision = "provisioningWorkspaceId" in input;
  const target = { projectId, provisioningWorkspaceId: provision ? input.provisioningWorkspaceId : undefined };
  const signal = provision ? undefined : input.signal;
  const { workspace } = await resolveLocalWorkspaceTarget(deps, target, "file");
  const files = workspace.provider_capabilities_json?.files;
  if (files === "read" || files === "none") return;
  const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
  if (!snapshot.runtime.artifactMounts.length) return;
  const root = await resolveWorkspaceFilesPath(deps, target, "write");
  if (!provision && !existsSync(root)) return;
  const seen = new Set<string>();
  for (const mount of snapshot.runtime.artifactMounts) {
    signal?.throwIfAborted();
    if (!provision && input.owners && !input.owners.has(mount.extensionId)) continue;
    // The shared reconciler scans all declared mounts under one owner root.
    if (seen.has(mount.extensionId)) continue;
    seen.add(mount.extensionId);
    const enabled = snapshot.enabledSources.find(
      ({ installedSource }) => installedSource.extension_id === mount.extensionId,
    );
    if (!enabled) continue;
    const access = createPublicationStorageAccess(deps, {
      projectId,
      extensionId: mount.extensionId,
      extensionInstanceId: enabled.instance.id,
      source: enabled.installedSource,
    });
    await access.write();
    await createSharedArtifactMount(deps, {
      projectId,
      extensionId: mount.extensionId,
      signal,
      repoRoot: root,
      name: mount.name,
      mountPath: mount.relativePath,
      mountPaths: snapshot.runtime.artifactMounts
        .filter((candidate) => candidate.extensionId === mount.extensionId)
        .map((candidate) => candidate.relativePath),
      assertWritable: access.write,
      resolveWriteRoot: () => resolveWorkspaceFilesPath(deps, target, "write"),
      // Remote writes must reach the same file watches as an outside edit.
      onWrite: provision ? (...write) => deps.artifactMountWrites.record(...write) : undefined,
    }).refresh();
  }
};
