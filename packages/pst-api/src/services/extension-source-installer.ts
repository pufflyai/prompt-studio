import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { InstallExtensionRequest, UploadExtensionRequest } from "pst-api-contracts";
import { requireExtensionRegistry } from "../features/extensions/extension-catalog";
import { createSharedNamedSourceCheckout } from "../features/extensions/extension-source-checkout";
import { SourceError } from "../features/extensions/github-git";
import { prepareGitHub } from "../features/extensions/github-source";
import type { InstallExtensionSourceInput } from "../features/extensions/install-extension-source";
import {
  InvalidExtensionFolderError,
  installLocalExtensionFolder,
} from "../features/extensions/local-extension-folder";
import { isRetiredExtension } from "../features/extensions/retired-extensions";
import { ProjectNotFoundError } from "./extension-service";
import type { ExtensionUpgradeServiceDeps } from "./extension-upgrade-service";

interface ExtensionSourceInstallerDeps {
  deps: ExtensionUpgradeServiceDeps;
  install: NonNullable<ExtensionUpgradeServiceDeps["installExtensionSource"]>;
}
type ReviewTarget = (path: string) => Promise<InstallExtensionSourceInput["reviewedTarget"]>;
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

const installHostFolder = (
  install: ExtensionSourceInstallerDeps["install"],
  source: HostFolderSource,
  options: Omit<InstallExtensionSourceInput, "source">,
) => {
  if (!isAbsolute(source.path) || !existsSync(source.path))
    throw new InvalidExtensionFolderError("The folder must be an existing absolute path on this device.");
  if (!existsSync(join(source.path, "package.json")))
    throw new InvalidExtensionFolderError(
      "This folder is not an extension. Choose the folder that holds its package.json.",
    );
  return install({ ...options, source: realpathSync(source.path), linkFolder: source.link === true });
};

const installGitHub = async (
  install: ExtensionSourceInstallerDeps["install"],
  github: Extract<InstallExtensionRequest["source"], { kind: "github" }>,
  options: Omit<InstallExtensionSourceInput, "source">,
  signal?: AbortSignal,
) => {
  const dir = await mkdtemp(join(tmpdir(), "pstdio-selected-"));
  try {
    const preparedSource = await prepareGitHub(github, dir, signal, options.extensionApiMode);
    return await install({
      ...options,
      source: github.expectedId,
      installName: options.installName ?? github.expectedId,
      preparedSource,
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

export const createExtensionSourceInstaller = (input: ExtensionSourceInstallerDeps) => {
  const { deps } = input;
  const installCatalog = async (
    source: CatalogSource,
    options: Omit<InstallExtensionSourceInput, "source">,
    review?: ReviewTarget,
  ) => {
    if (source.ref)
      throw new SourceError(
        "A branch requires a GitHub repository URL. Use pst extensions add https://github.com/owner/repo --path folder --branch branch.",
        400,
        "github_url_required",
      );
    if (isRetiredExtension(source.name))
      throw new SourceError("This extension has been retired from PSX.", 404, "extension_retired");
    if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(source.name))
      throw new SourceError("Use a full PSX extension ID such as acme.bookmarks.", 400, "extension_id_required");
    const url = requireExtensionRegistry(deps.release);
    if (!review) return input.install({ ...options, source: source.name, registrySource: { id: source.name, url } });
    // Scope belongs to the verified package, not the catalogue listing. Review
    // its actual destination before dependency setup or extension execution.
    const checkout = await createSharedNamedSourceCheckout([source.name], {
      hostReleaseRef: `psx:${url}`,
      extensionApiMode: options.extensionApiMode,
      signal: options.signal,
    });
    try {
      const preparedSource = await checkout.prepareNamedSource(source.name, "", undefined, options.signal);
      const reviewedTarget = await review(preparedSource.path);
      return await input.install({
        ...options,
        source: source.name,
        preparedSource,
        reviewedTarget,
        force: !!reviewedTarget?.fingerprint,
      });
    } finally {
      checkout.cleanup();
    }
  };
  return async (
    projectId: string,
    request: InstallExtensionRequest | UploadExtensionRequest,
    review?: ReviewTarget,
    signal?: AbortSignal,
  ) => {
    const install: typeof input.install = async (options) => {
      if (!review) return input.install(options);
      const reviewedTarget = await review(options.preparedSource?.path ?? options.source);
      return input.install({ ...options, reviewedTarget, force: !!reviewedTarget?.fingerprint });
    };
    const installProjectFolder = (source: ProjectFolderSource, options: Omit<InstallExtensionSourceInput, "source">) =>
      install({
        ...options,
        source: projectSourcePath(options.repoPath, source.path),
        ...(source.development ? { force: true, reuseInstalledDependencies: true } : {}),
      });
    const workspace = await deps.workspaceService.getDefault(projectId);
    if (!workspace) throw new ProjectNotFoundError(projectId);
    const options = {
      retainBackup: true,
      extensionApiMode: deps.extensionApiMode,
      signal,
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
    if (request.source.kind === "host-folder") return installHostFolder(install, request.source, options);
    if (request.source.kind === "github") {
      if (!review) throw new SourceError("Review the extension before installing.", 409);
      return installGitHub(install, request.source, options, signal);
    }
    return installCatalog(request.source, options, review);
  };
};
