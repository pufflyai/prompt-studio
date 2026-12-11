import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { isPreparationHost } from "pstdio-extensions";
import { createRegistryClient } from "pstdio-extensions/distribution";
import { requireGitExecutable } from "pstdio-wt";
import { initialRegistryRelease } from "./extension-bootstrap";
import {
  findExtensionCatalogEntry,
  type GitExtensionOrigin,
  getExtensionCatalog,
  hasConfiguredExtensionCatalog,
  packagedExtensionCatalog,
  selectExtensionCatalogEntry,
} from "./extension-catalog";
import { runExtensionPreparation } from "./extension-preparation";
import { type CommandOptions, type CommandResult, runCommand } from "./install-extension-dependencies";
import type { InstallExtensionSourceInput, PreparedNamedInstallSource } from "./install-extension-source-types";
import { trackPreparationStage } from "./preparation-stages";
import { expectedSourceCommit, verifySourceCommit } from "./release-source-commit";
import { resolveRegistrySource } from "./resolve-install-source";

// Extension sources come from https remotes, or from local repositories that a catalog file names.
// Every other transport is refused, including `ext::`, which runs commands.
export const extensionSourceGitConfig = [
  "-c",
  "protocol.allow=never",
  "-c",
  "protocol.https.allow=always",
  "-c",
  "protocol.file.allow=always",
];

export const isExtensionSourceUrl = (url: string) => url.startsWith("https://") || url.startsWith("file://");

// A hook or IDE can select its own repository through the environment. Keep transport and
// credential settings, but make all object, ref and worktree access local to the checkout.
const checkoutGitVariables = new Set([
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_COMMON_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_QUARANTINE_PATH",
  "GIT_NAMESPACE",
  "GIT_GRAFT_FILE",
  "GIT_SHALLOW_FILE",
  "GIT_REPLACE_REF_BASE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_PREFIX",
]);

// Fetching a ref instead of `clone --branch` lets the ref be a branch, a tag, or a full commit SHA.
const cloneRepoSparse = async (
  checkoutPath: string,
  paths: string[],
  run: (command: string, args: string[], options: CommandOptions) => Promise<CommandResult>,
  repositoryUrl: string,
  ref?: string,
  signal?: AbortSignal,
  expectedCommit?: string,
) => {
  const executable = requireGitExecutable();
  const redirected = Object.keys(process.env).filter((name) => checkoutGitVariables.has(name.toUpperCase()));
  const env = redirected.length ? { ...process.env } : undefined;
  if (env) for (const name of redirected) delete env[name];
  const target = `${repositoryUrl}${ref ? ` at ${ref}` : ""}`;
  const git = async (args: string[], failure: string) => {
    signal?.throwIfAborted();
    const result = await run(executable, args, { cwd: checkoutPath, env, ...(signal ? { signal } : {}) });
    signal?.throwIfAborted();
    if (result.exitCode !== 0) throw new Error(`${failure}: ${result.stderr.trim() || result.stdout.trim()}`);
    return result.stdout.trim();
  };

  mkdirSync(checkoutPath, { recursive: true });
  await git(["init"], `Failed to create a checkout for ${target}`);
  // `--` keeps a stored URL or ref that starts with `-` from being read as an option.
  await git(["remote", "add", "--", "origin", repositoryUrl], `Failed to add remote ${repositoryUrl}`);
  await git(["sparse-checkout", "set", ...paths], `Failed to fetch ${paths.join(", ")}`);
  await git(
    [...extensionSourceGitConfig, "fetch", "--depth", "1", "--filter=blob:none", "--", "origin", ref ?? "HEAD"],
    `Failed to fetch ${target}`,
  );
  if (expectedCommit)
    verifySourceCommit(
      await git(["rev-parse", "FETCH_HEAD^{commit}"], "Failed to verify the fetched commit"),
      expectedCommit,
    );
  // A partial clone downloads file contents during checkout, so checkout also needs the transport limits.
  await git([...extensionSourceGitConfig, "checkout", "FETCH_HEAD"], `Failed to check out ${target}`);
  const commit = await git(["rev-parse", "HEAD"], "Failed to resolve the installed commit");
  verifySourceCommit(commit, expectedCommit);
  return commit;
};

const packagedEntry = (installName: string) => selectExtensionCatalogEntry(packagedExtensionCatalog, installName);

export const namedSourceRef = (commit: string, source: GitExtensionOrigin | string) => {
  const origin = typeof source === "string" ? packagedEntry(source)?.origin : source;
  if (!origin) throw new Error(`No catalog entry for extension: ${source}`);
  return `${origin.url}@${commit}#${origin.path}`;
};

const originRef = (origin: GitExtensionOrigin, explicitRef?: string, hostReleaseRef?: string) => {
  if (explicitRef) return explicitRef;
  if (origin.ref !== "{hostRelease}") return origin.ref;
  if (hostReleaseRef) return hostReleaseRef;
  throw new Error(`Catalog origin ${origin.url}#${origin.path} requires a host release ref`);
};

export const prepareNamedSource = async (
  name: string,
  tempDir: string,
  explicitRef?: string,
  signal?: AbortSignal,
  hostReleaseRef?: string,
  initial = false,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
) => {
  if (
    !hasConfiguredExtensionCatalog() &&
    !explicitRef &&
    hostReleaseRef?.startsWith("psx:") &&
    /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(name)
  ) {
    const registry = createRegistryClient(hostReleaseRef.slice(4));
    const release =
      (initial && (await initialRegistryRelease(hostReleaseRef.slice(4), name, signal, extensionApiMode))) ||
      (await registry.latest(name, extensionApiMode.apiVersion, signal));
    return resolveRegistrySource(
      { source: name, signal, extensionApiMode },
      { url: hostReleaseRef.slice(4), id: name, release },
      tempDir,
    );
  }
  const entry = await findExtensionCatalogEntry(name);
  if (!entry) throw new Error(`No catalog entry for extension: ${name}`);
  if (entry.origin.kind === "registry") {
    if (explicitRef) throw new Error("A registry extension cannot select a Git branch");
    const registry = createRegistryClient(entry.origin.url);
    const release =
      (initial && (await initialRegistryRelease(entry.origin.url, entry.origin.path, signal, extensionApiMode))) ||
      (await registry.latest(entry.origin.path, extensionApiMode.apiVersion, signal));
    return resolveRegistrySource(
      { source: name, signal, extensionApiMode },
      { url: entry.origin.url, id: entry.origin.path, release },
      tempDir,
    );
  }
  if (
    !hasConfiguredExtensionCatalog() &&
    !explicitRef &&
    hostReleaseRef?.startsWith("psx:") &&
    entry.origin.ref === "{hostRelease}" &&
    entry.extensionId
  ) {
    const registry = createRegistryClient(hostReleaseRef.slice(4));
    const release =
      (initial &&
        (await initialRegistryRelease(hostReleaseRef.slice(4), entry.extensionId, signal, extensionApiMode))) ||
      (await registry.latest(entry.extensionId, extensionApiMode.apiVersion, signal));
    return resolveRegistrySource(
      { source: name, signal, extensionApiMode },
      { url: hostReleaseRef.slice(4), id: entry.extensionId, release },
      tempDir,
    );
  }
  const ref = originRef(entry.origin, explicitRef, hostReleaseRef);
  const prepare = explicitRef ? prepareGitExtensionSource : prepareReleaseExtensionSource;
  return prepare(entry.origin, tempDir, ref, signal);
};

export const prepareGitExtensionSource = async (
  origin: GitExtensionOrigin,
  tempDir: string,
  releaseRef: string,
  signal?: AbortSignal,
  expectedCommit?: string,
) => {
  const checkoutPath = join(tempDir, "extension-source");
  try {
    const commit = await cloneRepoSparse(
      checkoutPath,
      [origin.path],
      runCommand,
      origin.url,
      releaseRef,
      signal,
      expectedCommit,
    );
    return { path: join(checkoutPath, origin.path), ref: namedSourceRef(commit, origin), gitRef: releaseRef };
  } catch (error) {
    rmSync(checkoutPath, { recursive: true, force: true });
    throw error;
  }
};

export const prepareReleaseExtensionSource = async (
  origin: GitExtensionOrigin,
  tempDir: string,
  ref: string,
  signal?: AbortSignal,
) => {
  return prepareGitExtensionSource(origin, tempDir, ref, signal, expectedSourceCommit(origin));
};

type SharedCheckoutOptions = {
  extensionApiMode?: ExtensionApiMode;
  leaseId?: string;
  hostReleaseRef?: string;
  initial?: boolean;
  ref?: string;
  runCommand?: (command: string, args: string[], opts: CommandOptions) => Promise<CommandResult>;
  signal?: AbortSignal;
};
const prepareSharedCheckoutInWorker = async (names: string[], options: SharedCheckoutOptions) => {
  const { signal, ...data } = options;
  const checkout = await runExtensionPreparation<{
    id: string;
    sources: Record<string, PreparedNamedInstallSource>;
  }>("checkout.shared", { names, options: data, id: crypto.randomUUID() }, { signal });
  return {
    retain: () => {},
    prepareNamedSource: async (name: string, _tempDir?: string, _ref?: string, signal?: AbortSignal) => {
      signal?.throwIfAborted();
      const prepared = checkout.sources[name];
      if (!prepared) throw new Error(`No prepared checkout for extension: ${name}`);
      return prepared;
    },
    cleanup: () => {
      void runExtensionPreparation("checkout.dispose", { id: checkout.id }).catch(() => {});
    },
  };
};

const isRegistryCheckout = (options: SharedCheckoutOptions) =>
  !options.ref && options.hostReleaseRef?.startsWith("psx:");

const checkoutGroups = (
  entries: NonNullable<Awaited<ReturnType<typeof findExtensionCatalogEntry>>>[],
  options: SharedCheckoutOptions,
) => {
  const groups = new Map<string, { entries: typeof entries; ref: string; url: string; expected?: string }>();
  for (const entry of entries) {
    if (entry.origin.kind !== "git") throw new Error("Registry sources cannot enter a Git checkout");
    const ref = originRef(entry.origin, options.ref, options.hostReleaseRef);
    const expected = options.ref ? undefined : expectedSourceCommit(entry.origin);
    const key = JSON.stringify([entry.origin.url, ref, expected]);
    const group = groups.get(key) ?? { entries: [], ref, url: entry.origin.url, expected };
    group.entries.push(entry);
    groups.set(key, group);
  }

  return groups;
};

export const createSharedNamedSourceCheckout = async (
  names: string[],
  options: SharedCheckoutOptions = {},
): Promise<{
  prepareNamedSource: NonNullable<InstallExtensionSourceInput["prepareNamedSource"]>;
  cleanup: () => void;
  retain?: () => void;
}> => {
  if (isPreparationHost && !options.runCommand) return prepareSharedCheckoutInWorker(names, options);
  const tempDir = mkdtempSync(join(tmpdir(), "pstdio-extension-shared-"));
  const stage = trackPreparationStage([tempDir], options.leaseId);
  const retain = stage.handoff;
  const cleanup = () => {
    rmSync(tempDir, { recursive: true, force: true });
    stage.release();
  };

  if (names.length === 0)
    return {
      prepareNamedSource: (name, tempDir, ref, signal, hostReleaseRef, mode = options.extensionApiMode) =>
        prepareNamedSource(name, tempDir, ref, signal, hostReleaseRef, options.initial, mode),
      cleanup,
      retain,
    };
  if (isRegistryCheckout(options)) {
    const prepared = new Map<string, ReturnType<typeof prepareNamedSource>>();
    return {
      cleanup,
      retain,
      prepareNamedSource: (name: string, _tempDir: string, ref?: string, signal?: AbortSignal) => {
        let source = prepared.get(name);
        if (!source) {
          source = prepareNamedSource(
            name,
            join(tempDir, name),
            ref,
            signal,
            options.hostReleaseRef,
            options.initial,
            options.extensionApiMode,
          );
          prepared.set(name, source);
        }
        return source;
      },
    };
  }

  const preparedByName = new Map<string, PreparedNamedInstallSource>();
  let entries: NonNullable<Awaited<ReturnType<typeof findExtensionCatalogEntry>>>[];
  try {
    const catalog = await getExtensionCatalog();
    entries = names.map((name) => {
      const entry = selectExtensionCatalogEntry(catalog, name);
      if (!entry) throw new Error(`No catalog entry for extension: ${name}`);
      return entry;
    });
    const groups = checkoutGroups(entries, options);
    let index = 0;
    for (const group of groups.values()) {
      const checkoutPath = join(tempDir, `extension-source-${index}`);
      index += 1;
      const remaining = group.entries;
      const commit = await cloneRepoSparse(
        checkoutPath,
        remaining.map((entry) => entry.origin.path),
        options.runCommand ?? runCommand,
        group.url,
        group.ref,
        options.signal,
        group.expected,
      );
      for (const entry of remaining) {
        if (entry.origin.kind !== "git") throw new Error("Registry source cannot enter a Git checkout");
        preparedByName.set(entry.installName, {
          path: join(checkoutPath, entry.origin.path),
          ref: namedSourceRef(commit, entry.origin),
          gitRef: group.ref,
        });
      }
    }
  } catch (error) {
    cleanup();
    throw error;
  }

  const shared = async (name: string, _tempDir?: string, _ref?: string, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const entry = selectExtensionCatalogEntry({ version: 1, extensions: entries }, name);
    const prepared = entry && preparedByName.get(entry.installName);
    if (!prepared) throw new Error(`No prepared checkout for extension: ${name}`);
    return prepared;
  };

  return { prepareNamedSource: shared, cleanup, retain };
};
