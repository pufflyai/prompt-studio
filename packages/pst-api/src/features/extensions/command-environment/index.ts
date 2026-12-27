import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import type { ExtensionManagementApi, ExtensionProjectContext } from "pst-api-contracts/extension-kernel";
import { workspaceEvents } from "pst-api-contracts/extension-kernel";
import {
  type CommandRunnerEnvironment,
  createReadBoundary,
  createWorkspaceFilesMount,
  type InvocationScope,
  type RuntimeArtifactMount,
  type RuntimeExtensionSettingRecord,
  type ScopedHostApis,
} from "pst-extensions";
import { resolvePstHome } from "pst-paths";
import { apiLogger } from "../../../lib/logger";
import { runWorkspaceProvisioning } from "../../workspaces/provision-coordinator";
import { enqueueCatalogExtensions } from "../catalog-installation";
import type { ExtensionsRouteDeps } from "../deps";
import { createExtensionConnectionsApi } from "../extension-connection-service";
import { findFreePort } from "../extension-process-api";
import { listProjectExtensionInventory } from "../project-extension-inventory";
import { createPublicationStorageAccess } from "../publication/storage-access";
import { createAccountApi } from "./account";
import { createActivityApi } from "./activity";
import { createArtifactsApi } from "./artifacts";
import { createAutomationApi } from "./automation";
import { createDesktopApi } from "./desktop";
import { createDiagnosticsApi } from "./diagnostics";
import { createExtensionFilesApi } from "./extension-files";
import { createFilesApi } from "./files";
import { createExtensionPackageFilesApi } from "./package-files";
import { createAccessCheck } from "./resource-access";
import { restrictResourceLinkMutations } from "./resource-link-mutation";
import { createResourcesApi } from "./resources";
import { createScopedHostApis } from "./scoped-host-apis";
import { createSettingsApi } from "./settings";
import { createStorageApi } from "./storage";
import { type CommandEnvironmentRuntimeDeps, type EnabledSource, findEnabledSource } from "./types";
import { createViewsApi } from "./views";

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

export const createCommandEnvironment = (
  deps: ExtensionsRouteDeps,
  enabledSources: EnabledSource[],
  input: {
    ownerApproval?: boolean;
    protectInputs?: boolean;
    invocationAuthority?: import("pst-api-contracts/extension-kernel").InvocationAuthority;
    artifactMounts?: RuntimeArtifactMount[];
    extensionId: string;
    eventId?: string;
    name: string;
    project: ExtensionProjectContext;
    projectId: string;
    resourceLinksReadOnly?: boolean;
    settings?: RuntimeExtensionSettingRecord[];
    workspaceDir?: string;
    workspaceId?: string;
    workbenchOrigin?: import("pst-api-contracts").WorkbenchOrigin;
  },
  runtimeDeps: CommandEnvironmentRuntimeDeps = { runWorkspaceProvisioning },
): CommandRunnerEnvironment => {
  const enabledSource = findEnabledSource(enabledSources, input.extensionId);
  if (!enabledSource) throw new Error(`Enabled extension instance not found: ${input.extensionId}`);

  const terminal = deps.terminal;
  const manifest = (enabledSource.installedSource.manifest_json ?? {}) as {
    pstdio?: { projectFiles?: { tracked?: boolean } };
  };

  const extensionOwner = deps.extensionProcessOwners.capture(
    input.projectId,
    enabledSource.instance.id,
    enabledSource.installedSource,
  );
  const scopedHostApis = (scope?: InvocationScope, authority?: CommandRunnerEnvironment["invocationAuthority"]) => {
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
    const resourceReads = new AbortController();
    scope?.register(() => resourceReads.abort());
    const resourceSignal = signal ? AbortSignal.any([signal, resourceReads.signal]) : undefined;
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
    const storage = createStorageApi(deps, {
      scope,
      extensionId: input.extensionId,
      extensionInstanceId: enabledSource.instance.id,
      source: enabledSource.installedSource,
      projectId: input.projectId,
      signal,
      privateAuthority: Boolean(authority?.subject),
    });
    const settings = createSettingsApi(deps, {
      extensionId: input.extensionId,
      extensionInstanceId: enabledSource.instance.id,
      installedExtensionId: enabledSource.installedSource.id,
      settings: input.settings,
      signal,
    });

    const apis = {
      resources: {
        ...createResourcesApi(deps, { ...input, signal: resourceSignal }),
        checkAccess: createAccessCheck(deps, {
          projectId: input.projectId,
          extensionId: input.extensionId,
          signal: resourceSignal,
          authority,
        }),
      },
      storage,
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
    } satisfies ScopedHostApis;
    return input.resourceLinksReadOnly ? restrictResourceLinkMutations(apis) : apis;
  };
  const hostApis = scopedHostApis();
  return {
    protectInputs: input.protectInputs,
    invocationAuthority: input.invocationAuthority ?? deps.invocationAuthority?.anonymous(input.projectId),
    project: input.project,
    workspaceId: input.workspaceId,
    ...hostApis,
    notifications: createDesktopApi(deps, input, enabledSource),
    views: createViewsApi(deps, input),
    activity: createActivityApi(deps, { projectId: input.projectId, enabledSource }),
    activityForInvocation: (source) => createActivityApi(deps, { projectId: input.projectId, enabledSource, source }),
    notify: { toast: async () => {} },
    automation: createAutomationApi(() => deps.automationService, {
      projectId: input.projectId,
      extensionId: input.extensionId,
    }),
    process: hostApis.process,
    net: { findFreePort: async (portInput) => findFreePort(portInput?.host) },
    connections: hostApis.connections,
    terminal: hostApis.terminal,
    withScope: scopedHostApis,
  };
};
