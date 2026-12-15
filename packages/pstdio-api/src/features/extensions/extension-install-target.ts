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
import { resolvePstdioHome } from "pstdio-paths";
import { ProjectNotFoundError } from "../../services/extension-service";
import { parseExtensionSourceRef } from "../../services/extension-source-ref";
import { hashExtensionSourceAsync, runExtensionPreparation } from "./extension-preparation";
import { fingerprintUpgradeWorkingTree } from "./extension-upgrade-working-tree";
import { SourceError } from "./github-git";
import { RepoScopedExtensionNeedsProjectFolderError } from "./install-extension-source";
import { installedIdentityPath } from "./installed-identity-path";
import type { LifecycleDeps } from "./project-extension-lifecycle";

const folderInfo = (hostFolder: string, installName?: string) => {
  if (!isAbsolute(hostFolder) || !existsSync(hostFolder))
    throw new SourceError("Choose an existing folder on this host.", 400);
  const folder = realpathSync(hostFolder);
  const { manifest, diagnostics } = readPackageManifest(folder);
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
const editState = (edited: boolean) => (edited ? ("present" as const) : ("none" as const));
const changed = () =>
  new SourceError(
    "The installed source or affected projects changed. Review installation again.",
    409,
    "extension_target_changed",
  );
const check = async (deps: LifecycleDeps, projectId: string, request: InspectInstallTarget) => {
  const project = await deps.projectService.get(projectId);
  if (!project) throw new ProjectNotFoundError(projectId);
  const info = "hostFolder" in request ? folderInfo(request.hostFolder, request.installName) : request;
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
    ...("hostFolder" in request ? info : {}),
  };
  if (!existsSync(path)) return { view, path, fingerprint: undefined };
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
const existingTarget = async (
  deps: LifecycleDeps,
  projectId: string,
  view: InstallTarget,
  path: string,
  github?: { url: string; path: string; commit: string },
) => {
  const { id, installName, scope } = view;
  const previous = await deps.installedExtensionSourcesService.getBySourcePath(path);
  const manifest = readPackageManifestMetadata(path).manifest;
  const currentId = previous?.extension_id ?? manifest?.id;
  if (previous && manifest && canonicalExtensionId(manifest.id) !== canonicalExtensionId(previous.extension_id))
    throw changed();
  if (!currentId || canonicalExtensionId(currentId) !== canonicalExtensionId(id))
    throw new SourceError(
      "Another package occupies this folder. Choose a different install name.",
      409,
      "extension_identity_conflict",
    );
  if (previous) await deps.extensionService.assertInstalledSourceChoice(previous.id);
  const projects = previous
    ? [...new Set(await deps.extensionService.installedSourceProjectIds(previous.id))].sort()
    : [];
  const fingerprint = await fingerprintForReview(path);
  const binding = [
    projectId,
    id,
    path,
    scope,
    installName,
    github ? [github.url, github.path, github.commit] : null,
    previous?.id,
    previous?.source_ref,
    previous?.source_hash,
    projects,
    fingerprint,
  ];
  const git = gitSourceSchema.safeParse(parseExtensionSourceRef(previous?.source_ref ?? null)).data;
  const edited = previous?.source_hash ? (await hashExtensionSourceAsync(path)) !== previous.source_hash : undefined;
  view.existing = {
    id: currentId,
    version: previous?.version ?? manifest?.version ?? null,
    source: git ? `${git.url}@${git.commit}#${git.path}` : path,
    affectedProjects: projects.includes(projectId) ? [view.project] : [],
    otherAffectedProjectCount: projects.filter((p) => p !== projectId).length,
    localEdits: edited === undefined ? "unknown" : editState(edited),
    expectedTarget: createHash("sha256").update(JSON.stringify(binding)).digest("hex"),
  };
  return { view, path, fingerprint };
};
export const inspectInstallTarget = async (deps: LifecycleDeps, projectId: string, input: InspectInstallTarget) =>
  (await check(deps, projectId, input)).view;
type Request = InstallExtensionRequest | UploadExtensionRequest;
export const reviewTarget = async (deps: LifecycleDeps, projectId: string, request: Request, folder: string) => {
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
  const installName = request.installName ?? (git ? manifest.id : basename(folder));
  const input = { id: manifest.id, scope, installName, github };
  const verify = async () => {
    const target = await check(deps, projectId, input);
    const expected = target.view.existing?.expectedTarget;
    if (request.expectedTarget !== expected || (expected && !request.force)) throw changed();
    return { path: target.path, id: manifest.id, fingerprint: target.fingerprint };
  };
  return { reviewedTarget: await verify(), verify };
};
