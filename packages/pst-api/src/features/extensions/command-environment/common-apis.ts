import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import type { ExtensionManagementApi } from "pst-api-contracts/extension-kernel";
import { workspaceEvents } from "pst-api-contracts/extension-kernel";
import {
  createReadBoundary,
  createWorkspaceFilesMount,
  type InvocationScope,
  type ScopedHostApis,
} from "pst-extensions";
import { resolvePstHome } from "pst-paths";
import { apiLogger } from "../../../lib/logger";
import { enqueueCatalogExtensions } from "../catalog-installation";
import type { ExtensionsRouteDeps } from "../deps";
import { createExtensionConnectionsApi } from "../extension-connection-service";
import { listProjectExtensionInventory } from "../project-extension-inventory";
import { createPublicationStorageAccess } from "../publication/storage-access";
import { createAccountApi } from "./account";
import { createArtifactsApi } from "./artifacts";
import { createDiagnosticsApi } from "./diagnostics";
import { createExtensionFilesApi } from "./extension-files";
import { createFilesApi } from "./files";
import { createExtensionPackageFilesApi } from "./package-files";
import { createScopedHostApis } from "./scoped-host-apis";
import { createSettingsApi } from "./settings";
import type { CommandEnvironmentInput, CommandEnvironmentRuntimeDeps, EnabledSource } from "./types";

import { createWorkspaceFileMount, type FileAccess, resolveWorkspaceFilesPath } from "./workspace-files";

const workspaceSyncStateRoot = (input: { projectId: string; workspaceDir: string; workspaceId?: string }) => {
  const key = createHash("sha256")
    .update(JSON.stringify([input.projectId, input.workspaceId ?? null, resolve(input.workspaceDir)]))
    .digest("hex");
  return join(resolvePstHome({ env: process.env }), "state", "workspace-files", key);
};

// syncDir cannot return what it kept, so the host log is where a user finds files that stopped updating.
const logKeptWorkspaceFile =
  (extensionId: string, workspaceDir: string) => (file: { path: string; reason: "unmanaged" | "edited" }) => {
    const path = join(workspaceDir, ...file.path.split("/"));
    apiLogger.warn(
      { event: "extension.workspace_sync.kept_file", extensionId, path, reason: file.reason },
      `Kept ${path} because Prompt Studio did not write its current content. Edit the source instead, or delete the file to get the current version.`,
    );
  };

export const createCommonCommandApis = (
  deps: ExtensionsRouteDeps,
  enabledSource: EnabledSource,
  input: CommandEnvironmentInput,
  runtimeDeps: CommandEnvironmentRuntimeDeps,
) => {
  const terminal = deps.terminal;
  const manifest = (enabledSource.installedSource.manifest_json ?? {}) as {
    pstdio?: { projectFiles?: { tracked?: boolean } };
  };

  const extensionOwner = deps.extensionProcessOwners.capture(
    input.projectId,
    enabledSource.instance.id,
    enabledSource.installedSource,
  );
  const scopedHostApis = (scope?: InvocationScope, authority?: CommandEnvironmentInput["invocationAuthority"]) => {
    const signal = scope?.signal;
    // Pin identity when the invocation starts, before extension code can await other work.
    const oauthOwner = scope ? deps.extensionConnectionService?.oauth?.currentOwner() : undefined;
    // Static connections and commands that never read a connection still work without an OAuth owner.
    void oauthOwner?.catch(() => undefined);
    const connections = createExtensionConnectionsApi(deps.extensionConnectionService, {
      projectId: input.projectId,
      extensionId: input.extensionId,
      oauthOwner: () => oauthOwner ?? deps.extensionConnectionService.oauth.currentOwner(),
    });
    // Presentation lookups may dispatch another tool. They must stop when their caller returns,
    // without aborting ctx.signal that durable host work can keep using after that return.
    const provisioningWorkspaceId = input.eventId === workspaceEvents.provision.id ? input.workspaceId : undefined;
    const resolveWorkingPath = (access: FileAccess) =>
      resolveWorkspaceFilesPath(
        deps,
        {
          projectId: input.projectId,
          workspaceId: input.workspaceId,
          provisioningWorkspaceId,
          eventId: input.eventId,
        },
        access,
      );
    const workingFiles = input.workspaceDir
      ? createWorkspaceFilesMount(input.workspaceDir, {
          signal,
          syncStateRoot: workspaceSyncStateRoot({ ...input, workspaceDir: input.workspaceDir }),
          onKeptFile: logKeptWorkspaceFile(input.extensionId, input.workspaceDir),
        })
      : undefined;

    const resolveProjectPath = (access: FileAccess) =>
      resolveWorkspaceFilesPath(deps, { projectId: input.projectId, provisioningWorkspaceId }, access);
    const settings = createSettingsApi(deps, {
      extensionId: input.extensionId,
      extensionInstanceId: enabledSource.instance.id,
      installedExtensionId: enabledSource.installedSource.id,
      settings: input.settings,
      signal,
    });

    const apis = {
      account: createAccountApi(deps.accountService, input.projectId, signal, authority?.subject?.kind === "human"),
      artifacts: createArtifactsApi(
        resolveProjectPath,
        {
          ...input,
          assertWritable: createPublicationStorageAccess(deps, {
            projectId: input.projectId,
            extensionId: input.extensionId,
            extensionInstanceId: enabledSource.instance.id,
            source: enabledSource.installedSource,
          }).write,
          onWrite: (...write) => deps.artifactMountWrites.record(...write),
          signal,
        },
        deps,
      ),
      projectFiles: createWorkspaceFileMount(resolveProjectPath, signal),
      workspaceFiles:
        input.workspaceId && workingFiles
          ? {
              ...createWorkspaceFileMount(resolveWorkingPath, signal),
              syncDir: async (dir, files) => {
                const workspaceDir = await resolveWorkingPath("write");
                return createWorkspaceFilesMount(workspaceDir, {
                  syncStateRoot: workspaceSyncStateRoot({ ...input, workspaceDir }),
                  onKeptFile: logKeptWorkspaceFile(input.extensionId, workspaceDir),
                }).syncDir(dir, files);
              },
            }
          : workingFiles,
      packageFiles: createExtensionPackageFilesApi(enabledSource.installedSource.source_path, signal),
      extensionFiles: createExtensionFilesApi({
        name: input.name,
        extensionId: input.extensionId,
        signal,
        resolveRepoPath: resolveProjectPath,
        tracked: manifest.pstdio?.projectFiles?.tracked === true,
      }),
      files: createFilesApi(deps, input.projectId, signal),
      skills: { list: () => createReadBoundary(signal)(() => deps.skillService.list(input.projectId)) },
      settings,
      diagnostics: createDiagnosticsApi(
        {
          extensionId: input.extensionId,
          source: enabledSource.adoptedSource,
          releaseRegistry: deps.extensionUpgradeService?.registry,
          extensionApiMode: deps.extensionApiMode,
        },
        scope,
      ),
      extensions: {
        list: ((options?: { registryOrigins?: boolean }) =>
          createReadBoundary(signal)(() =>
            listProjectExtensionInventory(deps, input.projectId, signal, options?.registryOrigins),
          )) as ExtensionManagementApi["list"],
        // Accepted selections continue after the command ends, so cancellation applies only before acceptance.
        install: async (names: string[]) => {
          signal?.throwIfAborted();
          await enqueueCatalogExtensions(deps.extensionInstallations, names, input.projectId, input.extensionId);
        },
      },
      ...createScopedHostApis(
        deps,
        {
          ...input,
          ownerApproval: input.ownerApproval || authority?.subject?.kind === "human",
          source: enabledSource.installedSource,
          extensionOwner,
        },
        { connections, terminal },
        runtimeDeps,
        scope,
      ),
    } satisfies Omit<ScopedHostApis, "storage" | "resources">;
    return apis;
  };
  return scopedHostApis;
};
