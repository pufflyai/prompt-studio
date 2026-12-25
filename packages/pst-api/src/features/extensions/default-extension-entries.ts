import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import { extensionIdentityRenames, matchesExtensionInstallName } from "pst-api-contracts/extension-host";
import { readPackageManifestMetadata } from "pst-extensions";
import { starterExtensionIds, workspaceStarters } from "pst-extensions/distribution";
import { isPackagedRuntime } from "pst-paths";
import { DEFAULT_REGISTRY_REF } from "../../app-config";
import { traceSetupPhase } from "../../lib/setup-phase";
import type { DefaultExtensionEntry, DefaultExtensionsConfig } from "./default-extensions-config";
import { bundledStarter } from "./extension-bootstrap";
import {
  createSharedNamedSourceCheckout,
  type InstallExtensionSourceInput,
  isLocalExtensionSource,
} from "./install-extension-source";
import { installedIdentityPath } from "./installed-identity-path";

const entryRef = (entry: DefaultExtensionEntry) => (typeof entry === "string" ? undefined : entry.ref);

export const toInstallInput = (entry: DefaultExtensionEntry, releaseRef?: string): InstallExtensionSourceInput => {
  const source = sourceFor(entry);
  const local = isLocalExtensionSource(source);
  const ref = entryRef(entry);
  if (typeof entry === "string") {
    return { source: entry, ref, hostReleaseRef: releaseRef };
  }
  return {
    source: entry.source,
    installName: entry.installName,
    ref,
    hostReleaseRef: local ? undefined : releaseRef,
    skipInstall: entry.skipInstall,
    force: entry.force,
  };
};

export const sourceFor = (entry: DefaultExtensionEntry) => (typeof entry === "string" ? entry : entry.source);

export const defaultInstalledPath = (entry: DefaultExtensionEntry, root: string, name: string) => {
  const source = sourceFor(entry);
  const rename = extensionIdentityRenames.find(({ from, to }) => from.name === source || to.name === source);
  if (isLocalExtensionSource(source))
    return installedIdentityPath(root, name, readPackageManifestMetadata(source).manifest?.id);
  return installedIdentityPath(root, name, rename ? `${rename.to.publisher}.${rename.to.name}` : source);
};

export const starterIdentity = (source: string) =>
  starterExtensionIds.find((extensionId) =>
    matchesExtensionInstallName({ extensionId, installName: extensionId }, source),
  );

export const sourceModeDefaultEntry = async (
  entry: DefaultExtensionEntry,
  force: boolean,
  releaseRef?: string,
  env: Record<string, string | undefined> = process.env,
): Promise<DefaultExtensionEntry> => {
  if (typeof entry !== "string") return entry;
  const starter = starterExtensionIds.includes(entry);
  const installName = starter ? entry.split(".")[1]! : entry;
  const remote = starter ? { source: entry, installName } : entry;
  const useWorkspace =
    releaseRef === DEFAULT_REGISTRY_REF &&
    env.PSTDIO_DISABLE_EMBED_MANIFEST === "1" &&
    !env.PSTDIO_EXTENSION_RELEASE_REF;
  if (isPackagedRuntime() || (releaseRef?.startsWith("psx:") && !useWorkspace)) return remote;
  // Historical checkout names are valid only in the local workspace.
  const id = starterIdentity(entry);
  const root = resolve(import.meta.dirname, "../../../../../");
  if (!id || !existsSync(join(root, "extensions"))) return remote;
  const local = workspaceStarters(root).find((candidate) => candidate.id === id)!;
  return { source: join(root, local.dir), installName, force, skipInstall: true };
};

type LoadScope = "user" | "repo";

// Only skip a user-scope probe after reading the verified package for this exact
// bundled release. A repo install still unpacks and validates its own copy.
const repoReleases = new Map<string, string>();
const bundledHash = (entry: DefaultExtensionEntry) => {
  if (entryRef(entry)) return;
  return bundledStarter(sourceFor(entry))?.release.sha256;
};

export const knownRepoDefault = (entry: DefaultExtensionEntry) => {
  const hash = repoReleases.get(sourceFor(entry));
  return hash !== undefined && hash === bundledHash(entry);
};

const repoDefaultInstallName = (entry: DefaultExtensionEntry, sourcePath: string) => {
  if (typeof entry !== "string" && entry.installName) return entry.installName;
  if (!isLocalExtensionSource(sourceFor(entry))) return sourceFor(entry);
  return basename(sourcePath);
};

type ResolvedDefaultEntry = {
  entry: DefaultExtensionEntry;
  installName: string;
  scope: LoadScope;
  source: string;
};

const resolveLocalSource = (source: string) => {
  if (source.startsWith("~/")) return join(homedir(), source.slice(2));
  if (isAbsolute(source)) return source;
  return resolve(source);
};

const readDefaultScope = (sourcePath: string) => {
  if (!existsSync(sourcePath) || !statSync(sourcePath).isDirectory()) {
    throw new Error(`Extension source folder not found: ${sourcePath}`);
  }

  const { manifest, diagnostics } = readPackageManifestMetadata(sourcePath);
  if (!manifest) {
    const first = diagnostics[0];
    throw new Error(first?.message ?? `Default extension validation failed: ${sourcePath}`);
  }
  return manifest.pstdio?.scope ?? "user";
};

type SharedCheckout = Awaited<ReturnType<typeof createSharedNamedSourceCheckout>>;

const prepareDefaultCheckouts = async (
  entries: DefaultExtensionEntry[],
  input: {
    prepareSharedCheckout?: typeof createSharedNamedSourceCheckout;
    releaseRef?: string;
    signal?: AbortSignal;
  },
) => {
  const namedByRef = new Map<string | undefined, string[]>();
  for (const entry of entries) {
    const source = sourceFor(entry);
    if (isLocalExtensionSource(source)) continue;
    const ref = entryRef(entry);
    namedByRef.set(ref, [...(namedByRef.get(ref) ?? []), source]);
  }

  const prepareShared = input.prepareSharedCheckout ?? createSharedNamedSourceCheckout;
  const sharedByRef = new Map<string | undefined, SharedCheckout>();
  for (const [ref, names] of namedByRef) {
    input.signal?.throwIfAborted();
    sharedByRef.set(
      ref,
      await traceSetupPhase("default_extensions.checkout", {}, () =>
        prepareShared(names, {
          ...(ref ? { ref } : {}),
          hostReleaseRef: input.releaseRef,
          initial: true,
          ...(input.signal ? { signal: input.signal } : {}),
        }),
      ),
    );
  }
  return sharedByRef;
};

const createPreparedSourceResolver = (sharedByRef: Map<string | undefined, SharedCheckout>) => {
  const prepareNamedSource: SharedCheckout["prepareNamedSource"] = async (name, _tempDir, ref, signal) => {
    signal?.throwIfAborted();
    const shared = sharedByRef.get(ref);
    if (!shared) throw new Error(`No prepared checkout for extension: ${name}`);
    return shared.prepareNamedSource(name, "", ref, signal);
  };
  return prepareNamedSource;
};

export const withResolvedDefaultEntries = async <T>(
  input: {
    config: DefaultExtensionsConfig;
    forceSourceDefaults?: boolean;
    onEntryFailure?: (failure: { entry: DefaultExtensionEntry; error: unknown; source: string }) => void;
    prepareSharedCheckout?: typeof createSharedNamedSourceCheckout;
    releaseRef?: string;
    signal?: AbortSignal;
    sourceMode?: boolean;
  },
  fn: (
    entries: ResolvedDefaultEntry[],
    prepareNamedSource: Awaited<ReturnType<typeof createSharedNamedSourceCheckout>>["prepareNamedSource"] | undefined,
  ) => Promise<T>,
) => {
  const entries = input.sourceMode
    ? await Promise.all(
        input.config.defaultExtensions.map((entry) =>
          sourceModeDefaultEntry(entry, input.forceSourceDefaults ?? true, input.releaseRef),
        ),
      )
    : input.config.defaultExtensions;
  const sharedByRef = await prepareDefaultCheckouts(entries, input);
  const prepareNamedSource = createPreparedSourceResolver(sharedByRef);

  try {
    const resolved: ResolvedDefaultEntry[] = [];
    for (const entry of entries) {
      input.signal?.throwIfAborted();
      const source = sourceFor(entry);
      try {
        const prepared = isLocalExtensionSource(source)
          ? { path: resolveLocalSource(source), bundledSourceHash: undefined }
          : await prepareNamedSource(source, "", entryRef(entry), input.signal);
        const sourcePath = prepared.path;
        if (!sourcePath) continue;

        const scope = readDefaultScope(sourcePath);
        if (scope === "repo" && !input.prepareSharedCheckout && prepared.bundledSourceHash)
          repoReleases.set(source, prepared.bundledSourceHash);
        resolved.push({
          entry,
          installName: repoDefaultInstallName(entry, sourcePath),
          scope,
          source,
        });
      } catch (error) {
        if (!input.onEntryFailure) throw error;
        input.onEntryFailure({ entry, error, source });
      }
    }

    return await fn(resolved, sharedByRef.size > 0 ? prepareNamedSource : undefined);
  } finally {
    for (const shared of sharedByRef.values()) shared.cleanup();
  }
};
