import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import {
  gitSourceSchema,
  type InspectInstallTarget,
  type InstallExtensionRequest,
  type InstallTarget,
  inspectInstallTargetSchema,
  type UploadExtensionRequest,
} from "pstdio-api-contracts";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import {
  extensionStorageDirectory,
  isPreparationHost,
  readPackageManifest,
  readPackageManifestMetadata,
} from "pstdio-extensions";
import { parseRegistrySourceRef } from "pstdio-extensions/distribution";
import { resolvePstdioHome } from "pstdio-paths";
import { ProjectNotFoundError } from "../../services/extension-service";
import { parseExtensionSourceRef } from "../../services/extension-source-ref";
import { ExtensionUpgradeUnavailableError } from "../../services/extension-upgrade-unavailable-error";
import { hashExtensionSourceAsync, runExtensionPreparation } from "./extension-preparation";
import { readBaseline } from "./extension-upgrade-baseline";
import { fingerprintUpgradeWorkingTree } from "./extension-upgrade-working-tree";
import { SourceError } from "./github-git";
import { RepoScopedExtensionNeedsProjectFolderError } from "./install-extension-source";
import { installedIdentityPath } from "./installed-identity-path";
import { parseLinkedFolderRef } from "./linked-folder-source";
import type { LifecycleDeps } from "./project-extension-lifecycle";

const folderInfo = (hostFolder: string, extensionApiMode: LifecycleDeps["extensionApiMode"], installName?: string) => {
  if (!isAbsolute(hostFolder) || !existsSync(hostFolder))
    throw new SourceError("Choose an existing folder on this host.", 400);
  const folder = realpathSync(hostFolder);
  const { manifest, diagnostics } = readPackageManifest(folder, { extensionApiMode });
  if (!manifest)
    throw new SourceError(diagnostics.find((d) => d.severity === "error")?.message ?? "Choose an extension folder.");
  return {
    id: manifest.id,
    version: manifest.version,
    displayName: manifest.displayName ?? manifest.name,
    extensionPack: manifest.extensionPack,
    scope: manifest.pstdio?.scope ?? "user",
    installName: installName ?? basename(folder),
  };
};
export const requireInstallAccess = async (
  deps: Pick<LifecycleDeps, "projectService" | "accountService">,
  projectId: string,
  signal?: AbortSignal,
) => {
  const project = await deps.projectService.get(projectId);
  if (!project) throw new ProjectNotFoundError(projectId);
  try {
    await deps.accountService.readManagedProjectPolicy(projectId, signal);
  } catch {
    throw new SourceError(
      "Cannot verify project access. Check your team membership and connection.",
      403,
      "extension_access_denied",
    );
  }
  return project;
};
const describeSource = (path: string, ref?: string | null) => {
  const git = gitSourceSchema.safeParse(parseExtensionSourceRef(ref ?? null)).data;
  if (git) return `${git.url}@${git.commit}#${git.path}`;
  const registry = parseRegistrySourceRef(ref ?? null);
  if (registry) return `PSX ${registry.id}@${registry.version}`;
  return parseLinkedFolderRef(ref)?.path ?? path;
};
const changed = (details?: InstallTarget) =>
  new SourceError(
    "The installed source or affected projects changed. Review installation again.",
    409,
    "extension_target_changed",
    details,
  );
const check = async (deps: LifecycleDeps, projectId: string, request: InspectInstallTarget) => {
  const project = await requireInstallAccess(deps, projectId);
  const info =
    "hostFolder" in request ? folderInfo(request.hostFolder, deps.extensionApiMode, request.installName) : request;
  const { id, scope, installName } = info;
  if (!inspectInstallTargetSchema.safeParse({ id, scope, installName }).success)
    throw new SourceError("Invalid installation target.", 400);
  const workspace = await deps.workspaceService.getDefault(projectId);
  if (!workspace) throw new ProjectNotFoundError(projectId);
  const local = workspace.execution_kind === "local" ? workspace.root_path : null;
  if (scope === "repo" && !local) throw new RepoScopedExtensionNeedsProjectFolderError(id);
  const root = scope === "repo" ? join(local!, ".pstdio", "extensions") : join(resolvePstdioHome(), "extensions");
  const path = installedIdentityPath(root, installName === id ? extensionStorageDirectory(id) : installName, id);
  await deps.extensionService.assertProjectChoice(projectId, canonicalExtensionId(id));
  const view: InstallTarget = {
    host: hostname(),
    project: project.name,
    installName,
    id,
    scope,
    ...("hostFolder" in request
      ? { ...info, expectedSource: await fingerprintForReview(realpathSync(request.hostFolder)) }
      : {}),
  };

  return existingTarget(deps, projectId, view, path, "github" in request ? request.github : undefined);
};
const fingerprintForReview = async (path: string) => {
  try {
    return isPreparationHost
      ? await runExtensionPreparation<string>("install.fingerprint", { path }, { priority: "requested" })
      : fingerprintUpgradeWorkingTree(path, { ignoreGit: true });
  } catch {
    throw new SourceError(
      "Cannot review the current installation. Check the folder and retry.",
      409,
      "extension_target_unreadable",
    );
  }
};
const editState = async (
  path: string,
  fingerprint: string | undefined,
  previous?: string | null,
  ref?: string | null,
) => {
  if (!fingerprint) return "unknown";
  if (previous && (await hashExtensionSourceAsync(path)) !== previous) return "present";
  const original = ref && readBaseline(resolvePstdioHome(), ref);
  if (!original) return "unknown";
  return original === fingerprint ? "none" : "present";
};
const visibleProjects = async (deps: LifecycleDeps, projects: string[]) => {
  const names: string[] = [];
  for (const id of projects) {
    try {
      await deps.accountService.readCachedManagedProjectPolicy(id, { cacheOnly: true });
      const project = await deps.projectService.get(id);
      if (project) names.push(project.name);
    } catch {
      /* Only the count is available when admission cannot be verified. */
    }
  }
  return names;
};
const affectedIds = async (deps: LifecycleDeps, projectId: string, switchOnly: boolean, previous?: string) => {
  if (switchOnly) return [projectId];
  if (!previous) return [];
  return [...new Set(await deps.extensionService.installedSourceProjectIds(previous))].sort();
};
const existingTarget = async (
  deps: LifecycleDeps,
  projectId: string,
  view: InstallTarget,
  path: string,
  github?: { url: string; path: string; commit: string },
) => {
  const { id, installName, scope } = view;
  const records = await deps.extensionService.listProjectExtensionInstances(projectId);
  const active = records.find(
    ({ instance, installedSource }) =>
      instance.enabled && canonicalExtensionId(installedSource.extension_id) === canonicalExtensionId(id),
  );
  const destinationExists = existsSync(path);
  const switchOnly = !destinationExists && !!active;
  if (!destinationExists && !active) return { view, path, fingerprint: undefined };
  const existingPath = destinationExists ? path : active!.installedSource.source_path;
  const previous = destinationExists
    ? await deps.installedExtensionSourcesService.getBySourcePath(path)
    : active!.installedSource;
  const manifest = readPackageManifestMetadata(existingPath).manifest;
  const currentId = previous?.extension_id ?? manifest?.id;
  if (previous && manifest && canonicalExtensionId(manifest.id) !== canonicalExtensionId(previous.extension_id))
    throw changed();
  if (!currentId || canonicalExtensionId(currentId) !== canonicalExtensionId(id))
    throw new SourceError(
      "Another package occupies this folder. Choose a different install name.",
      409,
      "extension_identity_conflict",
    );
  if (previous && !switchOnly) await deps.extensionService.assertInstalledSourceChoice(previous.id);
  const projects = await affectedIds(deps, projectId, switchOnly, previous?.id);
  const fingerprint = destinationExists ? await fingerprintForReview(path) : undefined;
  const provider = active?.installedSource;
  const affectedProjects = await visibleProjects(deps, projects);
  const activeSource =
    provider && provider.id !== previous?.id ? describeSource(provider.source_path, provider.source_ref) : undefined;
  const binding = [
    projectId,
    id,
    path,
    scope,
    installName,
    github ? [github.url, github.path, github.commit] : null,
    active?.instance.id,
    provider?.id,
    provider?.source_hash,
    provider?.source_ref,
    switchOnly,
    previous?.id,
    previous?.source_ref,
    previous?.source_hash,
    projects,
    fingerprint,
  ];

  view.existing = {
    id: currentId,
    version: previous?.version ?? manifest?.version ?? null,
    source: describeSource(existingPath, previous?.source_ref),
    switchOnly,
    activeSource,
    affectedProjects,
    otherAffectedProjectCount: projects.length - affectedProjects.length,
    localEdits: await editState(path, fingerprint, previous?.source_hash, previous?.source_ref),
    expectedTarget: createHash("sha256").update(JSON.stringify(binding)).digest("hex"),
  };
  return { view, path, fingerprint };
};
export const inspectInstallTarget = async (deps: LifecycleDeps, projectId: string, input: InspectInstallTarget) =>
  (await check(deps, projectId, input)).view;
type Request = InstallExtensionRequest | UploadExtensionRequest;
export const reviewTarget = async (deps: LifecycleDeps, projectId: string, request: Request, folder: string) => {
  if (request.expectedSource && request.expectedSource !== (await fingerprintForReview(folder)))
    throw new SourceError("The chosen folder changed. Inspect it again.", 409, "extension_source_changed");
  const { manifest } = readPackageManifestMetadata(folder);
  if (!manifest) throw new SourceError("Choose a folder containing a valid extension.");
  const git = "source" in request && request.source.kind === "github" ? request.source : undefined;
  const scope = manifest.pstdio?.scope ?? "user";
  if (
    (request.expectedId && request.expectedId !== manifest.id) ||
    (request.expectedScope && request.expectedScope !== scope)
  )
    throw changed();
  const github = git ? { url: git.url, commit: git.commit, path: git.path } : undefined;
  const installName =
    request.installName ??
    (git || ("source" in request && request.source.kind === "catalog") ? manifest.id : basename(folder));
  const input = { id: manifest.id, scope, installName, github };
  const verify = async () => {
    const target = await check(deps, projectId, input);
    const expected = target.view.existing?.expectedTarget;
    if (request.expectedTarget !== expected || (expected && !request.force)) throw changed(target.view);
    return {
      path: target.path,
      id: manifest.id,
      fingerprint: target.fingerprint,
      expectedSource: request.expectedSource,
    };
  };
  const reviewedTarget = await verify();
  return {
    reviewedTarget,
    verify: async () => {
      // New destinations have no replacement token, but the workspace can still move.
      if ((await verify()).path !== reviewedTarget.path) throw changed();
    },
  };
};

export const prepareReviewedInstall = async (
  deps: LifecycleDeps,
  projectId: string,
  input: Request,
  signal?: AbortSignal,
) => {
  if (!deps.extensionUpgradeService)
    throw new ExtensionUpgradeUnavailableError("Extension installation is unavailable.");
  const reviewed =
    ("source" in input && (input.source.kind === "github" || input.source.kind === "catalog")) ||
    input.expectedTarget ||
    input.expectedId ||
    input.expectedSource;
  if (reviewed) await requireInstallAccess(deps, projectId, signal);
  let verify: Awaited<ReturnType<typeof reviewTarget>>["verify"] | undefined;
  const review = async (path: string) => {
    const result = await reviewTarget(deps, projectId, input, path);
    verify = result.verify;
    return result.reviewedTarget;
  };
  const source = await deps.extensionUpgradeService.installSource(
    projectId,
    input,
    reviewed ? review : undefined,
    signal,
  );

  return { source, verify };
};
