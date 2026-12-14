import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { InstallExtensionRequest, UploadExtensionRequest } from "pstdio-api-contracts";
import {
  type ExtensionCatalogEntry,
  ExtensionNotInCatalogError,
  hasConfiguredExtensionCatalog,
} from "../features/extensions/extension-catalog";
import type { InstallExtensionSourceInput } from "../features/extensions/install-extension-source";
import {
  InvalidExtensionFolderError,
  installLocalExtensionFolder,
} from "../features/extensions/local-extension-folder";
import { ProjectNotFoundError } from "./extension-service";
import type { ExtensionUpgradeServiceDeps } from "./extension-upgrade-service";
import { createRegistryExtensionSource } from "./registry-extension-source";

interface ExtensionSourceInstallerDeps {
  deps: ExtensionUpgradeServiceDeps;
  install: NonNullable<ExtensionUpgradeServiceDeps["installExtensionSource"]>;
  catalogEntry: (name: string) => Promise<ExtensionCatalogEntry | undefined>;
  developmentCatalogEntry?: (name: string) => Promise<ExtensionCatalogEntry | undefined>;
  releaseRefFor: (entry: ExtensionCatalogEntry) => string;
}
type ProjectFolderSource = Extract<InstallExtensionRequest["source"], { kind: "project-folder" }>;
type CatalogSource = Extract<InstallExtensionRequest["source"], { kind: "catalog" }>;
type HostFolderSource = Extract<InstallExtensionRequest["source"], { kind: "host-folder" }>;

const projectSourcePath = (repoPath: string | undefined, path: string) => {
  if (!repoPath) throw new InvalidExtensionFolderError("This project has no local folder.");
  if (isAbsolute(path) || path.includes("\\") || path.split("/").some((part) => part === ".." || part === "")) {
    throw new InvalidExtensionFolderError("Source must be a path inside the host project folder.");
  }
  const root = realpathSync(repoPath);
  const candidate = resolve(root, path);
  if (!existsSync(candidate))
    throw new InvalidExtensionFolderError("Source folder does not exist in the host project.");
  const source = realpathSync(candidate);
  const rel = relative(root, source);
  if (rel === ".." || rel.startsWith("../") || rel.startsWith("..\\") || isAbsolute(rel)) {
    throw new InvalidExtensionFolderError("Source leaves the host project folder.");
  }
  return source;
};

export const createExtensionSourceInstaller = (input: ExtensionSourceInstallerDeps) => {
  const { deps, install, catalogEntry, releaseRefFor } = input;
  const registry = createRegistryExtensionSource(deps, install);
  const directRegistryInstall = (source: CatalogSource, options: Omit<InstallExtensionSourceInput, "source">) => {
    if (
      !hasConfiguredExtensionCatalog() &&
      !source.ref &&
      deps.release?.source === "registry" &&
      /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(source.name)
    )
      return install({
        ...options,
        source: source.name,
        registrySource: { url: deps.release.ref.slice(4), id: source.name },
      });
  };
  const registryCatalogInstall = (
    entry: ExtensionCatalogEntry,
    source: CatalogSource,
    options: Omit<InstallExtensionSourceInput, "source">,
  ) => {
    if (entry.origin.kind !== "registry") return;
    if (source.ref)
      throw new Error("A registry extension cannot select a Git branch. Use an explicit development folder.");
    return install({
      ...options,
      source: entry.origin.path,
      installName: options.installName ?? entry.installName,
      registrySource: { url: entry.origin.url, id: entry.origin.path },
    });
  };
  const installGitCatalog = (
    entry: ExtensionCatalogEntry & { origin: Extract<ExtensionCatalogEntry["origin"], { kind: "git" }> },
    source: CatalogSource,
    options: Omit<InstallExtensionSourceInput, "source">,
  ) => {
    const ref = source.ref ?? releaseRefFor(entry);
    const workspaceSource = !source.ref && deps.release?.source === "workspace" && entry.origin.ref === "{hostRelease}";
    const sourcePath =
      workspaceSource && deps.release?.source === "workspace"
        ? join(deps.release.root, entry.origin.path)
        : source.name;
    return install({
      ...options,
      source: sourcePath,
      installName: options.installName ?? source.name,
      ref,
      hostReleaseRef: deps.release?.ref,
      ...(workspaceSource
        ? { skipInstall: true }
        : {
            originSource: { kind: source.ref ? "git" : "release", origin: entry.origin },
          }),
    });
  };
  const installCatalog = async (source: CatalogSource, options: Omit<InstallExtensionSourceInput, "source">) => {
    const direct = directRegistryInstall(source, options);
    if (direct) return direct;
    // An explicit branch selects the original development source, even after discovery replaces delivery origins.
    const entry =
      (source.ref ? await input.developmentCatalogEntry?.(source.name) : undefined) ??
      (await catalogEntry(source.name));
    if (!entry) throw new ExtensionNotInCatalogError(source.name);
    if (
      !source.ref &&
      deps.release?.source === "registry" &&
      entry.origin.ref === "{hostRelease}" &&
      entry.extensionId
    ) {
      return registry.installCatalog(entry, { ...options, installName: options.installName ?? entry.installName });
    }
    if (entry.origin.kind === "registry") return registryCatalogInstall(entry, source, options)!;
    return installGitCatalog({ ...entry, origin: entry.origin }, source, options);
  };
  const installProjectFolder = (source: ProjectFolderSource, options: Omit<InstallExtensionSourceInput, "source">) =>
    install({
      ...options,
      source: projectSourcePath(options.repoPath, source.path),
      ...(source.development ? { force: true, reuseInstalledDependencies: true } : {}),
    });
  const installHostFolder = (source: HostFolderSource, options: Omit<InstallExtensionSourceInput, "source">) => {
    if (!isAbsolute(source.path) || !existsSync(source.path))
      throw new InvalidExtensionFolderError("The folder must be an existing absolute path on this device.");
    if (!existsSync(join(source.path, "package.json")))
      throw new InvalidExtensionFolderError(
        "This folder is not an extension. Choose the folder that holds its package.json.",
      );
    return install({ ...options, source: realpathSync(source.path), linkFolder: source.link === true });
  };
  return async (projectId: string, request: InstallExtensionRequest | UploadExtensionRequest) => {
    const workspace = await deps.workspaceService.getDefault(projectId);
    if (!workspace) throw new ProjectNotFoundError(projectId);
    const options = {
      retainBackup: true,
      installName: request.installName,
      force: request.force,
      skipInstall: request.skipInstall,
      repoPath: workspace.execution_kind === "local" ? (workspace.root_path ?? undefined) : undefined,
    };
    if ("kind" in request)
      return installLocalExtensionFolder({
        name: request.folderName,
        files: request.files,
        install,
        options: { ...options, ...(request.development ? { force: true, reuseInstalledDependencies: true } : {}) },
      });
    if (request.source.kind === "project-folder") return installProjectFolder(request.source, options);
    if (request.source.kind === "host-folder") return installHostFolder(request.source, options);
    return installCatalog(request.source, options);
  };
};
