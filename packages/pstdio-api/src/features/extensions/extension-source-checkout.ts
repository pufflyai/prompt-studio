import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { isPreparationHost } from "pstdio-extensions";
import { createRegistryClient } from "pstdio-extensions/distribution";
import { requireGitExecutable } from "pstdio-wt";
import { prepareBundledExtensionSource, readBundledExtensionSources } from "./bundled-extension-source";
import {
  findExtensionCatalogEntry,
  type GitExtensionOrigin,
  getExtensionCatalog,
  packagedExtensionCatalog,
  selectExtensionCatalogEntry,
} from "./extension-catalog";
import { runExtensionPreparation } from "./extension-preparation";
import { type CommandOptions, type CommandResult, runCommand } from "./install-extension-dependencies";
import type { PreparedNamedInstallSource } from "./install-extension-source-types";
import { trackPreparationStage } from "./preparation-stages";

import { expectedSourceCommit, verifySourceCommit } from "./release-source-commit";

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
  preferBundled = false,
) => {
  const entry = await findExtensionCatalogEntry(name);
  if (!entry) throw new Error(`No catalog entry for extension: ${name}`);
  if (!explicitRef && hostReleaseRef?.startsWith("psx:") && entry.origin.ref === "{hostRelease}" && entry.extensionId) {
    if (preferBundled) {
      const bundled = await readBundledExtensionSources();
      if (bundled) {
        const source = await prepareBundledExtensionSource(entry.origin, tempDir, bundled.ref, {
          signal,
          expected: expectedSourceCommit(entry.origin),
        });
        if (source) return toPreparedBundledSource(source, entry.origin, bundled.ref);
      }
    }
    const registry = createRegistryClient(hostReleaseRef.slice(4));
    const release = await registry.latest(entry.extensionId, EXTENSION_API_VERSION, signal);
    return registry.prepare(release, join(tempDir, "extension-source"), signal);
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

const toPreparedBundledSource = (
  { commit, ...source }: NonNullable<Awaited<ReturnType<typeof prepareBundledExtensionSource>>>,
  origin: GitExtensionOrigin,
  gitRef: string,
): PreparedNamedInstallSource => ({ ...source, ref: namedSourceRef(commit, origin), gitRef });

export const prepareReleaseExtensionSource = async (
  origin: GitExtensionOrigin,
  tempDir: string,
  ref: string,
  signal?: AbortSignal,
) => {
  const expected = expectedSourceCommit(origin);
  const bundled = await prepareBundledExtensionSource(origin, tempDir, ref, { signal, expected });
  if (bundled) return toPreparedBundledSource(bundled, origin, ref);
  return prepareGitExtensionSource(origin, tempDir, ref, signal, expected);
};

type SharedCheckoutOptions = {
  leaseId?: string;
  hostReleaseRef?: string;
  preferBundled?: boolean;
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
): Promise<{ prepareNamedSource: typeof prepareNamedSource; cleanup: () => void; retain?: () => void }> => {
  if (isPreparationHost && !options.runCommand) return prepareSharedCheckoutInWorker(names, options);
  const tempDir = mkdtempSync(join(tmpdir(), "pstdio-extension-shared-"));
  const stage = trackPreparationStage([tempDir], options.leaseId);
  const retain = stage.handoff;
  const cleanup = () => {
    rmSync(tempDir, { recursive: true, force: true });
    stage.release();
  };

  if (names.length === 0) return { prepareNamedSource, cleanup, retain };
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
            options.preferBundled,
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
      const remaining: typeof entries = [];
      for (const entry of group.entries) {
        const bundled = options.ref
          ? null
          : await prepareBundledExtensionSource(entry.origin, checkoutPath, group.ref, {
              ...options,
              expected: group.expected,
            });
        if (bundled) preparedByName.set(entry.installName, toPreparedBundledSource(bundled, entry.origin, group.ref));
        else remaining.push(entry);
      }
      if (remaining.length === 0) continue;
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
